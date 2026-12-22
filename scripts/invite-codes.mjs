/**
 * 招待コードを作る。使い方は README の「招待コード」を参照。
 *
 *   npm run invite:codes                          A01〜A20 を作る
 *   npm run invite:codes -- --start 5 --count 1   A05 だけを作り直す
 *
 * 出力（invite-codes/ は .gitignore 済み。コミットしない）:
 * - codes-*.csv  配布用のコード一覧（このファイルにしか残らない）
 * - kv-*.json    KV 登録用。コードはハッシュだけを入れる（形式は src/auth.ts の UserRecord）
 */
import { pbkdf2Sync, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

// 読み間違えやすい 0 O 1 I L は使わない（src/invite.ts の CODE_RE と合わせる）
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SECRET_LENGTH = 6;
const ITERATIONS = 10_000;
const OUT_DIR = 'invite-codes';

const { values } = parseArgs({
  options: {
    start: { type: 'string', default: '1' },
    count: { type: 'string', default: '20' },
  },
});
const start = Number(values.start);
const count = Number(values.count);
const last = start + count - 1;
if (
  !Number.isInteger(start) ||
  !Number.isInteger(count) ||
  start < 1 ||
  count < 1 ||
  last > 99
) {
  console.error(
    '--start と --count は、番号が 1〜99 に収まる整数にしてください',
  );
  process.exit(1);
}

const labelOf = (n) => `A${String(n).padStart(2, '0')}`;

const codes = Array.from({ length: count }, (_, i) => ({
  label: labelOf(start + i),
  secret: Array.from(
    { length: SECRET_LENGTH },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join(''),
}));

const records = codes.map(({ label, secret }) => {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(secret, salt, ITERATIONS, 32, 'sha256');

  return {
    key: `invite:${label}`,
    value: JSON.stringify({
      v: 1,
      salt: salt.toString('base64url'),
      hash: hash.toString('base64url'),
      iter: ITERATIONS,
      createdAt: new Date().toISOString(),
    }),
  };
});

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const range =
  count === 1 ? labelOf(start) : `${labelOf(start)}-${labelOf(last)}`;
const csvPath = `${OUT_DIR}/codes-${range}-${stamp}.csv`;
const kvPath = `${OUT_DIR}/kv-${range}-${stamp}.json`;
// Excel で文字化けしないよう BOM を付ける
const csv = `\uFEFF番号,招待コード\r\n${codes
  .map(({ label, secret }) => `${label},${label}-${secret}\r\n`)
  .join('')}`;

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(csvPath, csv, { flag: 'wx', mode: 0o600 });
writeFileSync(kvPath, JSON.stringify(records), { flag: 'wx', mode: 0o600 });

console.log(`${count} 個の招待コード（${range}）を作りました。

配布用の一覧: ${csvPath}
次のコマンドで本番に登録すると使えるようになります（同じ番号の古いコードは無効になります）:

  npx wrangler kv bulk put ${kvPath} --binding USERS --remote`);
