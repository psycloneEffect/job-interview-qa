# Changelog

この Web サービスの変更履歴です。形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に、バージョンは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

## [0.3.0] - 2026-12-21

### 追加

- 管理者ログイン。Secret の `ADMIN_ACCOUNT` / `ADMIN_PASSWORD` をログイン画面に入力するとログインできる（KV には保存しない。HMAC で固定長にしてから時間一定で照合）
- `wrangler.jsonc` に `secrets.required` を追加し、必要な Secret の名前（値ではない）を列挙した。未登録のまま `wrangler deploy` すると止まる
- `.dev.vars.example` に `ADMIN_ACCOUNT` / `ADMIN_PASSWORD` を追加した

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
