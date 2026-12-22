import { hmac } from './auth.js';

/**
 * Workers KV による日次の回数制限（日付は JST）。
 * KV は結果整合で不可分な加算がないため、同時アクセスでは上限を数件超えることがある（試作として許容）。
 *
 * 生成の上限は 3 段: サービス全体 → 会員ごと → 接続元ごと（同じ回線の会員で共有）。
 * 会員登録は接続元ごとに上限を設け、会員の量産で会員ごとの上限をすり抜けるのを遅らせる。
 */

const DAY_TTL_SECONDS = 2 * 24 * 60 * 60;

export type Limits = {
  daily: number;
  perUser: number;
  perClient: number;
  registrationsPerClient: number;
};

export type LimitResult =
  { ok: true; remaining: number } | { ok: false; message: string };

/** 接続元 IP を HMAC-SHA256 で匿名化する（IP そのものは保存しない）。 */
export async function clientId(ip: string, salt: string): Promise<string> {
  return (await hmac(salt, ip)).slice(0, 32);
}

export const readCount = async (
  kv: KVNamespace,
  key: string,
): Promise<number> => Number((await kv.get(key)) ?? 0);
const writeCount = (kv: KVNamespace, key: string, n: number): Promise<void> =>
  kv.put(key, String(n), { expirationTtl: DAY_TTL_SECONDS });

/** 残り回数を返す（会員ごと・接続元ごとの少ない方）。 */
export async function remaining(
  kv: KVNamespace,
  date: string,
  user: string,
  client: string,
  limits: Limits,
): Promise<number> {
  const [u, c] = await Promise.all([
    readCount(kv, `gen:u:${date}:${user}`),
    readCount(kv, `gen:c:${date}:${client}`),
  ]);

  return Math.max(0, Math.min(limits.perUser - u, limits.perClient - c));
}

/** 生成の上限を確認し、通過したら 3 つのカウンタを 1 増やす。 */
export async function consumeGeneration(
  kv: KVNamespace,
  date: string,
  user: string,
  client: string,
  limits: Limits,
): Promise<LimitResult> {
  const keys = {
    all: `gen:all:${date}`,
    user: `gen:u:${date}:${user}`,
    client: `gen:c:${date}:${client}`,
  };
  const [all, u, c] = await Promise.all([
    readCount(kv, keys.all),
    readCount(kv, keys.user),
    readCount(kv, keys.client),
  ]);
  if (all >= limits.daily) {
    return {
      ok: false,
      message: '本日の全体の利用上限に達しました。明日またお試しください。',
    };
  }

  if (u >= limits.perUser) {
    return {
      ok: false,
      message: `1 日の利用上限（${limits.perUser} 回）に達しました。明日またお試しください。`,
    };
  }

  if (c >= limits.perClient) {
    return {
      ok: false,
      message:
        'この接続元からの本日の利用上限に達しました。明日またお試しください。',
    };
  }

  await Promise.all([
    writeCount(kv, keys.all, all + 1),
    writeCount(kv, keys.user, u + 1),
    writeCount(kv, keys.client, c + 1),
  ]);

  return {
    ok: true,
    remaining: Math.min(limits.perUser - u, limits.perClient - c) - 1,
  };
}

/** 会員登録の上限を確認し、通過したら 1 増やす。 */
export async function consumeRegistration(
  kv: KVNamespace,
  date: string,
  client: string,
  limits: Limits,
): Promise<boolean> {
  const key = `reg:${date}:${client}`;
  const n = await readCount(kv, key);
  if (n >= limits.registrationsPerClient) {
    return false;
  }

  await writeCount(kv, key, n + 1);

  return true;
}
