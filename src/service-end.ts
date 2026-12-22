import { errorJson } from './http.js';
import type { Env } from './env.js';

/** 提供終了の情報。画面のお知らせと終了案内に使う。 */
export type ServiceEnd = {
  /** 表示用の終了日時（JST） */
  label: string;
  /** 終了日時を過ぎたか */
  closed: boolean;
};

const JST_FORMAT = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  dateStyle: 'long',
  timeStyle: 'short',
});

/**
 * SERVICE_END_AT（提供を続ける最後の時刻、ISO 8601）を読む。空なら提供終了の予定なし（null）。
 * 読めない値は、提供中のサービスを誤って止めないよう予定なしとして扱い、ログに残す。
 */
export function serviceEndOf(env: Env, now = Date.now()): ServiceEnd | null {
  if (!env.SERVICE_END_AT) {
    return null;
  }

  const endAt = Date.parse(env.SERVICE_END_AT);
  if (Number.isNaN(endAt)) {
    console.error('SERVICE_END_AT を日時として読めません', env.SERVICE_END_AT);

    return null;
  }

  return { label: JST_FORMAT.format(endAt), closed: now > endAt };
}

/** 提供終了後なら 410 の応答を返す。提供中なら null。 */
export function rejectIfClosed(env: Env): Response | null {
  const end = serviceEndOf(env);

  return end?.closed
    ? errorJson(`本サービスは ${end.label} をもって提供を終了しました。`, 410)
    : null;
}
