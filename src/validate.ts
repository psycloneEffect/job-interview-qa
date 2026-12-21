import { isRecord, stringField } from './http.js';
import type { UserInput } from './prompt.js';

const MAX_TEXT_CHARS = 30_000;
const MAX_NOTES_CHARS = 8_000;
/** 履歴書・職務経歴書（Word・Excel から取り出した文字）の上限。 */
const MAX_RESUME_CHARS = 30_000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
/** 面接回数（選考の面接の回数）の範囲。 */
const ROUNDS = { min: 1, max: 5, label: '面接回数' } as const;
/** 質問数（1 回の面接あたりの想定質問・逆質問の数）の範囲。 */
const ANSWERS = { min: 3, max: 5, label: '質問数' } as const;

export type GenerateInput = UserInput & {
  pdfBase64?: string;
  /** 履歴書の PDF。Word・Excel はブラウザで文字にして resumeText で送る。 */
  resumePdfBase64?: string;
  /** 職務経歴書の PDF。Word・Excel はブラウザで文字にして cvText で送る。 */
  cvPdfBase64?: string;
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

function checkCount(
  raw: unknown,
  range: { min: number; max: number; label: string },
): CountResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: undefined };
  }

  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < range.min || n > range.max) {
    return {
      ok: false,
      error: `${range.label}は ${range.min}〜${range.max} の整数で指定してください。`,
    };
  }

  return { ok: true, value: n };
}

/** 面接回数と質問数を検証して input に入れる。エラーがあれば文言を返す。 */
function applyCounts(
  raw: Record<string, unknown>,
  input: GenerateInput,
): string | null {
  const rounds = checkCount(raw['interviewRounds'], ROUNDS);
  if (!rounds.ok) {
    return rounds.error;
  }

  const answers = checkCount(raw['answerCount'], ANSWERS);
  if (!answers.ok) {
    return answers.error;
  }

  if (rounds.value !== undefined) {
    input.interviewRounds = rounds.value;
  }

  if (answers.value !== undefined) {
    input.answerCount = answers.value;
  }

  return null;
}

const STRING_FIELDS = [
  'jobUrl',
  'jobText',
  'careerNotes',
  'resumeText',
  'cvText',
  'pdfBase64',
  'resumePdfBase64',
  'cvPdfBase64',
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

/** 文字数の上限。[項目, 上限, 名前] */
const TEXT_LIMITS = [
  ['jobText', MAX_TEXT_CHARS, '求人票のテキスト'],
  ['careerNotes', MAX_NOTES_CHARS, '経歴メモ'],
  ['resumeText', MAX_RESUME_CHARS, '履歴書の文字'],
  ['cvText', MAX_RESUME_CHARS, '職務経歴書の文字'],
] as const;

/** PDF（base64）の上限。[項目, 名前] */
const PDF_LIMITS = [
  ['pdfBase64', '求人票の PDF'],
  ['resumePdfBase64', '履歴書'],
  ['cvPdfBase64', '職務経歴書'],
] as const;

function checkSizes(input: GenerateInput): string | null {
  for (const [key, max, label] of TEXT_LIMITS) {
    if ((input[key]?.length ?? 0) > max) {
      return `${label}は ${max} 文字以内にしてください。`;
    }
  }

  for (const [key, label] of PDF_LIMITS) {
    if (((input[key]?.length ?? 0) * 3) / 4 > MAX_PDF_BYTES) {
      return `${label}は 5MB 以内にしてください。`;
    }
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

  const counts = applyCounts(raw, input);
  if (counts) {
    return { ok: false, error: counts };
  }

  const error = checkUrl(input.jobUrl) ?? checkSizes(input);

  return error ? { ok: false, error } : { ok: true, input };
}
