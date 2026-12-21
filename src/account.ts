import {
  adminName,
  createSession,
  isAdminSession,
  normalizeUsername,
  readSession,
  registerUser,
  sessionCookie,
  verifyAdmin,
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
import { verifyTurnstile } from './turnstile.js';
import type { RegisterResult } from './auth.js';
import type { Env } from './env.js';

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
  admin = false,
): Promise<Response> {
  const res = json({ username }, status);
  res.headers.append(
    'set-cookie',
    sessionCookie(await createSession(env.SESSION_SECRET, username, admin)),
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

  const ip = ipOf(request);
  const token = stringField(body, 'turnstileToken');
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip))) {
    return errorJson(TURNSTILE_FAILED, 403);
  }

  // 管理者と同じ名前の会員を作らせない（セッションと利用回数が混ざるため）
  const name = normalizeUsername(body['username']);
  if (name && name === adminName(env.ADMIN_ACCOUNT)) {
    const e = REGISTER_ERRORS.username_taken;

    return errorJson(e.message, e.status);
  }

  const client = await clientId(ip, env.CLIENT_ID_SALT);
  const result = await registerUser(
    env.RATE_LIMIT,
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

  const admin = await verifyAdmin(
    {
      account: env.ADMIN_ACCOUNT,
      password: env.ADMIN_PASSWORD,
      secret: env.SESSION_SECRET,
    },
    body['username'],
    body['password'],
  );
  if (admin) {
    return loggedIn(env, admin, 200, true);
  }

  const username = await verifyUser(
    env.RATE_LIMIT,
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

  // 管理者は回数無制限（テスト用）
  if (isAdminSession(session, env.ADMIN_ACCOUNT)) {
    return json({ username: session.u, admin: true, remaining: null });
  }

  const client = await clientId(ipOf(request), env.CLIENT_ID_SALT);

  return json({
    username: session.u,
    remaining: await remaining(
      env.RATE_LIMIT,
      todayJst(),
      session.u,
      client,
      limitsOf(env),
    ),
  });
}
