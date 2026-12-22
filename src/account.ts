import {
  createSession,
  normalizeUsername,
  readSession,
  registerUser,
  sessionCookie,
  verifyUser,
} from './auth.js';
import { limitsOf } from './env.js';
import {
  BAD_REQUEST,
  errorJson,
  ipOf,
  isRecord,
  json,
  readJson,
  stringField,
  todayJst,
  TURNSTILE_FAILED,
} from './http.js';
import {
  INVITE_IDLE_MS,
  inviteLabel,
  isInviteActive,
  isSharedInviteClosed,
  sessionTtl,
  verifyInviteCode,
} from './invite.js';
import { clientId, consumeRegistration, remaining } from './ratelimit.js';
import {
  clientKeyForRole,
  isReservedName,
  limitsForRole,
  roleOf,
  verifyFixedLogin,
} from './roles.js';
import { verifyTurnstile } from './turnstile.js';
import type { RegisterResult, Session, SessionRole } from './auth.js';
import type { Env } from './env.js';
import type { InviteResult } from './invite.js';

const CONSENT_REQUIRED = '利用規約とプライバシーポリシーに同意してください。';

type RegisterError = Extract<RegisterResult, { ok: false }>['code'];

const REGISTER_ERRORS: Record<
  RegisterError,
  { message: string; status: number }
> = {
  invalid_username: {
    message:
      'ユーザー名は半角英小文字・数字・_・- の 3〜32 文字にしてください。',
    status: 400,
  },
  invalid_password: {
    message: 'パスワードは 8〜128 文字にしてください。',
    status: 400,
  },
  username_taken: { message: 'このユーザー名は使われています。', status: 409 },
  registration_limited: {
    message: '本日の会員登録の上限に達しました。明日もう一度お試しください。',
    status: 429,
  },
};

type InviteError = Extract<InviteResult, { ok: false }>['code'];

const INVITE_ERRORS: Record<InviteError, { message: string; status: number }> =
  {
    invalid_code: {
      message:
        '招待コードが違います。配られたコードをもう一度確かめてください。',
      status: 401,
    },
    too_many_failures: {
      message:
        '入力の間違いが続いたため、このコードは一時的に使えません。1 時間ほどたってからお試しください。',
      status: 429,
    },
  };

const SHARED_INVITE_CLOSED =
  '共有の招待アカウントは使えなくなりました。「招待コード」から、配られたコードでログインしてください。';

/** ログイン中のセッションを読む。招待が取り消されていれば null。 */
export async function readActiveSession(
  request: Request,
  env: Env,
): Promise<Session | null> {
  const session = await readSession(request, env.SESSION_SECRET);

  return session && (await isInviteActive(env, session)) ? session : null;
}

async function withSession(
  res: Response,
  env: Env,
  username: string,
  role?: SessionRole,
): Promise<Response> {
  const value = await createSession(
    env.SESSION_SECRET,
    username,
    role,
    sessionTtl(role),
  );
  res.headers.append('set-cookie', sessionCookie(value, role !== 'code'));

  return res;
}

const loggedIn = (
  env: Env,
  username: string,
  status: number,
  role?: SessionRole,
): Promise<Response> =>
  withSession(json({ username }, status), env, username, role);

/** 招待コードでのログイン。機械的な総当たりを防ぐため Turnstile も求める。 */
async function loginWithCode(
  request: Request,
  env: Env,
  body: Record<string, unknown>,
): Promise<Response> {
  const ip = ipOf(request);
  const token = stringField(body, 'turnstileToken');
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip))) {
    return errorJson(TURNSTILE_FAILED, 403);
  }

  const result = await verifyInviteCode(
    env,
    body['inviteCode'],
    await clientId(ip, env.CLIENT_ID_SALT),
  );
  if (!result.ok) {
    const e = INVITE_ERRORS[result.code];

    return errorJson(e.message, e.status);
  }

  return loggedIn(env, result.username, 200, 'code');
}

export async function handleRegister(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJson(request);
  if (!isRecord(body)) {
    return errorJson(BAD_REQUEST, 400);
  }

  // 利用規約とプライバシーポリシーへの同意（画面のチェックボックス）がない登録は受け付けない
  if (body['consent'] !== true) {
    return errorJson(CONSENT_REQUIRED, 400);
  }

  const ip = ipOf(request);
  const token = stringField(body, 'turnstileToken');
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip))) {
    return errorJson(TURNSTILE_FAILED, 403);
  }

  // 管理者・招待アカウントと同じ名前の会員を作らせない（セッションと利用回数が混ざるため）
  const name = normalizeUsername(body['username']);
  if (name && isReservedName(env, name)) {
    const e = REGISTER_ERRORS.username_taken;

    return errorJson(e.message, e.status);
  }

  const client = await clientId(ip, env.CLIENT_ID_SALT);
  const result = await registerUser(
    env.USERS,
    body['username'],
    body['password'],
    () =>
      consumeRegistration(env.RATE_LIMIT, todayJst(), client, limitsOf(env)),
  );
  if (!result.ok) {
    const e = REGISTER_ERRORS[result.code];

    return errorJson(e.message, e.status);
  }

  return loggedIn(env, result.username, 201);
}

export async function handleLogin(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJson(request);
  if (!isRecord(body)) {
    return errorJson(BAD_REQUEST, 400);
  }

  if (body['inviteCode'] !== undefined) {
    return loginWithCode(request, env, body);
  }

  const fixed = await verifyFixedLogin(env, body['username'], body['password']);
  if (fixed?.role === 'invite' && (await isSharedInviteClosed(env))) {
    return errorJson(SHARED_INVITE_CLOSED, 403);
  }

  if (fixed) {
    return loggedIn(env, fixed.name, 200, fixed.role);
  }

  const username = await verifyUser(
    env.USERS,
    body['username'],
    body['password'],
  );
  if (!username) {
    return errorJson('ユーザー名またはパスワードが違います。', 401);
  }

  return loggedIn(env, username, 200);
}

export async function handleMe(request: Request, env: Env): Promise<Response> {
  const session = await readActiveSession(request, env);
  if (!session) {
    return json({ username: null });
  }

  const role = roleOf(env, session);
  const limits = limitsForRole(env, role);
  // 管理者は回数無制限（テスト用）
  if (!limits) {
    return json({ username: session.u, role, remaining: null });
  }

  const client = clientKeyForRole(
    role,
    await clientId(ipOf(request), env.CLIENT_ID_SALT),
  );

  const me = {
    username: session.u,
    role,
    remaining: await remaining(
      env.RATE_LIMIT,
      todayJst(),
      session.u,
      client,
      limits,
    ),
  };
  if (role !== 'code') {
    return json(me);
  }

  // 招待コードのセッションは短いので、使っているあいだ（画面がこの API を呼ぶたび）延ばす
  return withSession(
    json({ ...me, label: inviteLabel(session), idleMs: INVITE_IDLE_MS }),
    env,
    session.u,
    role,
  );
}
