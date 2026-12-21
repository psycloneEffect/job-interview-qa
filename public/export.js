// 生成結果を Word（.docx）に変換する。docx ライブラリは重いので、ボタンを押したときに読み込む。
// Markdown は marked のトークンに分解し、見出し・段落・箇条書き・表・引用・コードを Word の要素に写す。

const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Yu Gothic' };
const ORDERED = 'ordered-list';

/** marked のインライン トークンを TextRun / ExternalHyperlink の配列にする。 */
function inlines(d, tokens, style = {}) {
  const out = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push(...inlines(d, t.tokens, { ...style, bold: true }));
        break;
      case 'em':
        out.push(...inlines(d, t.tokens, { ...style, italics: true }));
        break;
      case 'del':
        out.push(...inlines(d, t.tokens, { ...style, strike: true }));
        break;
      case 'codespan':
        out.push(new d.TextRun({ ...style, text: t.text, font: 'Consolas' }));
        break;
      case 'br':
        out.push(new d.TextRun({ ...style, text: '', break: 1 }));
        break;
      case 'link':
        out.push(
          new d.ExternalHyperlink({
            link: t.href,
            children: inlines(d, t.tokens, { ...style, style: 'Hyperlink' }),
          }),
        );
        break;
      default:
        if (t.tokens) out.push(...inlines(d, t.tokens, style));
        else out.push(new d.TextRun({ ...style, text: decode(t.text ?? '') }));
    }
  }
  return out;
}

/** marked はテキストの & < > " ' を実体参照にするので戻す。 */
function decode(text) {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

const HEADINGS = ['HEADING_1', 'HEADING_2', 'HEADING_3'];

/** ブロック トークンを Paragraph / Table の配列にする。 */
function blocks(d, tokens, ctx) {
  const out = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading':
        out.push(
          new d.Paragraph({
            heading: d.HeadingLevel[HEADINGS[Math.min(t.depth, 3) - 1]],
            keepNext: true,
            children: inlines(d, t.tokens),
          }),
        );
        break;
      case 'paragraph':
      case 'text':
        out.push(
          new d.Paragraph({
            ...ctx.paragraph,
            children: inlines(d, t.tokens ?? [t]),
          }),
        );
        break;
      case 'list':
        out.push(...list(d, t, ctx, 0));
        break;
      case 'table':
        out.push(table(d, t), new d.Paragraph({}));
        break;
      case 'blockquote':
        out.push(
          ...blocks(d, t.tokens, {
            ...ctx,
            paragraph: { indent: { left: 400 }, style: 'Quote' },
          }),
        );
        break;
      case 'code':
        for (const line of t.text.split('\n')) {
          out.push(
            new d.Paragraph({
              children: [new d.TextRun({ text: line, font: 'Consolas' })],
            }),
          );
        }
        break;
      case 'hr':
        out.push(
          new d.Paragraph({
            border: {
              bottom: {
                style: d.BorderStyle.SINGLE,
                size: 6,
                color: 'AAAAAA',
                space: 1,
              },
            },
          }),
        );
        break;
      default:
        break;
    }
  }
  return out;
}

function list(d, token, ctx, level) {
  const instance = token.ordered ? ++ctx.listCount : undefined;
  const out = [];
  for (const item of token.items) {
    let first = true;
    for (const child of item.tokens) {
      if (child.type === 'list') {
        out.push(...list(d, child, ctx, level + 1));
        continue;
      }
      if (child.type !== 'text' && child.type !== 'paragraph') {
        out.push(...blocks(d, [child], ctx));
        continue;
      }
      const marker = token.ordered
        ? { numbering: { reference: ORDERED, level, instance } }
        : { bullet: { level } };
      out.push(
        new d.Paragraph({
          ...(first ? marker : { indent: { left: 720 * (level + 1) } }),
          children: inlines(d, child.tokens ?? [child]),
        }),
      );
      first = false;
    }
  }
  return out;
}

function table(d, token) {
  const cell = (c, header) =>
    new d.TableCell({
      children: [
        new d.Paragraph({
          children: inlines(d, c.tokens, header ? { bold: true } : {}),
        }),
      ],
      shading: header
        ? { type: d.ShadingType.CLEAR, color: 'auto', fill: 'E6ECFF' }
        : undefined,
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
    });
  return new d.Table({
    width: { size: 100, type: d.WidthType.PERCENTAGE },
    rows: [
      new d.TableRow({
        tableHeader: true,
        children: token.header.map((c) => cell(c, true)),
      }),
      ...token.rows.map(
        (row) => new d.TableRow({ children: row.map((c) => cell(c, false)) }),
      ),
    ],
  });
}

/** Markdown から .docx の Blob を作る。 */
export async function toDocx(markdown, lexer) {
  const d = await import('/vendor/docx.mjs');
  const children = blocks(d, lexer(markdown), { listCount: 0, paragraph: {} });
  const headingStyle = { paragraph: { keepNext: true } };
  const doc = new d.Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 21 },
          paragraph: { spacing: { after: 80, line: 300 } },
        },
        heading1: headingStyle,
        heading2: headingStyle,
        heading3: headingStyle,
      },
    },
    numbering: {
      config: [
        {
          reference: ORDERED,
          levels: Array.from({ length: 3 }, (_, level) => ({
            level,
            format: d.LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: {
              paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
            },
          })),
        },
      ],
    },
    sections: [{ children }],
  });
  return d.Packer.toBlob(doc);
}
