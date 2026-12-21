# Changelog

この Web サービスの変更履歴です。形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に、バージョンは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

## [Unreleased]

### 変更（出力形式）

- 生成結果の保存を「Markdown をダウンロード」から「Word で保存」と「PDF で保存」の 2 つに変えた。Word はブラウザ内で .docx を作成し（見出しは Word 組み込みの見出し 1〜3、見出しは次の段落と分離しない）、PDF はブラウザの印刷機能で生成結果だけを出力する
- 「コピー」は Markdown ではなく、見出し・太字・表の書式付きでコピーするようにした（Word やメールにそのまま貼り付けられる）
- `docx`（MIT）を `public/vendor/docx.mjs` に同梱し、`npm run vendor` の対象に加えた。ボタンを押したときだけ読み込む

### 追加

- ライト／ダークモードの切り替えスイッチをヘッダーに追加した。選択は `localStorage` に保存し、未選択のときは OS の設定に従う。読み込み時のちらつきを防ぐため `public/theme.js` を `<head>` で同期読み込みする
- 画面の配色を CSS 変数で整理し、背景・フォームのカード・入力欄・ボタン・表に適用した。Turnstile のウィジェットもテーマに合わせて描き直す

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
