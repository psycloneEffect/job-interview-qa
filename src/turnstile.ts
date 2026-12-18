const SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type SiteverifyResponse = {
  success: boolean;
  'error-codes'?: string[];
};

/** Turnstile のトークンをサーバー側で検証する。 */
export async function verifyTurnstile(
  secret: string,
  token: string | undefined,
  ip: string,
): Promise<boolean> {
  if (!token) {
    return false;
  }

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  form.append('remoteip', ip);
  let res: Response;
  try {
    res = await fetch(SITEVERIFY_URL, { method: 'POST', body: form });
  } catch (err) {
    console.error('turnstile siteverify unreachable', err);

    return false;
  }

  if (!res.ok) {
    return false;
  }

  const data = await res.json<SiteverifyResponse>();
  if (!data.success) {
    console.warn('turnstile failed', data['error-codes']);
  }

  return data.success;
}
