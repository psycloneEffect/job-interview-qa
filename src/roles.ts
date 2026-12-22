import { fixedName, fixedRoleOf, verifyFixedAccount } from './auth.js';
import { limitsOf } from './env.js';
import type { FixedAccount, FixedRole, Session, SessionRole } from './auth.js';
import type { Env } from './env.js';
import type { Limits } from './ratelimit.js';

/** Secret で定める固定アカウント。照合はこの順で行う。 */
export const fixedAccounts = (env: Env): FixedAccount[] => [
  { role: 'admin', account: env.ADMIN_ACCOUNT, password: env.ADMIN_PASSWORD },
  {
    role: 'invite',
    account: env.INVITE_ACCOUNT,
    password: env.INVITE_PASSWORD,
  },
];

/** ログイン情報が固定アカウントのどれかと一致すれば、その名前と種別を返す。 */
export async function verifyFixedLogin(
  env: Env,
  rawUsername: unknown,
  rawPassword: unknown,
): Promise<{ name: string; role: FixedRole } | null> {
  const results = await Promise.all(
    fixedAccounts(env).map(async (f) => ({
      role: f.role,
      name: await verifyFixedAccount(
        f,
        env.SESSION_SECRET,
        rawUsername,
        rawPassword,
      ),
    })),
  );
  const hit = results.find((r) => r.name !== null);

  return hit?.name ? { name: hit.name, role: hit.role } : null;
}

/** 会員登録で使わせない名前（固定アカウントの名前）か。 */
export const isReservedName = (env: Env, name: string): boolean =>
  fixedAccounts(env).some((f) => {
    const n = fixedName(f.account);

    return n !== '' && n === name;
  });

export const roleOf = (env: Env, session: Session): SessionRole | null =>
  session.r === 'code' ? 'code' : fixedRoleOf(session, fixedAccounts(env));

/**
 * 種別ごとの回数制限。null は無制限。
 * - 管理者: 無制限（テスト用）。どのカウンタにも数えない
 * - 招待コード: コードごとに INVITE_LIMIT 回まで。同じ回線を大勢で使うため、接続元の上限はかけない。
 *   全体の上限には数える
 * - 共有の招待アカウント: 施設の利用者が共有するため、アカウント単位の上限は外し、
 *   接続元（IP）ごとに INVITE_LIMIT 回までとする。接続元のカウンタは会員とは別（clientKeyForRole）。
 *   全体の上限には数える
 * - 会員: 通常の上限
 */
export function limitsForRole(
  env: Env,
  role: SessionRole | null,
): Limits | null {
  if (role === 'admin') {
    return null;
  }

  const limits = limitsOf(env);
  if (role === 'code') {
    return {
      ...limits,
      perUser: Number(env.INVITE_LIMIT),
      perClient: Number.POSITIVE_INFINITY,
    };
  }

  return role === 'invite'
    ? {
        ...limits,
        perUser: Number.POSITIVE_INFINITY,
        perClient: Number(env.INVITE_LIMIT),
      }
    : limits;
}

/**
 * 接続元ごとのカウンタのキー。招待（共有アカウント・コード）は会員と別に数え、
 * 同じ回線の会員の利用で施設利用者の回数が減らないようにする。
 */
export const clientKeyForRole = (
  role: SessionRole | null,
  client: string,
): string =>
  role === 'invite' || role === 'code' ? `${role}:${client}` : client;
