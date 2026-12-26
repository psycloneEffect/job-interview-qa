import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';

/**
 * 生成 1 回ごとの Claude API の使用量を KV に残す（維持費の見積もり用）。
 * 入力内容・生成結果・ユーザー名・接続元は記録しない。
 * 値ではなくメタデータに入れ、`wrangler kv key list` だけで一覧できるようにする。
 */

const USAGE_TTL_SECONDS = 180 * 24 * 60 * 60;

type Tokens = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type UsageRecord = {
  /** 最後まで使用量を受け取れたか。false なら実際の使用量はこれより多いことがある */
  complete: boolean;
  /** API の呼び出し回数（pause_turn の再開を含む） */
  calls: number;
  webSearches: number;
  models: Record<string, Tokens>;
};

export const newUsageRecord = (): UsageRecord => ({
  complete: false,
  calls: 0,
  webSearches: 0,
  models: {},
});

/**
 * API の応答 1 件分の使用量を足す。
 * フォールバック時、トップレベルの usage は最後の試行しか含まないため、試行ごとの iterations を優先する。
 */
export function addUsage(record: UsageRecord, message: BetaMessage): void {
  const { usage } = message;
  record.calls += 1;
  record.webSearches += usage.server_tool_use?.web_search_requests ?? 0;

  const attempts = usage.iterations?.length ? usage.iterations : [usage];
  for (const attempt of attempts) {
    const model = ('model' in attempt ? attempt.model : null) ?? message.model;
    const tokens = (record.models[model] ??= {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
    tokens.input += attempt.input_tokens;
    tokens.output += attempt.output_tokens;
    tokens.cacheRead += attempt.cache_read_input_tokens ?? 0;
    tokens.cacheWrite += attempt.cache_creation_input_tokens ?? 0;
  }
}

/** 使用量を保存する。失敗しても生成には影響させない。 */
export async function saveUsage(
  kv: KVNamespace,
  date: string,
  record: UsageRecord,
): Promise<void> {
  if (record.calls === 0) {
    return;
  }

  try {
    await kv.put(`usage:${date}:${crypto.randomUUID()}`, '', {
      expirationTtl: USAGE_TTL_SECONDS,
      metadata: record,
    });
  } catch (err) {
    console.error('usage save failed', err);
  }
}
