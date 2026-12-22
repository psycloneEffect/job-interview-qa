# Changelog

この Web サービスの変更履歴です。形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に、バージョンは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

## [Unreleased]

### 変更（公開先）

- 本番の Cloudflare アカウントを `psyclone-ai-business` に変え、公開 URL を <https://job-interview-qa.ai-job-seekers.workers.dev/> にした。KV と Turnstile は新しいアカウントのものに差し替えた。会員データは 0 件だったため移行していない（#41）
- デプロイを Workers Builds から GitHub Actions（`deploy` ジョブ）に変えた

### 追加（文書）

- ウェルビーへの移管ロードマップ `docs/roadmap/welbe-transfer.md` を追加した（#38）

### 修正（PDF で保存）

- 「PDF で保存」がブラウザの印刷ダイアログを開き、既定のプリンター（Windows の Microsoft Print to PDF など）が選ばれてしまう問題を直した。pdfmake（MIT、`public/vendor/pdfmake.min.js`）と Noto Sans JP（OFL、`public/vendor/fonts/`）で PDF をブラウザ内で作り、.pdf ファイルとして直接保存する。見出し・段落・箇条書き・表・引用・リンクを写し、A4・ページ番号付き。フォントは使った文字だけを埋め込み、文字の選択・検索ができる。ライブラリとフォントはボタンを押したときに読み込む
- `npm run vendor` に pdfmake のコピーを加えた

### 変更（フォント）

- 画面のフォントを Noto Sans JP（Google Fonts、ウェイト 400〜700 の可変フォント、`display=swap`）にした。読み込めないときはヒラギノ角ゴ・メイリオなど OS の日本語フォントで表示する

### 追加（応募者の資料）

- 入力フォームの経歴メモの下に、履歴書・職務経歴書・ポートフォリオなどの資料を添付する欄を追加した。Word（.docx）・Excel（.xlsx）・PDF を最大 4 件、合計 10MB まで、何回かに分けて追加でき、一覧の × で外せる。PDF はファイル名をタイトルにした文書として Claude API に送り、Word と Excel はブラウザの中で文字だけを取り出して送る（`public/extract.js`、外部ライブラリなし。Excel の日付は yyyy/mm/dd に直す）。古い .doc / .xls は読めない旨を表示する
- API に `documents`（`{ name, text }` または `{ name, pdfBase64 }` の配列、最大 4 件・合計 10MB、文字は各 30,000 文字まで）を追加した。システムプロンプトでは、経歴メモと資料の事実だけを使い、食い違いは要確認事項に挙げ、氏名・住所・連絡先・生年月日などは出力に書き写さないよう指示した

### 変更（招待アカウント）

- 招待アカウントでログインしたときの表示を、アカウント名ではなく「施設利用者（本日の残り N 回）」にした
- 招待アカウントの回数制限を、アカウント全体で 1 日 20 回から、接続元（IP アドレス）ごとに 1 日 5 回（`INVITE_LIMIT`）に変えた。接続元のカウンタは会員とは別に数える

### 変更（出力形式）

- 生成結果の保存を「Markdown をダウンロード」から「Word で保存」と「PDF で保存」の 2 つに変えた。Word はブラウザ内で .docx を作成し（見出しは Word 組み込みの見出し 1〜3、見出しは次の段落と分離しない）、PDF はブラウザの印刷機能で生成結果だけを出力する
- 「コピー」は Markdown ではなく、見出し・太字・表の書式付きでコピーするようにした（Word やメールにそのまま貼り付けられる）
- `docx`（MIT）を `public/vendor/docx.mjs` に同梱し、`npm run vendor` の対象に加えた。ボタンを押したときだけ読み込む

### 追加

- ライト／ダークモードの切り替えスイッチをヘッダーに追加した。選択は `localStorage` に保存し、未選択のときは OS の設定に従う。読み込み時のちらつきを防ぐため `public/theme.js` を `<head>` で同期読み込みする
- 画面の配色を CSS 変数で整理し、背景・フォームのカード・入力欄・ボタン・表に適用した。Turnstile のウィジェットもテーマに合わせて描き直す
- 画面デザインを刷新した。ヘッダーにロゴ、トップにキャッチコピーと特長チップ付きのヒーロー、「3 ステップ」の使い方カードを追加し、フォームは大きめの角丸カード・セクション見出し・PDF のドロップ枠風の選択欄・グラデーションの「作成する」ボタンにした。ログインと会員登録の切り替えはセグメント型に、生成結果は見出しに左罫線を付けて読みやすくした（ライト／ダーク両対応、狭い画面では 1 列）

### 変更

- `package.json` に `packageManager`（`npm@11.21.3`）を追加し、Workers Builds でも npm 11 を使うようにした（`engines` との不一致による `EBADENGINE` 警告の解消）
- README のデプロイ手順を Workers Builds（`main` への push で自動デプロイ）前提に書き換えた
- 入力フォームの「回答数（1 回の面接あたり）」を「質問数（1 回の面接あたり）」に改めた。入力検証のエラー文言とシステムプロンプトの呼び方もそろえた（API のフィールド名 `answerCount` は変えない）

### セキュリティ

- `npm audit fix` で開発依存の脆弱性（critical 1 / moderate 12。cross-spawn・minimatch・semver ほか）を解消した。本番バンドルへの影響はない

## [0.4.0] - 2026-12-21

### 追加

- 施設利用者向けの招待アカウント。Secret の `INVITE_ACCOUNT` / `INVITE_PASSWORD` でログインできる（照合は管理者と同じ方式）
- 招待アカウントの回数制限 `INVITE_LIMIT`（既定 20 回／日）。会員ごとの上限の代わりに使い、接続元ごとの上限はかけない。全体の上限には数える
- `wrangler.jsonc` の `secrets.required` に `INVITE_ACCOUNT` / `INVITE_PASSWORD` を追加した

### 変更

- 管理者と招待アカウントの照合・判定を `src/roles.ts` にまとめた。セッションの種別は `r`（`admin` / `invite`）で持つ（v0.3.0 の `a` も管理者として読む）
- `/api/me` は `admin` の代わりに `role`（`admin` / `invite` / `null`）を返す
- 招待アカウントと同じ名前の会員登録を拒否するようにした

## [0.3.0] - 2026-12-21

### 追加

- 管理者ログイン。Secret の `ADMIN_ACCOUNT` / `ADMIN_PASSWORD` をログイン画面に入力するとログインできる（KV には保存しない。HMAC で固定長にしてから時間一定で照合）
- `wrangler.jsonc` に `secrets.required` を追加し、必要な Secret の名前（値ではない）を列挙した。未登録のまま `wrangler deploy` すると止まる
- `.dev.vars.example` に `ADMIN_ACCOUNT` / `ADMIN_PASSWORD` を追加した
- 管理者は生成回数を無制限にした（テスト用。全体・会員・接続元のどのカウンタにも数えない）。画面には「管理者・回数無制限」と表示する

### 変更

- 管理者と同じ名前の会員登録を拒否するようにした
- ログイン画面の入力規則（ユーザー名の文字種・最小文字数、パスワードの最小文字数）を会員登録のときだけ課すようにした

## [0.2.0] - 2026-12-21

### 変更

- 「面接段階」と「質問数」（3〜15、既定 10）の入力をやめ、プルダウンの「面接回数」（1〜5、既定 3）と「回答数」（1 回の面接あたり 3〜5、既定 3）に置き換えた。`/api/generate` の `stage` `questionCount` は `interviewRounds` `answerCount` に変わる
- 出力を面接の回ごと（第 1 回〜第 N 回）の想定質問と逆質問に分けた。最終回は最終面接として扱う
- 回答の骨子を全問共通の結論先行フォーマット（結論の一文 → 肉付けのエピソード → 結論の再提示）に統一した（スキル `job-interview-qa` v1.1.0 に合わせた改訂）
- 「話の軸」による回をまたいだ一貫性の確認と「結論の一覧」を出力に追加した
- 既定モデルを `claude-opus-5-5` から `claude-sonnet-5-5` に変更した（Opus は過剰に書き込むため）

## [0.1.0] - 2026-12-18

### 追加

- 初版（求人票から面接官の想定質問と応募者の逆質問を作成）
