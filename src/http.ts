export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const errorJson = (message: string, status: number): Response =>
  json({ error: message }, status);

export const BAD_REQUEST = 'リクエストの形式が正しくありません。';
export const TURNSTILE_FAILED =
  'ボット判定に失敗しました。ページを再読み込みしてください。';

/** 今日の日付（JST）を yyyymmdd で返す。 */
export function todayJst(): string {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);

  return d.toISOString().slice(0, 10).replaceAll('-', '');
}

export const ipOf = (request: Request): string =>
  request.headers.get('cf-connecting-ip') ?? 'unknown';

/** リクエスト本文を JSON として読む。読めなければ null。 */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** 文字列のプロパティを取り出す。空白だけなら undefined。 */
export function stringField(
  obj: Record<string, unknown>,
  key: string,
): string | undefined {
  const v = obj[key];

  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
