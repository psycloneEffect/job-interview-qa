/**
 * 会員のセッション（署名付き Cookie）と、会員の登録・パスワード検証。
 * native-biz-english-trainer の worker/auth.js・worker/users.js を TypeScript に移植したもの。
 *
 * - 会員は会員専用の KV（USERS）の `user:<正規化したユーザー名>` に保存する。値は JSON { v, salt, hash, iter, createdAt }
 * - パスワードは WebCrypto の PBKDF2-SHA-256 でハッシュ化する
 * - セッションはサーバー側に状態を持たない。全員を一斉に失効させるときは SESSION_SECRET を入れ替える
 * - 招待コード（src/invite.ts）は同じ KV の `invite:<番号>` に、会員と同じ形式で保存する
 * - 管理者は Secret の ADMIN_ACCOUNT / ADMIN_PASSWORD でログインする（KV には保存しない）
 *
 * 既知の制約:
 * - 会員と固定アカウントにはログイン試行回数の制限がない（招待コードにはある）。総当たり対策はパスワードの最小文字数とハッシュの計算コストに依存する
 * - KV は不可分でないため、同じユーザー名の同時登録は後勝ちになりうる
 * - パスワードの変更・再発行の手段はまだない
 */

const COOKIE_NAME = 'sid';
const SESSION_VERSION = 1;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const USER_PREFIX = 'user:';
const USERNAME_RE = /^[a-z0-9_-]{3,32}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
// Workers Free プランは 1 リクエストの CPU 時間が 10ms のため 1 万回にしている（native-biz-english-trainer と同じ割り切り）。
// 有料プランに移ったら上げてよい。iter は会員ごとに保存するので既存会員も検証できる。
const PBKDF2_ITERATIONS = 10_000;
const PBKDF2_MAX_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const DUMMY_SALT = new Uint8Array(SALT_BYTES);

const enc = new TextEncoder();

export type Session = {
  v: number;
  u: string;
  exp: number;
  /** 管理者ログインなら 1（v0.3.0 で発行した Cookie との互換用。新しい Cookie は r を使う） */
  a?: 1;
  /** 会員以外でログインしたときの種別 */
  r?: SessionRole;
};

/** Secret で定める固定アカウントの種別。admin＝管理者、invite＝施設利用者向けの招待アカウント */
export type FixedRole = 'admin' | 'invite';

/** セッションの種別。code＝1 人 1 つの招待コード */
export type SessionRole = FixedRole | 'code';

type UserRecord = {
  v: 1;
  salt: string;
  hash: string;
  iter: number;
  createdAt: string;
};

export const b64url = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replaceAll('=', '');

export const fromB64url = (s: string): Uint8Array => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));

  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** 比較にかかる時間を入力内容に依存させない */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < x.length; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }

  return diff === 0;
}

export async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function createSession(
  secret: string,
  username: string,
  role?: SessionRole,
  ttlMs = SESSION_TTL_MS,
): Promise<string> {
  const session: Session = {
    v: SESSION_VERSION,
    u: username,
    exp: Date.now() + ttlMs,
    ...(role ? { r: role } : {}),
  };
  const payload = b64url(enc.encode(JSON.stringify(session)));

  return `${payload}.${await hmac(secret, payload)}`;
}

/** Cookie からセッションを読む。妥当でなければ null。 */
export async function readSession(
  request: Request,
  secret: string,
): Promise<Session | null> {
  const raw = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!raw) {
    return null;
  }

  const [payload, sig] = raw.slice(COOKIE_NAME.length + 1).split('.');
  if (!payload || !sig) {
    return null;
  }

  if (!timingSafeEqual(sig, await hmac(secret, payload))) {
    return null;
  }

  try {
    const data = JSON.parse(
      new TextDecoder().decode(fromB64url(payload)),
    ) as Session;
    if (
      data.v !== SESSION_VERSION ||
      typeof data.u !== 'string' ||
      typeof data.exp !== 'number' ||
      data.exp < Date.now()
    ) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

/** persistent が false なら、ブラウザを閉じると消える Cookie にする（共用 PC 向け） */
export function sessionCookie(value: string, persistent = true): string {
  const base = `${COOKIE_NAME}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/`;

  return persistent ? `${base}; Max-Age=${SESSION_TTL_MS / 1000}` : base;
}

export const clearCookie = (): string =>
  `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;

/** ユーザー名を正規化する（trim + 小文字化）。条件に合わなければ null。 */
export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const name = raw.trim().toLowerCase();

  return USERNAME_RE.test(name) ? name : null;
}

const validPassword = (p: unknown): p is string =>
  typeof p === 'string' && p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX;

async function derive(
  password: string,
  salt: Uint8Array,
  iter: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    key,
    HASH_BYTES * 8,
  );

  return b64url(bits);
}

export type RegisterResult =
  | { ok: true; username: string }
  | {
      ok: false;
      code:
        | 'invalid_username'
        | 'invalid_password'
        | 'username_taken'
        | 'registration_limited';
    };

/**
 * 会員を登録する。consumeRegistration は書き込み直前に呼ぶ（検証で弾いた試行は数えない）。
 */
export async function registerUser(
  kv: KVNamespace,
  rawUsername: unknown,
  rawPassword: unknown,
  consumeRegistration: () => Promise<boolean>,
): Promise<RegisterResult> {
  const username = normalizeUsername(rawUsername);
  if (!username) {
    return { ok: false, code: 'invalid_username' };
  }

  if (!validPassword(rawPassword)) {
    return { ok: false, code: 'invalid_password' };
  }

  const key = USER_PREFIX + username;
  if (await kv.get(key)) {
    return { ok: false, code: 'username_taken' };
  }

  if (!(await consumeRegistration())) {
    return { ok: false, code: 'registration_limited' };
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const record: UserRecord = {
    v: 1,
    salt: b64url(salt),
    hash: await derive(rawPassword, salt, PBKDF2_ITERATIONS),
    iter: PBKDF2_ITERATIONS,
    createdAt: new Date().toISOString(),
  };
  await kv.put(key, JSON.stringify(record));

  return { ok: true, username };
}

const isValidIter = (iter: unknown): iter is number =>
  typeof iter === 'number' &&
  Number.isInteger(iter) &&
  iter > 0 &&
  iter <= PBKDF2_MAX_ITERATIONS;

/** KV に保存した会員レコードを読む。形式が壊れていれば null。 */
function parseUserRecord(stored: string | null): UserRecord | null {
  if (!stored) {
    return null;
  }

  let data: unknown;
  try {
    data = JSON.parse(stored);
  } catch {
    return null;
  }

  if (typeof data !== 'object' || data === null) {
    return null;
  }

  const r = data as Partial<Record<keyof UserRecord, unknown>>;
  if (
    r.v !== 1 ||
    typeof r.salt !== 'string' ||
    typeof r.hash !== 'string' ||
    !isValidIter(r.iter)
  ) {
    return null;
  }

  return data as UserRecord;
}

/**
 * ログインを検証する。一致すれば正規化したユーザー名、そうでなければ null。
 * 会員がいない場合もダミーの PBKDF2 を計算し、応答時間で会員の有無を推測させない。
 */
export async function verifyUser(
  kv: KVNamespace,
  rawUsername: unknown,
  rawPassword: unknown,
): Promise<string | null> {
  const username = normalizeUsername(rawUsername);
  const ok = await verifyRecord(
    kv,
    username ? USER_PREFIX + username : null,
    rawPassword,
  );

  return ok ? username : null;
}

/** KV のキーに妥当なレコードがあるか。 */
export const hasRecord = async (
  kv: KVNamespace,
  key: string,
): Promise<boolean> => parseUserRecord(await kv.get(key)) !== null;

/** KV のキーに保存したハッシュとパスワードが一致するか。レコードがなくても同じ計算をする。 */
export async function verifyRecord(
  kv: KVNamespace,
  key: string | null,
  rawPassword: unknown,
): Promise<boolean> {
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  const tooLong =
    typeof rawPassword !== 'string' || rawPassword.length > PASSWORD_MAX;
  const record = key ? parseUserRecord(await kv.get(key)) : null;

  const actual = await derive(
    password,
    record ? fromB64url(record.salt) : DUMMY_SALT,
    record ? record.iter : PBKDF2_ITERATIONS,
  );
  if (!record || tooLong) {
    return false;
  }

  return timingSafeEqual(actual, record.hash);
}

/** 固定アカウント名を会員名と同じ規則で比べられる形にする（trim + 小文字化）。 */
export const fixedName = (account: string | undefined): string =>
  (account ?? '').trim().toLowerCase();

export type FixedAccount = {
  role: FixedRole;
  account: string | undefined;
  password: string | undefined;
};

/**
 * Secret の固定アカウント（ADMIN_* / INVITE_*）と一致するか検証する。
 * 長さの違いも漏らさないよう、両辺を HMAC で固定長にしてから時間一定で比べる。
 * どちらかの Secret が空のアカウントは無効。
 */
export async function verifyFixedAccount(
  fixed: FixedAccount,
  secret: string,
  rawUsername: unknown,
  rawPassword: unknown,
): Promise<string | null> {
  const name = fixedName(fixed.account);
  if (!name || !fixed.password) {
    return null;
  }

  const username =
    typeof rawUsername === 'string' ? rawUsername.trim().toLowerCase() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  const [u1, u2, p1, p2] = await Promise.all([
    hmac(secret, `u:${username}`),
    hmac(secret, `u:${name}`),
    hmac(secret, `p:${password}`),
    hmac(secret, `p:${fixed.password}`),
  ]);
  // 両方を必ず比較してから判定する（短絡評価で片方の一致を推測させない）
  const userOk = timingSafeEqual(u1, u2);
  const passOk = timingSafeEqual(p1, p2);

  return userOk && passOk ? name : null;
}

/**
 * セッションの固定アカウント種別。署名済みの種別に加え、現在の Secret のアカウント名と一致することを求める
 * （Secret のアカウント名を変えれば、以前のセッションは会員扱いに戻る）。
 */
export function fixedRoleOf(
  session: Session,
  accounts: ReadonlyArray<FixedAccount>,
): FixedRole | null {
  const role = session.r ?? (session.a === 1 ? 'admin' : undefined);
  const match = accounts.find((f) => f.role === role);
  if (!match) {
    return null;
  }

  const name = fixedName(match.account);

  return name !== '' && session.u === name ? match.role : null;
}
