# プロジェクト規約

求人票から面接の想定問答を作る Web サービス（Cloudflare Workers + Claude API）。構成・設定値・運用手順は `README.md` を参照する。
このファイルはカスタムサブエージェントにも読み込まれるため、全員が守ることだけを書く。

## 環境

- Node.js 24 以上、npm 11 以上（`npm ci`）
- ESM（`"type": "module"`）
- `src/` は TypeScript で、Cloudflare Workers（`nodejs_compat`）上で動く。`public/` はビルドなしの素の HTML / JS で、ブラウザで動く

## コマンド

| 用途                    | コマンド            |
| ----------------------- | ------------------- |
| Lint                    | `npm run lint`      |
| 整形                    | `npm run format`    |
| 型チェック              | `npm run typecheck` |
| 上の 3 つをまとめて確認 | `npm run check`     |
| ビルド確認              | `npm run build`     |

- コードを変更したら `npm run check` を通してから報告する。コミット前（Husky）と CI でも同じチェックが走る
- **テストは未導入**（`test` スクリプトもテストフレームワークもない）。テストが必要なときは、導入するものを提案して止まり、勝手に追加しない
- ESLint の対象は `.ts` と `.mjs`。`public/*.js` には Prettier しかかからないため、目視で確認する

## 構成

```
src/              Worker（API）
public/           フロントエンド
public/vendor/    外部ライブラリ（npm run vendor でコピー）とフォント（別途配置。README を参照）
scripts/          手元で実行するスクリプト
docs/             文書
```

## コーディング

- 外部からの入力は `unknown` で受け取り、検証してから使う
- 型だけの import は `import type`、型の定義は `type` を使う
- `eslint-disable` や `@ts-ignore` で警告を黙らせない
- 整形は Prettier に任せる
- 画面の文言・コメント・文書は日本語で書く。利用者に見える変更は `CHANGELOG.md` の `[Unreleased]` に既存の書式で追記する

## 禁止

- `npm run deploy` や `wrangler deploy`、KV・Secret の変更を、指示なしに実行しない。`main` への push も本番に自動デプロイされる
- `.dev.vars`、`invite-codes/`、API キー、招待コードを読まない・コミットしない・出力に書かない
- `public/vendor/` とロックファイルを手で編集しない
- `wrangler.jsonc` の最上位に `kv_namespaces`・`vars`・`secrets` の項目を足したら、`env.business` への追加の要否も確認する（自動では引き継がれない）

## 頼まれていない変更をしない

依頼の範囲外のリファクタリング、整形、依存の追加はしない。必要だと思ったら、報告で提案する。
