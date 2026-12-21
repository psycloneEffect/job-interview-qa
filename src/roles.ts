import { fixedName, fixedRoleOf, verifyFixedAccount } from './auth.js';
import { limitsOf } from './env.js';
import type { FixedAccount, FixedRole, Session } from './auth.js';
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

export const roleOf = (env: Env, session: Session): FixedRole | null =>
  fixedRoleOf(session, fixedAccounts(env));

/**
 * 種別ごとの回数制限。null は無制限。
 * - 管理者: 無制限（テスト用）。どのカウンタにも数えない
 * - 招待アカウント: 施設の利用者が共有するため、会員ごとの上限を INVITE_LIMIT に置き換え、
 *   接続元ごとの上限は外す（施設の同じ回線から使うため）。全体の上限には数える
 * - 会員: 通常の上限
 */
export function limitsForRole(env: Env, role: FixedRole | null): Limits | null {
  if (role === 'admin') {
    return null;
  }

  const limits = limitsOf(env);

  return role === 'invite'
    ? {
        ...limits,
        perUser: Number(env.INVITE_LIMIT),
        perClient: Number.POSITIVE_INFINITY,
      }
    : limits;
}
