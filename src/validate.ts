import { isRecord, stringField } from './http.js';
import type { UserInput } from './prompt.js';

const MAX_TEXT_CHARS = 30_000;
const MAX_NOTES_CHARS = 8_000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 15;

export type GenerateInput = UserInput & {
  pdfBase64?: string;
  turnstileToken?: string;
};

export type ParseResult =
  { ok: true; input: GenerateInput } | { ok: false; error: string };

function checkUrl(url: string | undefined): string | null {
  if (url === undefined) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '求人 URL の形式が正しくありません。';
  }

  return parsed.protocol === 'https:' || parsed.protocol === 'http:'
    ? null
    : '求人 URL は http(s) で指定してください。';
}

type CountResult =
  { ok: true; value: number | undefined } | { ok: false; error: string };

function checkQuestionCount(raw: unknown): CountResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: undefined };
  }

  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < MIN_QUESTIONS || n > MAX_QUESTIONS) {
    return {
      ok: false,
      error: `質問数は ${MIN_QUESTIONS}〜${MAX_QUESTIONS} の整数で指定してください。`,
    };
  }

  return { ok: true, value: n };
}

const STRING_FIELDS = [
  'jobUrl',
  'jobText',
  'careerNotes',
  'stage',
  'pdfBase64',
  'turnstileToken',
] as const;

function pickStrings(raw: Record<string, unknown>): GenerateInput {
  const input: GenerateInput = {};
  for (const key of STRING_FIELDS) {
    const v = stringField(raw, key);
    if (v !== undefined) {
      input[key] = v;
    }
  }

  return input;
}

function checkSizes(input: GenerateInput): string | null {
  if ((input.jobText?.length ?? 0) > MAX_TEXT_CHARS) {
    return `求人票のテキストは ${MAX_TEXT_CHARS} 文字以内にしてください。`;
  }

  if ((input.careerNotes?.length ?? 0) > MAX_NOTES_CHARS) {
    return `経歴メモは ${MAX_NOTES_CHARS} 文字以内にしてください。`;
  }

  if (((input.pdfBase64?.length ?? 0) * 3) / 4 > MAX_PDF_BYTES) {
    return 'PDF は 5MB 以内にしてください。';
  }

  return null;
}

/** /api/generate の本文を検証し、使う項目だけを取り出す。 */
export function parseGenerateRequest(raw: unknown): ParseResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'リクエストの形式が正しくありません。' };
  }

  const input = pickStrings(raw);
  if (!input.jobUrl && !input.jobText && !input.pdfBase64) {
    return {
      ok: false,
      error: '求人 URL、求人票のテキスト、PDF のいずれかを入力してください。',
    };
  }

  const count = checkQuestionCount(raw['questionCount']);
  if (!count.ok) {
    return count;
  }

  if (count.value !== undefined) {
    input.questionCount = count.value;
  }

  const error = checkUrl(input.jobUrl) ?? checkSizes(input);

  return error ? { ok: false, error } : { ok: true, input };
}
