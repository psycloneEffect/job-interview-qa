import { isRecord, stringField } from './http.js';
import type { ApplicantDocument, UserInput } from './prompt.js';

const MAX_TEXT_CHARS = 30_000;
const MAX_NOTES_CHARS = 8_000;
/** 応募者の資料（履歴書・職務経歴書・ポートフォリオなど）の上限。 */
const MAX_DOCUMENTS = 4;
const MAX_DOCUMENTS_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENT_CHARS = 30_000;
const MAX_DOCUMENT_NAME = 200;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
/** 面接回数（選考の面接の回数）の範囲。 */
const ROUNDS = { min: 1, max: 5, label: '面接回数' } as const;
/** 質問数（1 回の面接あたりの想定質問・逆質問の数）の範囲。 */
const ANSWERS = { min: 3, max: 5, label: '質問数' } as const;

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

/** 文字数の上限。[項目, 上限, 名前] */
const TEXT_LIMITS = [
  ['jobText', MAX_TEXT_CHARS, '求人票のテキスト'],
  ['careerNotes', MAX_NOTES_CHARS, '経歴メモ'],
] as const;

function checkSizes(input: GenerateInput): string | null {
  for (const [key, max, label] of TEXT_LIMITS) {
    if ((input[key]?.length ?? 0) > max) {
      return `${label}は ${max} 文字以内にしてください。`;
    }
  }

  if (((input.pdfBase64?.length ?? 0) * 3) / 4 > MAX_PDF_BYTES) {
    return '求人票の PDF は 5MB 以内にしてください。';
  }

  return null;
}

type DocumentsResult =
  { ok: true; value: ApplicantDocument[] } | { ok: false; error: string };

type DocumentResult =
  { ok: true; value: ApplicantDocument } | { ok: false; error: string };

const BAD_DOCUMENT = '添付資料の形式が正しくありません。';

/** 資料 1 件を検証する。PDF（pdfBase64）か取り出した文字（text）のどちらか一方を持つ。 */
function parseDocument(raw: unknown): DocumentResult {
  if (!isRecord(raw)) {
    return { ok: false, error: BAD_DOCUMENT };
  }

  const name = stringField(raw, 'name')?.slice(0, MAX_DOCUMENT_NAME);
  const text = stringField(raw, 'text');
  const pdfBase64 = stringField(raw, 'pdfBase64');
  if (!name || (text === undefined) === (pdfBase64 === undefined)) {
    return { ok: false, error: BAD_DOCUMENT };
  }

  if (text === undefined) {
    return { ok: true, value: { name, pdfBase64: pdfBase64 ?? '' } };
  }

  return text.length > MAX_DOCUMENT_CHARS
    ? {
        ok: false,
        error: `${name} の文字数は ${MAX_DOCUMENT_CHARS} 文字以内にしてください。`,
      }
    : { ok: true, value: { name, text } };
}

/** 応募者の資料（最大 4 件、合計 10MB）を検証する。 */
function parseDocuments(raw: unknown): DocumentsResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: [] };
  }

  if (!Array.isArray(raw)) {
    return { ok: false, error: BAD_DOCUMENT };
  }

  if (raw.length > MAX_DOCUMENTS) {
    return {
      ok: false,
      error: `添付資料は ${MAX_DOCUMENTS} 件までにしてください。`,
    };
  }

  const value: ApplicantDocument[] = [];
  let bytes = 0;
  for (const item of raw) {
    const parsed = parseDocument(item);
    if (!parsed.ok) {
      return parsed;
    }

    const doc = parsed.value;
    // 文字は UTF-8 で 1 文字 3 バイトとして見積もる
    bytes +=
      doc.text === undefined
        ? (doc.pdfBase64.length * 3) / 4
        : doc.text.length * 3;
    value.push(doc);
  }

  return bytes > MAX_DOCUMENTS_BYTES
    ? { ok: false, error: '添付資料は合計 10MB 以内にしてください。' }
    : { ok: true, value };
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

  const documents = parseDocuments(raw['documents']);
  if (!documents.ok) {
    return documents;
  }

  if (documents.value.length > 0) {
    input.documents = documents.value;
  }

  const error = checkUrl(input.jobUrl) ?? checkSizes(input);

  return error ? { ok: false, error } : { ok: true, input };
}
