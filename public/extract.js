// 応募者の資料（履歴書・職務経歴書・ポートフォリオなど）のファイルを、API に送れる形に変える。
// PDF は base64 のまま送り、Word（.docx）と Excel（.xlsx）はブラウザの中で文字だけを取り出す。
// .docx / .xlsx は XML を ZIP にまとめた形式なので、ZIP の展開は DecompressionStream、
// XML の解析は DOMParser で行い、外部ライブラリは使わない。

/** 1 回の作成で添付できる件数と合計サイズ（src/validate.ts と合わせる）。 */
export const MAX_FILES = 4;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
/** サーバー側の上限（src/validate.ts の MAX_DOCUMENT_CHARS）と合わせる。 */
export const MAX_TEXT_CHARS = 30_000;

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const S_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

/** ファイルの種類を拡張子で判定する。 */
export function kindOf(file) {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'doc' || ext === 'xls')
    throw new Error(
      '古い形式（.doc / .xls）は読めません。.docx / .xlsx か PDF で保存し直してください。',
    );
  throw new Error(
    'Word（.docx）、Excel（.xlsx）、PDF のいずれかを選んでください。',
  );
}

/**
 * ファイルを読み、{ pdfBase64 } か { text } を返す。
 * 読めないときは、利用者に見せる文言の Error を投げる。
 */
export async function readDocument(file) {
  if (file.size > MAX_TOTAL_BYTES) {
    throw new Error('10MB を超えるファイルは添付できません。');
  }
  const kind = kindOf(file);
  if (kind === 'pdf') return { pdfBase64: await toBase64(file) };

  let text;
  try {
    const zip = await openZip(await file.arrayBuffer());
    text = kind === 'docx' ? await docxText(zip) : await xlsxText(zip);
  } catch {
    throw new Error(
      'ファイルを読み取れませんでした。壊れていないか、パスワードが掛かっていないか確認してください。',
    );
  }
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  if (text === '') throw new Error('ファイルから文字を取り出せませんでした。');
  if (text.length > MAX_TEXT_CHARS) {
    throw new Error(
      `文字数が多すぎます（${text.length} 文字。上限 ${MAX_TEXT_CHARS} 文字）。`,
    );
  }
  return { text };
}

export function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// ---- ZIP ----

/** ZIP の中央ディレクトリを読み、名前 → 展開関数 の Map を返す。 */
async function openZip(buffer) {
  const view = new DataView(buffer);
  // 末尾の End of Central Directory（コメント分を含めて最大 64KB 前まで探す）
  let eocd = -1;
  for (
    let i = buffer.byteLength - 22;
    i >= Math.max(0, buffer.byteLength - 65_557);
    i--
  ) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');

  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('bad zip');
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(new Uint8Array(buffer, p + 46, nameLen));
    entries.set(name, () => inflate(buffer, local, size, method));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflate(buffer, local, size, method) {
  const view = new DataView(buffer);
  if (view.getUint32(local, true) !== 0x04034b50) throw new Error('bad zip');
  const start =
    local +
    30 +
    view.getUint16(local + 26, true) +
    view.getUint16(local + 28, true);
  const data = new Uint8Array(buffer, start, size);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw new Error('unsupported compression');
  const stream = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

async function readXml(zip, name) {
  const open = zip.get(name);
  if (!open) return null;
  const doc = new DOMParser().parseFromString(await open(), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0)
    throw new Error('bad xml');
  return doc;
}

// ---- Word ----

async function docxText(zip) {
  const doc = await readXml(zip, 'word/document.xml');
  if (!doc) throw new Error('no document.xml');
  // テキストボックスは新旧 2 通りの表現（Choice と Fallback）で同じ文字を持つので、片方を捨てる
  for (const el of [...doc.getElementsByTagNameNS(MC_NS, 'Fallback')])
    el.remove();

  const lines = [];
  // 入れ子の段落（段落内のテキストボックス）も 1 段落として数え、外側の段落からは除く
  for (const para of doc.getElementsByTagNameNS(W_NS, 'p')) {
    lines.push(paragraphText(para));
  }
  return lines.join('\n');
}

function paragraphText(para) {
  let text = '';
  const walk = (node) => {
    for (const child of node.children) {
      if (child.namespaceURI === W_NS && child.localName === 'p') continue;
      if (child.namespaceURI === W_NS) {
        if (child.localName === 't') text += child.textContent;
        else if (child.localName === 'tab') text += '\t';
        else if (child.localName === 'br' || child.localName === 'cr')
          text += '\n';
      }
      walk(child);
    }
  };
  walk(para);
  return text;
}

// ---- Excel ----

async function xlsxText(zip) {
  const workbook = await readXml(zip, 'xl/workbook.xml');
  const rels = await readXml(zip, 'xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new Error('no workbook');

  const targets = new Map();
  for (const rel of rels.getElementsByTagName('Relationship')) {
    const target = rel.getAttribute('Target').replace(/^\/?(xl\/)?/, '');
    targets.set(rel.getAttribute('Id'), `xl/${target}`);
  }

  const shared = await sharedStrings(zip);
  const dateStyles = await dateStyleIndexes(zip);
  const parts = [];
  for (const sheet of workbook.getElementsByTagNameNS(S_NS, 'sheet')) {
    const path = targets.get(sheet.getAttributeNS(R_NS, 'id'));
    const xml = path ? await readXml(zip, path) : null;
    if (!xml) continue;
    const rows = sheetRows(xml, shared, dateStyles);
    if (rows.length > 0)
      parts.push(`## ${sheet.getAttribute('name')}\n${rows.join('\n')}`);
  }
  return parts.join('\n\n');
}

async function sharedStrings(zip) {
  const doc = await readXml(zip, 'xl/sharedStrings.xml');
  if (!doc) return [];
  return [...doc.getElementsByTagNameNS(S_NS, 'si')].map(richText);
}

/** <si> や <is> の中の文字（ふりがな <rPh> は除く）。 */
function richText(el) {
  return [...el.getElementsByTagNameNS(S_NS, 't')]
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent)
    .join('');
}

function sheetRows(doc, shared, dateStyles) {
  const rows = [];
  for (const row of doc.getElementsByTagNameNS(S_NS, 'row')) {
    const cells = [];
    for (const cell of row.getElementsByTagNameNS(S_NS, 'c')) {
      const value = cellValue(cell, shared, dateStyles).trim();
      if (value !== '') cells.push(value);
    }
    if (cells.length > 0) rows.push(cells.join('\t'));
  }
  return rows;
}

/** 日付の表示形式のうち、組み込みのもの（ja-JP の和暦などを含む）の番号。 */
const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53,
  54, 55, 56, 57, 58,
]);

/** 日付の表示形式を使っているセルスタイル（cellXfs の位置）の集合。 */
async function dateStyleIndexes(zip) {
  const doc = await readXml(zip, 'xl/styles.xml');
  const result = new Set();
  if (!doc) return result;
  const custom = new Set();
  for (const fmt of doc.getElementsByTagNameNS(S_NS, 'numFmt')) {
    // 引用符と [] の中を除いて、年・月・日の記号があれば日付とみなす
    const code = fmt
      .getAttribute('formatCode')
      .replace(/"[^"]*"|\[[^\]]*\]/g, '');
    if (/[ymdg]/i.test(code)) custom.add(Number(fmt.getAttribute('numFmtId')));
  }
  const xfs = doc.getElementsByTagNameNS(S_NS, 'cellXfs')[0];
  if (!xfs) return result;
  [...xfs.getElementsByTagNameNS(S_NS, 'xf')].forEach((xf, i) => {
    const id = Number(xf.getAttribute('numFmtId'));
    if (BUILTIN_DATE_FORMATS.has(id) || custom.has(id)) result.add(i);
  });
  return result;
}

/** Excel の日付シリアル値（1900 年基準）を yyyy/mm/dd にする。 */
function serialToDate(serial) {
  const date = new Date(
    Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000,
  );
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}`;
}

function cellValue(cell, shared, dateStyles) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') {
    const is = cell.getElementsByTagNameNS(S_NS, 'is')[0];
    return is ? richText(is) : '';
  }
  const v = cell.getElementsByTagNameNS(S_NS, 'v')[0]?.textContent ?? '';
  if (type === 's') return shared[Number(v)] ?? '';
  if (type === 'b') return v === '1' ? 'TRUE' : 'FALSE';
  const style = Number(cell.getAttribute('s') ?? 0);
  if (
    v !== '' &&
    (!type || type === 'n') &&
    dateStyles.has(style) &&
    Number(v) >= 1
  ) {
    return serialToDate(Number(v));
  }
  return v;
}
