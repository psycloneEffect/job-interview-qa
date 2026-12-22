import { hasRecord, SESSION_TTL_MS, verifyRecord } from './auth.js';
import { readCount } from './ratelimit.js';
import type { Session } from './auth.js';
import type { Env } from './env.js';

/**
 * 1 人 1 つの招待コード（例: A01-XXXXXX）。番号（A01）ごとに利用回数を数える。
 *
 * - コードは scripts/invite-codes.mjs で作り、KV（USERS）の `invite:<番号>` に会員と同じ形式のハッシュで保存する。
 *   コードそのものはどこにも保存しない。KV から消したコードは、ログイン中のセッションも含めて使えなくなる
 * - 共用 PC で使うため、セッションは操作がないと INVITE_IDLE_MS で切れ、ブラウザを閉じても切れる
 * - 従来の共有アカウント（INVITE_ACCOUNT）は、KV の `invite-shared` に `off` を書くまで並行して使える
 */

const INVITE_PREFIX = 'invite:';
const SHARED_SWITCH_KEY = 'invite-shared';
/** 番号（英字 1 + 数字 2）と、読み間違えやすい文字（0 O 1 I L）を除いた 6 文字 */
const CODE_RE = /^([A-Z]\d{2})([2-9A-HJKMNP-Z]{6})$/;
const MAX_RAW_LENGTH = 64;

/** 招待コードのセッションが無操作で切れるまでの時間 */
export const INVITE_IDLE_MS = 30 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
/** 同じ接続元から同じ番号を続けて間違えられる回数（1 時間あたり） */
const MAX_FAILURES_PER_HOUR = 10;
const FAILURE_TTL_SECONDS = 2 * 60 * 60;

export type InviteResult =
  | { ok: true; username: string }
  | { ok: false; code: 'invalid_code' | 'too_many_failures' };

/** 全角・小文字・空白・ハイフンの違いを吸収して、番号と残りに分ける。形式が違えば null。 */
function parseCode(raw: unknown): { label: string; secret: string } | null {
  if (typeof raw !== 'string' || raw.length > MAX_RAW_LENGTH) {
    return null;
  }

  const m = CODE_RE.exec(
    raw
      .normalize('NFKC')
      .toUpperCase()
      .replace(/[\s\p{Pd}ー−]/gu, ''),
  );

  return m?.[1] && m[2] ? { label: m[1], secret: m[2] } : null;
}

/**
 * 招待コードを検証する。総当たりを防ぐため、接続元と番号の組ごとに失敗を数える。
 * 同じ回線を大勢で使うので、1 人の入力ミスで全員が止まらないよう接続元だけでは数えない。
 */
export async function verifyInviteCode(
  env: Env,
  raw: unknown,
  client: string,
): Promise<InviteResult> {
  const code = parseCode(raw);
  if (!code) {
    return { ok: false, code: 'invalid_code' };
  }

  const username = INVITE_PREFIX + code.label;
  const hour = Math.floor(Date.now() / HOUR_MS);
  const failKey = `fail:${hour}:${code.label}:${client}`;
  const failures = await readCount(env.RATE_LIMIT, failKey);
  if (failures >= MAX_FAILURES_PER_HOUR) {
    return { ok: false, code: 'too_many_failures' };
  }

  if (await verifyRecord(env.USERS, username, code.secret)) {
    return { ok: true, username };
  }

  // 未登録の番号は当たりようがないので数えない（KV への書き込みを増やさない）
  if (await hasRecord(env.USERS, username)) {
    await env.RATE_LIMIT.put(failKey, String(failures + 1), {
      expirationTtl: FAILURE_TTL_SECONDS,
    });
  }

  return { ok: false, code: 'invalid_code' };
}

/** 従来の共有の招待アカウントを終了したか。 */
export const isSharedInviteClosed = async (env: Env): Promise<boolean> =>
  (await env.USERS.get(SHARED_SWITCH_KEY)) === 'off';

/** セッションのもとになった招待が、いまも有効か（招待以外のセッションは常に true）。 */
export async function isInviteActive(
  env: Env,
  session: Session,
): Promise<boolean> {
  if (session.r === 'code') {
    return hasRecord(env.USERS, session.u);
  }

  return session.r !== 'invite' || !(await isSharedInviteClosed(env));
}

/** 画面に出す番号（A01 など）。 */
export const inviteLabel = (session: Session): string =>
  session.u.slice(INVITE_PREFIX.length);

export const sessionTtl = (role: Session['r']): number =>
  role === 'code' ? INVITE_IDLE_MS : SESSION_TTL_MS;
