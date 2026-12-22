import type { Limits } from './ratelimit.js';

export type Env = {
  ASSETS: Fetcher;
  RATE_LIMIT: KVNamespace;
  USERS: KVNamespace;
  ANTHROPIC_API_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  CLIENT_ID_SALT: string;
  SESSION_SECRET: string;
  ADMIN_ACCOUNT: string;
  ADMIN_PASSWORD: string;
  INVITE_ACCOUNT: string;
  INVITE_PASSWORD: string;
  INVITE_LIMIT: string;
  TURNSTILE_SITE_KEY: string;
  MODEL: string;
  EFFORT: string;
  DAILY_LIMIT: string;
  PER_USER_LIMIT: string;
  PER_CLIENT_LIMIT: string;
  REGISTRATIONS_PER_CLIENT: string;
  SERVICE_END_AT: string;
};

export const limitsOf = (env: Env): Limits => ({
  daily: Number(env.DAILY_LIMIT),
  perUser: Number(env.PER_USER_LIMIT),
  perClient: Number(env.PER_CLIENT_LIMIT),
  registrationsPerClient: Number(env.REGISTRATIONS_PER_CLIENT),
});
