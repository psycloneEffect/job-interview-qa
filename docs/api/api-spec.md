# API 仕様

`src/index.ts` が受け付ける `/api/*` の仕様です。例の値はすべて架空です。

## 共通

- 本文と応答は JSON（`application/json; charset=utf-8`）。`/api/generate` の成功時だけ SSE です。要求の `content-type` は確認していません
- 認証は Cookie `sid`（[詳細設計](../design/detailed-design.md#2-認証とセッション)）
- エラーの本文は `{ "error": "<日本語の説明>" }`
- 定義のないパス、またはメソッドが違う要求は 404 `{ "error": "Not Found" }`
- `POST` は、`Origin` ヘッダーがあり要求先と異なる場合に 403 `{ "error": "Forbidden" }`。ヘッダーがなければ通します
- 提供終了後、`/api/register`・`/api/login`・`/api/generate` は 410 `{ "error": "本サービスは 2027年1月31日 23:59 をもって提供を終了しました。" }`

| メソッド | パス            | 認証                 | 提供終了後 |
| -------- | --------------- | -------------------- | ---------- |
| GET      | `/api/config`   | 不要                 | 使える     |
| GET      | `/api/me`       | 任意                 | 使える     |
| POST     | `/api/register` | 不要（Turnstile）    | 410        |
| POST     | `/api/login`    | 不要                 | 410        |
| POST     | `/api/logout`   | 不要                 | 使える     |
| POST     | `/api/generate` | 必要（と Turnstile） | 410        |

## GET /api/config

画面の表示に使う公開の設定です。

```http
GET /api/config
```

```json
{
  "turnstileSiteKey": "1x00000000000000000000AA",
  "perUserLimit": 3,
  "serviceEnd": { "label": "2027年1月31日 23:59", "closed": false },
  "inviteEnabled": true
}
```

| 項目               | 内容                                                   |
| ------------------ | ------------------------------------------------------ |
| `turnstileSiteKey` | Turnstile のサイトキー                                 |
| `perUserLimit`     | 会員ごとの 1 日の上限                                  |
| `serviceEnd`       | 終了の予定がなければ `null`。`closed` は期限を過ぎたか |
| `inviteEnabled`    | `INVITE_ACCOUNT` が設定されていれば `true`             |

## GET /api/me

ログイン状態と、本日の残り回数を返します。

未ログイン（Cookie がない、不正、期限切れ、招待が取り消された）:

```json
{ "username": null }
```

会員（`role` は `null`）:

```json
{ "username": "example-user", "role": null, "remaining": 2 }
```

管理者（`remaining` は `null`＝無制限）:

```json
{ "username": "example-admin", "role": "admin", "remaining": null }
```

共有の招待アカウントは `role` が `invite` です。招待コードは次の形で、応答のたびに `Set-Cookie` で期限を延ばします。

```json
{
  "username": "invite:A01",
  "role": "code",
  "remaining": 5,
  "label": "A01",
  "idleMs": 1800000
}
```

ステータスはいずれも 200 です。

## POST /api/register

会員を登録し、そのままログインします。

| フィールド       | 型      | 必須 | 制限                                                        |
| ---------------- | ------- | ---- | ----------------------------------------------------------- |
| `username`       | string  | はい | 前後の空白を除き小文字にした後、`a-z 0-9 _ -` の 3〜32 文字 |
| `password`       | string  | はい | 8〜128 文字                                                 |
| `consent`        | boolean | はい | `true`（利用規約とプライバシーポリシーへの同意）            |
| `turnstileToken` | string  | はい | Turnstile のトークン                                        |

```http
POST /api/register
Content-Type: application/json

{
  "username": "example-user",
  "password": "example-password-123",
  "consent": true,
  "turnstileToken": "example-turnstile-token"
}
```

成功は 201 と `Set-Cookie: sid=...; Max-Age=604800`。

```json
{ "username": "example-user" }
```

| ステータス | 条件（判定順）                   | `error`                                                             |
| ---------- | -------------------------------- | ------------------------------------------------------------------- |
| 400        | 本文が JSON のオブジェクトでない | リクエストの形式が正しくありません。                                |
| 400        | `consent` が `true` でない       | 利用規約とプライバシーポリシーに同意してください。                  |
| 403        | Turnstile の検証に失敗           | ボット判定に失敗しました。ページを再読み込みしてください。          |
| 409        | 固定アカウントと同じ名前         | このユーザー名は使われています。                                    |
| 400        | ユーザー名が条件に合わない       | ユーザー名は半角英小文字・数字・\_・- の 3〜32 文字にしてください。 |
| 400        | パスワードが条件に合わない       | パスワードは 8〜128 文字にしてください。                            |
| 409        | 登録済みの名前                   | このユーザー名は使われています。                                    |
| 429        | 接続元ごとの本日の登録上限       | 本日の会員登録の上限に達しました。明日もう一度お試しください。      |

## POST /api/login

本文に `inviteCode` があれば招待コードのログイン、なければユーザー名とパスワードのログインです。

### ユーザー名とパスワード（会員・管理者・共有の招待アカウント）

| フィールド | 型     | 必須 |
| ---------- | ------ | ---- |
| `username` | string | はい |
| `password` | string | はい |

```json
{ "username": "example-user", "password": "example-password-123" }
```

成功は 200 `{ "username": "example-user" }` と `Set-Cookie`（7 日）。

| ステータス | 条件                                 | `error`                                                                                              |
| ---------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 400        | 本文が JSON のオブジェクトでない     | リクエストの形式が正しくありません。                                                                 |
| 401        | 一致しない                           | ユーザー名またはパスワードが違います。                                                               |
| 403        | 共有の招待アカウントが停止されている | 共有の招待アカウントは使えなくなりました。「招待コード」から、配られたコードでログインしてください。 |

このログインは Turnstile を使わず、試行回数の制限もありません。

### 招待コード

| フィールド       | 型     | 必須 | 制限                                                        |
| ---------------- | ------ | ---- | ----------------------------------------------------------- |
| `inviteCode`     | string | はい | 64 文字まで。番号 3 文字 + 6 文字。全角やハイフンは吸収する |
| `turnstileToken` | string | はい | Turnstile のトークン                                        |

```json
{ "inviteCode": "A01-XXXXXX", "turnstileToken": "example-turnstile-token" }
```

成功は 200 `{ "username": "invite:A01" }` と `Set-Cookie`（`Max-Age` なし、サーバー側の期限は 30 分）。

| ステータス | 条件                                    | `error`                                                                                        |
| ---------- | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 403        | Turnstile の検証に失敗                  | ボット判定に失敗しました。ページを再読み込みしてください。                                     |
| 401        | 形式が違う、または一致しない            | 招待コードが違います。配られたコードをもう一度確かめてください。                               |
| 429        | 同じ接続元・番号の失敗が 1 時間に 10 回 | 入力の間違いが続いたため、このコードは一時的に使えません。1 時間ほどたってからお試しください。 |

## POST /api/logout

Cookie を消します。本文は不要で、ログインしていなくても成功します。

```http
POST /api/logout
```

204（本文なし）と `Set-Cookie: sid=; ... Max-Age=0`。

## POST /api/generate

想定問答を生成し、SSE で返します。

### 要求

| フィールド        | 型     | 必須     | 制限                                                 |
| ----------------- | ------ | -------- | ---------------------------------------------------- |
| `jobUrl`          | string | いずれか | `http` か `https` の URL                             |
| `jobText`         | string | いずれか | 30,000 文字まで                                      |
| `pdfBase64`       | string | いずれか | 求人票の PDF。5MB まで（base64 の長さ × 3/4 で判定） |
| `careerNotes`     | string | いいえ   | 8,000 文字まで                                       |
| `documents`       | array  | いいえ   | 4 件まで、合計 10MB まで（下記）                     |
| `interviewRounds` | number | いいえ   | 1〜5 の整数。既定 3                                  |
| `answerCount`     | number | いいえ   | 3〜5 の整数。既定 3                                  |
| `turnstileToken`  | string | はい     | Turnstile のトークン                                 |

- `jobUrl`・`jobText`・`pdfBase64` の少なくとも 1 つが必要です
- 文字列は前後の空白を除きます。空や文字列以外は、指定なしとして扱います
- 数値の項目は、数値に変換できる文字列も受け付けます
- `documents` の要素は `{ "name": "...", "text": "..." }` か `{ "name": "...", "pdfBase64": "..." }` で、`text` と `pdfBase64` はどちらか一方だけです。`name` は 200 文字を超える分を切り捨てます。`text` は 30,000 文字まで。合計サイズは、文字を 1 文字 3 バイト、PDF を base64 の長さ × 3/4 として数えます

```http
POST /api/generate
Content-Type: application/json
Cookie: sid=example-session-value

{
  "jobUrl": "https://example.com/jobs/123",
  "careerNotes": "架空の経歴メモ",
  "documents": [{ "name": "resume.docx", "text": "架空の職務経歴" }],
  "interviewRounds": 2,
  "answerCount": 3,
  "turnstileToken": "example-turnstile-token"
}
```

### ストリーミングの形式

200、`content-type: text/event-stream; charset=utf-8`、`cache-control: no-store`。各イベントは `event:` 行、JSON 1 行の `data:` 行、空行の順です。

| イベント | `data`                                        | 内容                                        |
| -------- | --------------------------------------------- | ------------------------------------------- |
| `meta`   | `{ "date": "yyyymmdd", "remaining": number }` | 最初に 1 回。管理者は `remaining` が `null` |
| `status` | `{ "tool": "web_fetch" }` など                | サーバーツールの開始                        |
| `delta`  | `{ "text": "..." }`                           | Markdown の断片。順に連結する               |
| `error`  | `{ "message": "..." }`                        | 生成中の失敗                                |
| `done`   | `{}`                                          | 終了                                        |

```text
event: meta
data: {"date":"20261226","remaining":2}

event: status
data: {"tool":"web_fetch"}

event: delta
data: {"text":"# 架空株式会社｜面接想定問答\n"}

event: done
data: {}
```

`error` の種類は次のとおりです。ステータスは 200 のままです。

| 条件                    | `message`                                                      | 後に `done` が来るか |
| ----------------------- | -------------------------------------------------------------- | -------------------- |
| 終了理由が `refusal`    | この求人内容では生成できませんでした。入力を見直してください。 | 来る                 |
| 終了理由が `max_tokens` | 出力が上限に達したため、途中で終了しました。                   | 来る                 |
| 再開の上限に達した      | 処理が長くなりすぎたため、途中で止まりました。                 | 来る                 |
| Claude API のレート制限 | 混み合っています。しばらくしてから再度お試しください。         | 来ない               |
| その他の例外            | 生成中にエラーが発生しました。                                 | 来ない               |

`done` も `error` も届かないまま接続が終わった場合は、途中で切れています。画面は「途中で止まりました」と表示します。

### 開始前のエラー

次の順に判定します。

| ステータス | 条件                   | `error`                                                    |
| ---------- | ---------------------- | ---------------------------------------------------------- |
| 403        | `Origin` が違う        | Forbidden                                                  |
| 410        | 提供終了後             | 本サービスは … をもって提供を終了しました。                |
| 401        | 未ログイン、招待が無効 | ログインしてください。                                     |
| 400        | 入力が不正             | 下の一覧                                                   |
| 403        | Turnstile の検証に失敗 | ボット判定に失敗しました。ページを再読み込みしてください。 |
| 429        | 回数の上限             | 下の一覧                                                   |

400 の `error`:

- リクエストの形式が正しくありません。
- 求人 URL、求人票のテキスト、PDF のいずれかを入力してください。
- 面接回数は 1〜5 の整数で指定してください。
- 質問数は 3〜5 の整数で指定してください。
- 添付資料の形式が正しくありません。
- 添付資料は 4 件までにしてください。
- `<name>` の文字数は 30000 文字以内にしてください。
- 添付資料は合計 10MB 以内にしてください。
- 求人 URL の形式が正しくありません。
- 求人 URL は http(s) で指定してください。
- 求人票のテキストは 30000 文字以内にしてください。
- 経歴メモは 8000 文字以内にしてください。
- 求人票の PDF は 5MB 以内にしてください。

429 の `error`（判定順。`N` は適用される上限）:

- 本日の全体の利用上限に達しました。明日またお試しください。
- 1 日の利用上限（N 回）に達しました。明日またお試しください。
- この接続元からの本日の利用上限に達しました。明日またお試しください。
