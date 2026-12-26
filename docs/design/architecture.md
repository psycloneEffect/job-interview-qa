# アーキテクチャ

求人票（URL・テキスト・PDF）から面接の想定問答を作る Web サービスです。Cloudflare Workers が画面（`public/`）の配信と API（`/api/*`）を受け持ち、生成には Claude API を使います。

関連: [詳細設計](detailed-design.md) / [API 仕様](../api/api-spec.md)

## 構成要素

```mermaid
flowchart LR
  Browser["ブラウザ"]
  subgraph CF["Cloudflare"]
    Assets["Static Assets<br>public/"]
    Worker["Worker<br>src/index.ts"]
    Users[("KV: USERS<br>会員と招待コード")]
    Rate[("KV: RATE_LIMIT<br>回数カウンター")]
    TS["Turnstile"]
  end
  Claude["Claude API"]
  Web["求人ページと公開情報"]
  Fonts["Google Fonts"]

  Browser -->|"/api/* 以外"| Assets
  Browser -->|"/api/*"| Worker
  Browser -->|"ウィジェット"| TS
  Browser -->|"画面のフォント"| Fonts
  Worker -->|"トークン検証"| TS
  Worker --> Users
  Worker --> Rate
  Worker -->|"ストリーミング"| Claude
  Claude -->|"web_fetch / web_search"| Web
```

- `wrangler.jsonc` の `assets.run_worker_first` が `/api/*` のため、API は Worker が先に処理します。それ以外のパスは静的ファイルです
- 求人ページの取得と会社情報の検索は、Worker ではなく Claude API のツール（`web_fetch` / `web_search`）が行います
- サーバー側にセッションの保存先はありません。ログイン状態は署名付き Cookie で持ちます
- 生成結果と入力内容は KV に保存しません
- Word・Excel の文字の取り出し、Word / PDF ファイルの作成は、ブラウザの中で行います

## 生成リクエストの流れ

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant W as Worker
  participant U as KV USERS
  participant T as Turnstile
  participant R as KV RATE_LIMIT
  participant C as Claude API

  B->>W: POST /api/generate
  W->>W: Origin と提供終了日時の確認
  W->>W: Cookie の署名と期限の確認
  W->>U: 招待のセッションなら有効性を確認
  W->>W: 入力検証
  W->>T: トークン検証
  W->>R: 回数の確認と加算（管理者は省略）
  W-->>B: 200 text/event-stream
  W-->>B: meta
  W->>C: messages.stream
  C-->>W: テキストとツール呼び出し
  W-->>B: status / delta
  W-->>B: done
```

- 途中で失敗した場合の応答は [API 仕様](../api/api-spec.md#post-apigenerate) を参照してください
- 回数は Claude API を呼ぶ前に加算します。生成に失敗しても戻りません
- Claude API の終了理由が `pause_turn` なら、会話を続けて呼び直します（呼び出しは最大 5 回）

## デプロイ経路

同じ `main` を 2 つの Cloudflare アカウントに置いています。

```mermaid
flowchart TD
  Push["main への push"]
  CI["GitHub Actions CI<br>check と 2 環境の dry-run<br>デプロイはしない"]
  P["Workers Builds<br>npx wrangler deploy"]
  B["Workers Builds<br>npx wrangler deploy --env business"]
  PW["psyclone-ai-product の Worker<br>最上位の設定"]
  BW["psyclone-ai-business の Worker<br>env.business"]

  Push --> CI
  Push --> P
  Push --> B
  P --> PW
  B --> BW
```

Workers Builds の接続と Deploy command は Cloudflare ダッシュボード側の設定で、リポジトリには含まれません。上の図は [README の business 環境](../../README.md#business-環境) の記載に基づきます。CI（`.github/workflows/ci.yml`）とは独立して動くため、CI の成否はデプロイの条件として `ci.yml` に書かれていません。

### 2 つの環境の違い（`wrangler.jsonc`）

| 項目                              | 最上位（product）           | `env.business`       |
| --------------------------------- | --------------------------- | -------------------- |
| Worker 名                         | `job-interview-qa`          | `job-interview-qa`   |
| `account_id`                      | 指定なし                    | 指定あり             |
| KV namespace（`USERS` など 2 つ） | product 用の id             | business 用の id     |
| `TURNSTILE_SITE_KEY`              | product 用                  | business 用          |
| `SERVICE_END_AT`                  | `2027-01-31T23:59:59+09:00` | 空（終了の予定なし） |
| `secrets.required` の `INVITE_*`  | 含む                        | 含まない             |
| `workers_dev` / `preview_urls`    | 指定なし                    | `true` / `false`     |
| `MODEL`、`EFFORT`、各種の回数上限 | 同じ値                      | 同じ値               |

## product の終了後

product 環境は 2027 年 1 月 31 日 23:59（JST）で提供を終了し、2 月 1 日から business 環境が実質的な本番になる予定です。期限後の受付停止は `SERVICE_END_AT` により自動で行われます。一方、デプロイ経路と `wrangler.jsonc` の整理は手作業で、実施するまでは上の図の構成のままです。手順は [product 環境の廃止ロードマップ](../roadmap/product-shutdown.md) を参照してください。
