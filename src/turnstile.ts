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
    console.warn('turnstile token missing');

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

  // シークレットキーの誤りなどは 2xx 以外で返ることがあるため、状態に関係なく理由を読んで残す
  const data = await res.json<SiteverifyResponse>().catch(() => null);
  if (!res.ok || !data?.success) {
    console.warn('turnstile failed', res.status, data?.['error-codes']);

    return false;
  }

  return true;
}
