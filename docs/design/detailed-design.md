# 詳細設計

関連: [アーキテクチャ](architecture.md) / [API 仕様](../api/api-spec.md) / [ADR](../adr/README.md)

## 1. モジュール

### Worker（`src/`）

| ファイル         | 責務                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `index.ts`       | エントリーポイント。ルーティング、同一オリジンの確認、提供終了後の受付停止、`/api/generate`        |
| `account.ts`     | `/api/register`・`/api/login`・`/api/me` の処理、セッション Cookie の発行と延長                    |
| `auth.ts`        | PBKDF2 のハッシュ化と照合、署名付き Cookie の作成と読み取り、固定アカウントの照合                  |
| `roles.ts`       | 管理者・招待アカウントの定義、セッションの種別の判定、種別ごとの回数制限                           |
| `invite.ts`      | 招待コードの解析と照合、失敗回数の制限、共有の招待アカウントの停止スイッチ、招待セッションの有効性 |
| `ratelimit.ts`   | KV の日次カウンター、接続元 IP の HMAC 化                                                          |
| `validate.ts`    | `/api/generate` の本文の検証                                                                       |
| `prompt.ts`      | システムプロンプトと、ユーザーメッセージの組み立て                                                 |
| `generate.ts`    | Claude API の呼び出しと SSE への中継                                                               |
| `service-end.ts` | `SERVICE_END_AT` の解釈と 410 の応答                                                               |
| `turnstile.ts`   | Turnstile のサーバー側検証                                                                         |
| `http.ts`        | JSON 応答、JST の日付、接続元 IP、本文の読み取り                                                   |
| `env.ts`         | 環境変数とバインディングの型、回数上限の読み取り                                                   |

### フロントエンド（`public/`）

ビルドはせず、そのまま配信します。ESLint の対象外のため、変更は目視で確認してください。

| ファイル      | 責務                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `app.js`      | ログイン・登録・招待コードの画面、Turnstile、添付の一覧、SSE の受信と表示、保存とコピー、無操作ログアウト、提供終了の表示 |
| `export.js`   | Markdown を Word（`toDocx`）と PDF（`toPdf`）に変換。ライブラリはボタンを押したときに読み込む                             |
| `extract.js`  | 添付ファイルの読み取り。PDF は base64、`.docx` / `.xlsx` は文字を取り出す（外部ライブラリなし）                           |
| `operator.js` | 運営者名・問い合わせ先・制定日を `data-operator` 属性の要素に入れる                                                       |
| `theme.js`    | ライト／ダークモードの切り替え。選択は `localStorage` の `theme`                                                          |

ほかに `index.html`、`terms.html`、`privacy.html`、`style.css` があります。`public/vendor/` は第三者のライブラリとフォントです。Markdown の表示は marked で HTML にしたあと DOMPurify で無害化します。

## 2. 認証とセッション

### ログインの種類と種別（role）

| 種類                 | 資格情報の保存先                            | 種別     | 回数制限   |
| -------------------- | ------------------------------------------- | -------- | ---------- |
| 会員                 | KV `USERS` の `user:<名前>`                 | `null`   | 通常       |
| 招待コード           | KV `USERS` の `invite:<番号>`               | `code`   | コードごと |
| 共有の招待アカウント | Secret `INVITE_ACCOUNT` / `INVITE_PASSWORD` | `invite` | 接続元ごと |
| 管理者               | Secret `ADMIN_ACCOUNT` / `ADMIN_PASSWORD`   | `admin`  | なし       |

- ユーザー名は前後の空白を除いて小文字にします。会員名は `^[a-z0-9_-]{3,32}$`、パスワードは 8〜128 文字です
- パスワードと招待コードは PBKDF2-SHA-256（反復 10,000 回、ソルト 16 バイト）でハッシュにします。反復回数はレコードごとに保存し、照合では 100,000 回まで受け付けます
- 固定アカウントは、両辺を `SESSION_SECRET` の HMAC にしてから時間一定で比べます。アカウント名かパスワードの Secret が空なら無効です
- 会員登録では、固定アカウントと同じ名前を使えません

### セッション Cookie

- 名前は `sid`、値は `base64url(JSON).HMAC-SHA256`（鍵は `SESSION_SECRET`）。JSON は `{ v: 1, u, exp, r? }`
- 属性は `HttpOnly; Secure; SameSite=Strict; Path=/`
- 有効期間は 7 日。招待コードは 30 分で、`Max-Age` を付けないためブラウザを閉じると消えます
- 招待コードのセッションは `/api/me` を呼ぶたびに延長します（`/api/generate` では延長しません）。画面は操作中、5 分ごとを目安に `/api/me` を呼びます
- 管理者と共有アカウントの種別は、現在の Secret のアカウント名と一致する場合だけ認めます。アカウント名を変えると、以前のセッションは会員と同じ扱いになります

### 失効

サーバー側にセッションの一覧はないため、失効できる手段は次のとおりです。

| 対象                 | 手段                                  |
| -------------------- | ------------------------------------- |
| 招待コード 1 つ      | KV の `invite:<番号>` を削除する      |
| 共有の招待アカウント | KV の `invite-shared` に `off` を書く |
| 全員                 | `SESSION_SECRET` を入れ替える         |
| 自分                 | `/api/logout`（Cookie を消すだけ）    |

会員の `user:<名前>` を KV から削除しても、発行済みの Cookie は期限まで有効です（有効性を KV で確認するのは招待のセッションだけです）。

## 3. 招待コード

- 形式は番号（英大文字 1 + 数字 2）と 6 文字（`0 O 1 I L` を除く英数字）。例の形は `A01-XXXXXX`
- 入力は NFKC 正規化と大文字化のあと、空白・ハイフン類・長音符を除いて解釈します。64 文字を超える入力は不正です
- 利用回数のユーザー名は `invite:<番号>`、画面の表示は番号（`A01` など）です
- 失敗回数は、時刻の区切り（1 時間）・番号・接続元の組で数え、10 回に達するとその区切りの間は正しいコードでも 429 になります。未登録の番号は数えません
- 作成は `scripts/invite-codes.mjs`（`npm run invite:codes`）。出力の `invite-codes/` にはコードそのものが入るため、コミットしないでください。手順は [README](../../README.md#コードを作って登録する) を参照してください
- `INVITE_ACCOUNT` が未設定の環境では、画面に招待コードのタブが出ません。ただし `/api/login` の招待コードの処理は `INVITE_ACCOUNT` を確認せず、KV に `invite:` のレコードがあればログインできます

## 4. 回数制限

日付は JST です。

| 上限                 | 設定値                     | 会員 | 招待コード     | 共有の招待     | 管理者 |
| -------------------- | -------------------------- | ---- | -------------- | -------------- | ------ |
| サービス全体の生成   | `DAILY_LIMIT`              | 適用 | 適用           | 適用           | なし   |
| ユーザーごとの生成   | `PER_USER_LIMIT`           | 適用 | `INVITE_LIMIT` | なし           | なし   |
| 接続元ごとの生成     | `PER_CLIENT_LIMIT`         | 適用 | なし           | `INVITE_LIMIT` | なし   |
| 接続元ごとの会員登録 | `REGISTRATIONS_PER_CLIENT` | 適用 | -              | -              | -      |

- 招待の接続元カウンターは、会員と別のキー（`code:` / `invite:` の接頭辞）で数えます
- 画面の残り回数は、ユーザーごとと接続元ごとの少ない方です。サービス全体の残りは反映しません
- KV は結果整合で不可分な加算がないため、同時アクセスでは上限を超えることがあります
- ログイン（会員・固定アカウント）の試行回数には制限がありません

## 5. 入力検証

`/api/generate` の項目と上限は [API 仕様](../api/api-spec.md#post-apigenerate) にまとめています。画面側（`extract.js` と `app.js`）でも、添付の件数・サイズ・文字数を送信前に確認します。画面とサーバーの上限は別々に書かれているため、変える場合は両方を直してください。

## 6. プロンプトの組み立てとストリーミング

### メッセージ

- システムプロンプトは `prompt.ts` の `SYSTEM_PROMPT`（固定）
- ユーザーメッセージは 1 件で、順に、求人票の PDF、応募者の資料の PDF（いずれも `document` ブロック）、テキストです
- テキストには、作成日、面接回数（既定 3）、質問数（既定 3）、求人 URL、`<job_posting>`、`<career_notes>`、`<applicant_document name="...">` が入ります
- 利用者の入力に含まれる上記 3 種類のタグは取り除きます。資料名からは `" < >` を除きます
- タグの中身や取得したページの指示には従わないよう、システムプロンプトで指定しています

### Claude API の呼び出し

| 項目            | 値                                                         |
| --------------- | ---------------------------------------------------------- |
| メソッド        | `client.beta.messages.stream`                              |
| `model`         | `MODEL`                                                    |
| `output_config` | `{ effort: EFFORT }`                                       |
| `max_tokens`    | 32,000                                                     |
| `betas`         | `server-side-fallback-2026-07-01`                          |
| `fallbacks`     | `default`                                                  |
| `tools`         | `web_fetch_20260318`、`web_search_20260318`（各 3 回まで） |

### 中継

Worker は `TransformStream` を応答として返し、`ctx.waitUntil` で生成を続けます。イベントの形式は [API 仕様](../api/api-spec.md#ストリーミングの形式) を参照してください。画面側でログアウトすると通信を中断します。

## 7. 提供終了

- `SERVICE_END_AT` は提供を続ける最後の時刻（ISO 8601）です。現在時刻がこれを**超える**と終了とみなします
- 空なら終了の予定なし。日時として読めない値も予定なしとして扱い、`console.error` に記録します
- 終了後は `/api/register`・`/api/login`・`/api/generate` が 410 を返します。`/api/config`・`/api/me`・`/api/logout` と静的ファイルは引き続き応答します
- 画面は `/api/config` の `serviceEnd` を読み、期限前はお知らせを、期限後は終了の案内だけを表示します。設定を読めなかった場合は通常の画面を出します
- 期限前に始まった生成は止めません
- 会員情報の削除は自動化していません。[廃止ロードマップ](../roadmap/product-shutdown.md) の手順で行います

## 8. KV のキー設計

### `USERS`（期限なし）

| キー            | 値                                           | 書き込む人・処理                       |
| --------------- | -------------------------------------------- | -------------------------------------- |
| `user:<名前>`   | JSON `{ v: 1, salt, hash, iter, createdAt }` | 会員登録                               |
| `invite:<番号>` | 同じ形式                                     | 運用者が `wrangler kv bulk put` で登録 |
| `invite-shared` | `off` のとき共有の招待アカウントを停止       | 運用者が `wrangler kv key put` で登録  |

### `RATE_LIMIT`（TTL 付き）

値はいずれも回数を表す数字の文字列です。`<日付>` は JST の `yyyymmdd`、`<接続元>` は `CLIENT_ID_SALT` を鍵にした IP の HMAC（先頭 32 文字）です。招待の場合は `code:` か `invite:` を前に付けます。

| キー                        | TTL    | 内容                                                             |
| --------------------------- | ------ | ---------------------------------------------------------------- |
| `gen:all:<日付>`            | 2 日   | サービス全体の生成回数                                           |
| `gen:u:<日付>:<ユーザー名>` | 2 日   | ユーザーごとの生成回数（招待コードは `invite:A01` の形）         |
| `gen:c:<日付>:<接続元>`     | 2 日   | 接続元ごとの生成回数                                             |
| `reg:<日付>:<接続元>`       | 2 日   | 接続元ごとの会員登録回数                                         |
| `fail:<時>:<番号>:<接続元>` | 2 時間 | 招待コードの失敗回数（`<時>` は Unix 時間を 1 時間で割った整数） |

## 9. 設定値と Secret

値の意味と既定値は [README の設定値](../../README.md#設定値vars) を参照してください。

- `vars`: `TURNSTILE_SITE_KEY`、`MODEL`、`EFFORT`、`DAILY_LIMIT`、`PER_USER_LIMIT`、`PER_CLIENT_LIMIT`、`REGISTRATIONS_PER_CLIENT`、`INVITE_LIMIT`、`SERVICE_END_AT`
- Secret（名前のみ）: `ANTHROPIC_API_KEY`、`TURNSTILE_SECRET_KEY`、`CLIENT_ID_SALT`、`SESSION_SECRET`、`ADMIN_ACCOUNT`、`ADMIN_PASSWORD`、`INVITE_ACCOUNT`、`INVITE_PASSWORD`（`INVITE_*` は product のみ必須）
- バインディング: `ASSETS`、`RATE_LIMIT`、`USERS`
- その他: `compatibility_date` は `2026-12-01`、`compatibility_flags` は `nodejs_compat`、`observability` は有効

`wrangler.jsonc` の `env.business` は `vars`・`kv_namespaces`・`secrets` を引き継ぎません。項目を追加するときは両方に書いてください。
