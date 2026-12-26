import Anthropic from '@anthropic-ai/sdk';
import { buildUserText, SYSTEM_PROMPT } from './prompt.js';
import { addUsage, newUsageRecord, saveUsage } from './usage.js';
import type { Env } from './env.js';
import type { UsageRecord } from './usage.js';
import type { GenerateInput } from './validate.js';
import type {
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';

const MAX_CONTINUATIONS = 4;
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

type Send = (event: string, data: unknown) => Promise<void>;

function buildContent(
  input: GenerateInput,
  today: string,
): BetaContentBlockParam[] {
  const pdfs: { title: string; data: string }[] = [];
  if (input.pdfBase64) {
    pdfs.push({ title: '求人票', data: input.pdfBase64 });
  }

  for (const doc of input.documents ?? []) {
    if (doc.pdfBase64 !== undefined) {
      pdfs.push({ title: doc.name, data: doc.pdfBase64 });
    }
  }

  const content: BetaContentBlockParam[] = pdfs.map(({ title, data }) => ({
    type: 'document',
    title,
    source: { type: 'base64', media_type: 'application/pdf', data },
  }));
  content.push({ type: 'text', text: buildUserText(input, today) });

  return content;
}

/** 1 回分の API 呼び出しをストリーミングし、テキストとツールの状況を中継する。 */
async function streamOnce(
  client: Anthropic,
  env: Env,
  messages: BetaMessageParam[],
  send: Send,
  usage: UsageRecord,
): Promise<BetaMessage> {
  const stream = client.beta.messages.stream({
    model: env.MODEL,
    max_tokens: 32_000,
    system: SYSTEM_PROMPT,
    output_config: { effort: env.EFFORT as Effort },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    tools: [
      { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 3 },
      { type: 'web_search_20260318', name: 'web_search', max_uses: 3 },
    ],
    messages,
  });
  try {
    for await (const event of stream) {
      if (
        event.type === 'content_block_start' &&
        event.content_block.type === 'server_tool_use'
      ) {
        await send('status', { tool: event.content_block.name });
      } else if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        await send('delta', { text: event.delta.text });
      }
    }
  } catch (err) {
    // 通信の中断や API のエラーで止まっても、そこまでに分かった使用量は残す
    if (stream.currentMessage) {
      addUsage(usage, stream.currentMessage);
    }

    throw err;
  }

  const message = await stream.finalMessage();
  addUsage(usage, message);

  return message;
}

/** 終了理由ごとの扱い。続けるなら true。 */
async function handleStop(
  message: BetaMessage,
  messages: BetaMessageParam[],
  send: Send,
): Promise<boolean> {
  switch (message.stop_reason) {
    case 'pause_turn': {
      messages.push({ role: 'assistant', content: message.content });

      return true;
    }

    case 'refusal': {
      await send('error', {
        message:
          'この求人内容では生成できませんでした。入力を見直してください。',
      });

      return false;
    }

    case 'max_tokens': {
      await send('error', {
        message: '出力が上限に達したため、途中で終了しました。',
      });

      return false;
    }

    default: {
      return false;
    }
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.APIError) {
    console.error('generate failed', err.status, err.message);
  } else {
    console.error('generate failed', err);
  }

  return err instanceof Anthropic.RateLimitError
    ? '混み合っています。しばらくしてから再度お試しください。'
    : '生成中にエラーが発生しました。';
}

/**
 * 想定問答を生成し、Server-Sent Events（meta / status / delta / error / done）で書き出す。
 * pause_turn（サーバーツールの長い処理）は会話を続けて再開する。
 */
export async function generate(
  env: Env,
  input: GenerateInput,
  meta: { today: string; remaining: number | null },
  writable: WritableStream<Uint8Array>,
): Promise<void> {
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const send: Send = (event, data) =>
    writer.write(
      encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    );
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const messages: BetaMessageParam[] = [
    { role: 'user', content: buildContent(input, meta.today) },
  ];

  const usage = newUsageRecord();

  try {
    await send('meta', { date: meta.today, remaining: meta.remaining });
    let next = true;
    for (let i = 0; next && i <= MAX_CONTINUATIONS; i++) {
      const message = await streamOnce(client, env, messages, send, usage);
      next = await handleStop(message, messages, send);
    }

    usage.complete = true;
    await send('done', {});
  } catch (err) {
    await send('error', { message: errorMessage(err) }).catch(() => null);
  } finally {
    await writer.close().catch(() => null);
    await saveUsage(env.RATE_LIMIT, meta.today, usage);
  }
}
