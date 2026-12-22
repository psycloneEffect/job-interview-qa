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
import { clientId, consumeRegistration, remaining } from './ratelimit.js';
import {
  clientKeyForRole,
  isReservedName,
  limitsForRole,
  roleOf,
  verifyFixedLogin,
} from './roles.js';
import { verifyTurnstile } from './turnstile.js';
import type { FixedRole, RegisterResult } from './auth.js';
import type { Env } from './env.js';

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

async function loggedIn(
  env: Env,
  username: string,
  status: number,
  role?: FixedRole,
): Promise<Response> {
  const res = json({ username }, status);
  res.headers.append(
    'set-cookie',
    sessionCookie(await createSession(env.SESSION_SECRET, username, role)),
  );

  return res;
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

  const fixed = await verifyFixedLogin(env, body['username'], body['password']);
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
  const session = await readSession(request, env.SESSION_SECRET);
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

  return json({
    username: session.u,
    role,
    remaining: await remaining(
      env.RATE_LIMIT,
      todayJst(),
      session.u,
      client,
      limits,
    ),
  });
}
