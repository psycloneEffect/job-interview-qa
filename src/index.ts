import {
  handleLogin,
  handleMe,
  handleRegister,
  readActiveSession,
} from './account.js';
import { clearCookie } from './auth.js';
import { generate } from './generate.js';
import {
  errorJson,
  ipOf,
  json,
  readJson,
  todayJst,
  TURNSTILE_FAILED,
} from './http.js';
import { clientId, consumeGeneration } from './ratelimit.js';
import { clientKeyForRole, limitsForRole, roleOf } from './roles.js';
import { rejectIfClosed, serviceEndOf } from './service-end.js';
import { verifyTurnstile } from './turnstile.js';
import { parseGenerateRequest } from './validate.js';
import type { Env } from './env.js';

async function handleGenerate(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const session = await readActiveSession(request, env);
  if (!session) {
    return errorJson('ログインしてください。', 401);
  }

  const parsed = parseGenerateRequest(await readJson(request));
  if (!parsed.ok) {
    return errorJson(parsed.error, 400);
  }

  const ip = ipOf(request);
  const { input } = parsed;
  if (
    !(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, input.turnstileToken, ip))
  ) {
    return errorJson(TURNSTILE_FAILED, 403);
  }

  const today = todayJst();
  // 管理者は回数無制限（テスト用）。どのカウンタも増やさない
  const role = roleOf(env, session);
  const limits = limitsForRole(env, role);
  const limit = limits
    ? await consumeGeneration(
        env.RATE_LIMIT,
        today,
        session.u,
        clientKeyForRole(role, await clientId(ip, env.CLIENT_ID_SALT)),
        limits,
      )
    : { ok: true as const, remaining: null };
  if (!limit.ok) {
    return errorJson(limit.message, 429);
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  // レスポンスを返した後も生成を続ける
  ctx.waitUntil(
    generate(env, input, { today, remaining: limit.remaining }, writable),
  );

  return new Response(readable, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

type PostHandler = (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
) => Promise<Response>;

/** 提供終了後は受け付けない処理を包む（ログアウトは終了後も使える） */
const untilServiceEnd =
  (handler: PostHandler): PostHandler =>
  async (request, env, ctx) =>
    rejectIfClosed(env) ?? handler(request, env, ctx);

const POST_ROUTES: Record<string, PostHandler> = {
  '/api/register': untilServiceEnd(handleRegister),
  '/api/login': untilServiceEnd(handleLogin),
  '/api/logout': () =>
    Promise.resolve(
      new Response(null, {
        status: 204,
        headers: { 'set-cookie': clearCookie() },
      }),
    ),
  '/api/generate': untilServiceEnd(handleGenerate),
};

/** 状態を変える API は同一オリジンからのリクエストだけ受け付ける（SameSite=Strict と二重に防ぐ） */
function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');

  return origin === null || origin === url.origin;
}

async function handleApi(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  url: URL,
): Promise<Response> {
  if (request.method === 'GET' && url.pathname === '/api/config') {
    return json({
      turnstileSiteKey: env.TURNSTILE_SITE_KEY,
      perUserLimit: Number(env.PER_USER_LIMIT),
      serviceEnd: serviceEndOf(env),
      // INVITE_* を登録していない環境では、招待コードの入力欄を出さない
      inviteEnabled: Boolean(env.INVITE_ACCOUNT),
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/me') {
    return handleMe(request, env);
  }

  const handler = POST_ROUTES[url.pathname];
  if (request.method !== 'POST' || !handler) {
    return errorJson('Not Found', 404);
  }

  if (!sameOrigin(request, url)) {
    return errorJson('Forbidden', 403);
  }

  return handler(request, env, ctx);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    return url.pathname.startsWith('/api/')
      ? handleApi(request, env, ctx, url)
      : env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
