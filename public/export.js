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

// ---- PDF ----
// pdfmake（MIT）と Noto Sans JP（OFL）で、印刷ダイアログを使わずに PDF ファイルを直接作る。
// フォントは使った文字だけが PDF に埋め込まれる（ファイルは軽い）。ライブラリとフォントは
// 合わせて約 12MB あるので、ボタンを押したときに初めて読み込む（2 回目からはブラウザのキャッシュ）。

const PDF_FONT_DIR = '/vendor/fonts/';
const ACCENT = '#2a46b8';
const MUTED = '#5b6478';
const RULE = '#c9d0e0';

let pdfMakeReady = null;

function loadPdfMake() {
  pdfMakeReady ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/pdfmake.min.js';
    script.onload = () => {
      const base = new URL(PDF_FONT_DIR, location.href).href;
      const regular = `${base}NotoSansJP-Regular.ttf`;
      const bold = `${base}NotoSansJP-Bold.ttf`;
      // 斜体のフォントは無いので、斜体は通常・太字の字形で代用する
      window.pdfMake.fonts = {
        NotoSansJP: {
          normal: regular,
          bold,
          italics: regular,
          bolditalics: bold,
        },
      };
      resolve(window.pdfMake);
    };
    script.onerror = () => {
      pdfMakeReady = null;
      reject(new Error('PDF 作成ライブラリを読み込めませんでした'));
    };
    document.head.append(script);
  });
  return pdfMakeReady;
}

/** marked のインライン トークンを pdfmake の text 配列にする。 */
function pdfInlines(tokens, style = {}) {
  const out = [];
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        out.push(...pdfInlines(t.tokens, { ...style, bold: true }));
        break;
      case 'em':
        out.push(...pdfInlines(t.tokens, { ...style, italics: true }));
        break;
      case 'del':
        out.push(
          ...pdfInlines(t.tokens, { ...style, decoration: 'lineThrough' }),
        );
        break;
      case 'codespan':
        out.push({ ...style, text: t.text, background: '#eef1f7' });
        break;
      case 'br':
        out.push({ ...style, text: '\n' });
        break;
      case 'link':
        out.push(
          ...pdfInlines(t.tokens, {
            ...style,
            link: t.href,
            color: ACCENT,
            decoration: 'underline',
          }),
        );
        break;
      default:
        if (t.tokens) out.push(...pdfInlines(t.tokens, style));
        else out.push({ ...style, text: decode(t.text ?? '') });
    }
  }
  return out;
}

const PDF_HEADINGS = ['h1', 'h2', 'h3'];

/** ブロック トークンを pdfmake の content 配列にする。 */
function pdfBlocks(tokens) {
  const out = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading':
        out.push({
          text: pdfInlines(t.tokens),
          style: PDF_HEADINGS[Math.min(t.depth, 3) - 1],
          headlineLevel: t.depth,
        });
        break;
      case 'paragraph':
      case 'text':
        out.push({ text: pdfInlines(t.tokens ?? [t]), style: 'p' });
        break;
      case 'list':
        out.push(pdfList(t));
        break;
      case 'table':
        out.push(pdfTable(t));
        break;
      case 'blockquote':
        out.push({
          table: { widths: ['*'], body: [[{ stack: pdfBlocks(t.tokens) }]] },
          layout: {
            vLineWidth: (i) => (i === 0 ? 3 : 0),
            hLineWidth: () => 0,
            vLineColor: () => '#7b4fe0',
            fillColor: () => '#f5f6fb',
            paddingLeft: () => 10,
            paddingTop: () => 6,
            paddingBottom: () => 2,
          },
          color: MUTED,
          margin: [0, 2, 0, 8],
        });
        break;
      case 'code':
        out.push({
          text: t.text,
          style: 'p',
          background: '#eef1f7',
          preserveLeadingSpaces: true,
        });
        break;
      case 'hr':
        out.push({
          canvas: [
            {
              type: 'line',
              x1: 0,
              y1: 0,
              x2: 515,
              y2: 0,
              lineWidth: 0.5,
              lineColor: RULE,
            },
          ],
          margin: [0, 6, 0, 10],
        });
        break;
      default:
        break;
    }
  }
  return out;
}

function pdfList(token) {
  const items = token.items.map((item) => {
    const stack = [];
    for (const child of item.tokens) {
      if (child.type === 'list') stack.push(pdfList(child));
      else if (child.type === 'text' || child.type === 'paragraph')
        stack.push({ text: pdfInlines(child.tokens ?? [child]) });
      else stack.push(...pdfBlocks([child]));
    }
    return { stack, margin: [0, 0, 0, 3] };
  });
  return {
    [token.ordered ? 'ol' : 'ul']: items,
    margin: [0, 0, 0, 8],
  };
}

function pdfTable(token) {
  const cell = (c, header) => ({
    text: pdfInlines(c.tokens, header ? { bold: true } : {}),
    fillColor: header ? '#e6ecff' : undefined,
  });
  return {
    table: {
      headerRows: 1,
      widths: token.header.map(() => '*'),
      body: [
        token.header.map((c) => cell(c, true)),
        ...token.rows.map((row) => row.map((c) => cell(c, false))),
      ],
      dontBreakRows: true,
    },
    layout: {
      hLineColor: () => RULE,
      vLineColor: () => RULE,
      hLineWidth: () => 0.5,
      vLineWidth: () => 0.5,
      paddingLeft: () => 5,
      paddingRight: () => 5,
      paddingTop: () => 3,
      paddingBottom: () => 3,
    },
    fontSize: 9.5,
    margin: [0, 2, 0, 10],
  };
}

/** Markdown から PDF の Blob を作る。title は PDF の文書情報に入れる。 */
export async function toPdf(markdown, lexer, title) {
  const pdfMake = await loadPdfMake();
  const doc = {
    pageSize: 'A4',
    pageMargins: [40, 48, 40, 48],
    info: { title },
    content: pdfBlocks(lexer(markdown)),
    defaultStyle: { font: 'NotoSansJP', fontSize: 10.5, lineHeight: 1.35 },
    styles: {
      h1: { fontSize: 17, bold: true, margin: [0, 0, 0, 10] },
      h2: { fontSize: 14, bold: true, color: ACCENT, margin: [0, 14, 0, 6] },
      h3: { fontSize: 12, bold: true, margin: [0, 10, 0, 4] },
      p: { margin: [0, 0, 0, 6] },
    },
    // 見出しがページの最後の行に取り残されないよう、次の要素と同じページに送る
    pageBreakBefore: (node, nodes) =>
      node.headlineLevel !== undefined &&
      nodes.getFollowingNodesOnPage().length === 0,
    footer: (page, pages) => ({
      text: `${page} / ${pages}`,
      alignment: 'center',
      fontSize: 8,
      color: MUTED,
      margin: [0, 16, 0, 0],
    }),
  };
  return pdfMake.createPdf(doc).getBlob();
}
