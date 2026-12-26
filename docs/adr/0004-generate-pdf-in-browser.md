# 0004. PDF はブラウザ内で pdfmake を使って作る

## ステータス

初稿（採用理由は要確認）

## 背景

生成結果の「PDF で保存」は、ブラウザの印刷機能（`window.print()`）を使っていました（c866da5）。印刷ダイアログが開き、既定のプリンター（Windows の Microsoft Print to PDF など）が選ばれてしまう問題がありました（CHANGELOG）。

## 検討した選択肢

- `window.print()` で印刷ダイアログから保存する（それまでの方式）
- pdfmake と Noto Sans JP で、ブラウザ内で .pdf を作る

> 要確認: ほかのライブラリやサーバー側での PDF 生成は検討しましたか。

## 決定

`public/export.js` の `toPdf` で PDF を作り、ファイルとして直接保存する。

## 採用理由

- 印刷ダイアログやプリンターの選択を経ずに保存できる（c3dd9e3、CHANGELOG、`public/app.js` のコメント）

> 要確認: ライブラリに pdfmake、フォントに Noto Sans JP を選んだ理由は何ですか（ライセンスや日本語対応でしょうか）。

> 要確認: サーバー側で作らないのは、入力内容や生成結果をサーバーに保存・送信しない方針や、Workers の CPU 時間の制限と関係がありますか。

## 影響

- ライブラリとフォント（約 12MB）を配信する。読み込みはボタンを初めて押したとき
- 使った文字だけを埋め込み、PDF 内の文字を選択・検索できる
- 斜体のフォントがないため、斜体は通常の字形になる
- Markdown から PDF への変換処理を、Word とは別に保守する
- `npm run vendor` で pdfmake をコピーする。フォントは別に配置する

## 根拠

- コミット: c3dd9e3（#36）、c866da5
- ファイル: `public/export.js`、`public/app.js`、`CHANGELOG.md` の「修正（PDF で保存）」
