# job-interview-qa

求人票（URL・テキスト・PDF）から、面接官の想定質問と応募者の逆質問を Markdown で作成する Web サービスの試作です。
Claude スキル `job-interview-qa`（psycloneEffect/claude-skills の `skills/job-interview-qa/SKILL.md`）を移植しています。

## 構成

- Cloudflare Workers（Static Assets で `public/` を配信、`/api/*` は Worker が処理）
- Worker から Claude API（`@anthropic-ai/sdk`）をストリーミングで呼び出し、Server-Sent Events でブラウザへ中継
- 求人 URL の取得は Claude API の `web_fetch` ツール、会社の公開情報の確認は `web_search` ツール
- 会員登録制（ユーザー名とパスワード）。会員は会員専用の KV（`USERS`）に保存し、パスワードは PBKDF2-SHA-256 でハッシュ化、セッションは署名付き Cookie（native-biz-english-trainer と同じ方式）
- ボット対策は Turnstile（会員登録と生成）、利用回数の制限は Workers KV（全体・会員ごと・接続元ごとの日次上限、接続元ごとの会員登録上限）
- API キーは Worker の secret に置き、ブラウザには渡さない

| パス                                      | 内容                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `src/index.ts`                            | ルーティングと `/api/generate`                                             |
| `src/account.ts`                          | 会員登録・ログイン・ログイン状態（`/api/register` `/api/login` `/api/me`） |
| `src/auth.ts`                             | 会員の登録・パスワード検証、署名付き Cookie のセッション                   |
| `src/invite.ts`                           | 招待コードの検証、総当たり対策、共有の招待アカウントの終了スイッチ         |
| `src/generate.ts`                         | Claude API のストリーミング呼び出しと SSE 中継                             |
| `src/validate.ts`                         | `/api/generate` の入力検証                                                 |
| `src/prompt.ts`                           | スキルを移植したシステムプロンプトとユーザーメッセージ組み立て             |
| `src/env.ts` `src/http.ts`                | 環境変数の型、HTTP の共通処理                                              |
| `src/ratelimit.ts`                        | KV による回数制限、接続元 IP の HMAC 匿名化                                |
| `src/usage.ts`                            | 生成ごとの Claude API の使用量を KV に記録                                 |
| `src/service-end.ts`                      | 提供終了日時の判定と、終了後の受付停止                                     |
| `src/turnstile.ts`                        | Turnstile のサーバー側検証                                                 |
| `public/`                                 | フロントエンド（素の HTML / JS、Markdown 表示は marked + DOMPurify）       |
| `scripts/invite-codes.mjs`                | 招待コードを作る（手元で実行する）                                         |
| `public/export.js`                        | 生成結果の Word（.docx）変換（docx ライブラリをボタン押下時に読み込む）    |
| `public/theme.js`                         | ライト／ダークモードの切り替え（`<head>` で同期読み込み）                  |
| `public/terms.html` `public/privacy.html` | 利用規約・プライバシーポリシー                                             |
| `public/operator.js`                      | 運営者名・問い合わせ先（運営者が変わるときはここだけを書き換える）         |

## セットアップ

```sh
npm install
cp .dev.vars.example .dev.vars   # ANTHROPIC_API_KEY などを記入
npm run dev
```

コミット前に Husky が `npm run check`（Prettier・ESLint・型チェック）を実行します。CI も同じチェックと `npm run build`（`wrangler deploy --dry-run`）を実行します。

ローカルでは `.dev.vars` で Turnstile のテスト用キー（常に成功）に上書きします。

## デプロイ

本番は Cloudflare Workers Builds（Git 連携）で自動デプロイします。

- `main` に push（PR のマージを含む）すると、Workers Builds が `npx wrangler deploy` を実行して本番に反映します
- ビルドの結果とログは、Cloudflare ダッシュボードの **Workers & Pages** → `job-interview-qa` → **Deployments**（ビルド履歴は **Settings** → **Builds**）で確認します。GitHub のコミットにもチェックとして表示されます
- ビルド環境の npm は `package.json` の `packageManager` で固定しています（Workers Builds は `engines.npm` ではバージョンを選びません）
- 緊急時は手元から `npm run deploy`（`wrangler deploy`）でもデプロイできますが、次に `main` へ push したときのビルドで上書きされます

### business 環境

同じ `main` を、別の Cloudflare アカウント `psyclone-ai-business` の Worker `job-interview-qa` でも公開しています（<https://job-interview-qa.ai-job-seekers.workers.dev/>）。設定は `wrangler.jsonc` の `env.business` です。

|                                | 本番（`psyclone-ai-product`） | business                                                  |
| ------------------------------ | ----------------------------- | --------------------------------------------------------- |
| Deploy command                 | `npx wrangler deploy`         | `npx wrangler deploy --env business`                      |
| 使う設定                       | `wrangler.jsonc` の最上位     | `env.business`                                            |
| URL                            | 公開中                        | 公開中（`workers_dev` が true）                           |
| 提供終了の日時                 | 最上位の設定に従う            | なし（`SERVICE_END_AT` が空）                             |
| 招待（コード・共有アカウント） | あり                          | なし（`INVITE_*` を登録しない。招待コードのタブも出ない） |

- `kv_namespaces`・`vars`・`secrets` は最上位から引き継がれません。最上位に項目を足したら `env.business` にも書きます
- 会員情報と利用回数は、アカウントごとに別の KV に保存します
- 環境を指定しない `wrangler deploy` は「Multiple environments are defined」という警告を出しますが、最上位の設定で今までどおりデプロイします
- URL を閉じるときは `env.business` の `workers_dev` を false にする PR を出します。急ぐときはダッシュボードで先に無効にできますが、`wrangler.jsonc` を直さないと次のデプロイで有効に戻ります

### Secret

Secret はリポジトリにも `wrangler.jsonc` にも書かず、ダッシュボードの **Settings** → **Variables and Secrets** か `wrangler secret put` で登録します。Secret は `wrangler deploy` で消えません。

```sh
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put CLIENT_ID_SALT
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_ACCOUNT
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put INVITE_ACCOUNT
npx wrangler secret put INVITE_PASSWORD
```

`wrangler.jsonc` の `secrets.required` に Secret の名前（値ではない）を列挙しています。未登録の Secret があると `wrangler deploy` が止まります。ローカルでは `.dev.vars` に同じ名前をすべて書いてください。

平文の設定値（`vars`）は `wrangler.jsonc` で管理します。ダッシュボードで追加・変更した平文の変数は次のデプロイで `wrangler.jsonc` の内容に戻ります。また、ダッシュボードで変数を保存すると、その時点の最新バージョンのコードで新しいバージョンが作られるため、ビルド直後などに操作すると意図しないコードに戻ることがあります。変数の変更は PR で行ってください。

`wrangler.jsonc` の `TURNSTILE_SITE_KEY` は本番のサイトキー（公開値）です。シークレットキーは Secret にだけ登録します。

### KV namespace

KV namespace は 2 つで、どちらも初回デプロイ時に wrangler が自動作成済みです。`wrangler.jsonc` に本番の id を固定しているため、新たに作成する必要はありません。

- `RATE_LIMIT`（`job-interview-qa-rate-limit`）: 利用回数のカウンター（日次、TTL 付き）
- `USERS`（`job-interview-qa-users`）: 会員情報（`user:<ユーザー名>` にパスワードハッシュと登録日時）

## 管理者ログイン

Secret の `ADMIN_ACCOUNT` と `ADMIN_PASSWORD` を、ログイン画面のユーザー名とパスワードに入力するとログインできます。管理者は KV に保存せず、照合は HMAC で固定長にしたうえで時間一定で比較します。ユーザー名は大文字・小文字を区別しません。管理者と同じ名前の会員は登録できません。どちらかの Secret が空のときは管理者ログインは無効です。管理者はテスト用として生成回数が無制限で、全体・会員・接続元のどのカウンタにも数えません。管理者セッションは署名付き Cookie に管理者フラグを持ち、`ADMIN_ACCOUNT` を変えると以前の管理者セッションは会員扱いになります。

## 招待コード

1 人に 1 つ配るコード（`A01-` ＋ 6 文字）でログインします。同じ回線や共用 PC を使っても、回数はコードごとに数えます。

- コードごとに 1 日 `INVITE_LIMIT`（既定 5）回。接続元の上限はかけず、サービス全体の上限（`DAILY_LIMIT`）には数える
- `INVITE_ACCOUNT` を登録していない環境では、「招待コード」タブを表示しない
- 画面には「施設利用者 A01（本日の残り N 回）」と表示する。誰がどの番号かは、このサービスには記録しない
- 30 分操作がないか、ブラウザを閉じるとログアウトする。ログアウトすると、入力・添付・生成結果を画面から消す
- 総当たり対策として、Turnstile に加え、同じ接続元から同じ番号を 1 時間に 10 回間違えると、その接続元ではその番号を一時的に止める（ほかの番号には影響しない）
- KV（`USERS`）の `invite:<番号>` に、会員と同じ形式のハッシュだけを保存する。コードそのものは保存しない

### コードを作って登録する

KV に直接書き込むため、デプロイも Worker の変数の変更も起きません。**コードをリポジトリ・PR・Issue に書かないでください**（出力先の `invite-codes/` は `.gitignore` 済み）。

```sh
npx wrangler login       # KV があるアカウントにログインしていなければ
npm run invite:codes     # A01〜A20 を作り、invite-codes/ に一覧（CSV）と登録用ファイル（JSON）を書き出す
npx wrangler kv bulk put invite-codes/kv-A01-A20-<日時>.json --binding USERS --remote   # 上のコマンドが表示するものをそのまま実行する
```

登録が全体に行き渡るまで 1 分ほどかかることがあります。

- 1 つだけ作り直す（紛失したときなど）: `npm run invite:codes -- --start 5 --count 1` のあと、表示されたコマンドで登録する。古い A05 は使えなくなる
- 1 つだけ止める: `npx wrangler kv key delete "invite:A05" --binding USERS --remote`。ログイン中でも止まる
- 配り終えたら `invite-codes/` は削除してよい

### 共有の招待アカウントからの切り替え

次の順に進めれば、切り替えの途中で使えなくなる人は出ません。

1. この版をデプロイする（共有アカウントはこれまでどおり使える）
2. コードを作って登録し、配る
3. 全員に行き渡ったら、共有アカウントを止める: `npx wrangler kv key put invite-shared off --binding USERS --remote`

止めると、共有アカウントでログイン中の人もログアウトになり、招待コードでのログインを案内します。元に戻すには `npx wrangler kv key delete invite-shared --binding USERS --remote` を実行します。Secret の `INVITE_ACCOUNT` / `INVITE_PASSWORD` は `secrets.required` にあるため、消さずに残します。

## 共有の招待アカウント（招待コードへ切り替えるまで）

Secret の `INVITE_ACCOUNT` と `INVITE_PASSWORD` でログインできる共有アカウントです。照合方法は管理者と同じです。施設の利用者が 1 つのアカウントを共有するため、回数制限は次のとおりです。

- 接続元（IP アドレス）ごとに 1 日 `INVITE_LIMIT`（既定 5）回。会員ごとの上限（`PER_USER_LIMIT`）と会員の接続元ごとの上限（`PER_CLIENT_LIMIT`）の代わりに使う
- 接続元のカウンタは会員とは別に数える（同じ回線の会員が使っても、施設利用者の回数は減らない）
- サービス全体の上限（`DAILY_LIMIT`）には数える
- 招待アカウントと同じ名前の会員は登録できない
- 画面にはアカウント名を出さず「施設利用者」と表示する（残り回数はその接続元の値）

## 設定値（`vars`）

| 変数                       | 既定値                      | 内容                                                                    |
| -------------------------- | --------------------------- | ----------------------------------------------------------------------- |
| `MODEL`                    | `claude-sonnet-5-5`         | 使用モデル（Opus は過剰に書き込むため Sonnet を指定）                   |
| `EFFORT`                   | `medium`                    | `output_config.effort`                                                  |
| `DAILY_LIMIT`              | `50`                        | サービス全体の 1 日の生成回数上限（JST）                                |
| `PER_USER_LIMIT`           | `3`                         | 会員ごとの 1 日の生成回数上限                                           |
| `PER_CLIENT_LIMIT`         | `10`                        | 接続元ごとの 1 日の生成回数上限（同じ回線の会員で共有）                 |
| `INVITE_LIMIT`             | `5`                         | 招待コードごと（共有の招待アカウントは接続元ごと）の 1 日の生成回数上限 |
| `REGISTRATIONS_PER_CLIENT` | `3`                         | 接続元ごとの 1 日の会員登録上限                                         |
| `SERVICE_END_AT`           | `2027-01-31T23:59:59+09:00` | 提供を続ける最後の時刻（空なら終了の予定なし）                          |

## 使用量の確認

生成 1 回ごとに、Claude API の使用量を KV（`RATE_LIMIT`）へ記録します。保存期間は 180 日です。入力内容、生成結果、ユーザー名、接続元は記録しません。管理者の生成も含みます。

```sh
# 2027 年 1 月分（日付は JST）。日ごとに見るときは usage:20270115 のように指定する
npx wrangler kv key list --binding RATE_LIMIT --remote --prefix "usage:202701"
```

各キーの `metadata` の内容は次のとおりです。

- `models`: モデルごとのトークン数（`input`・`output`・`cacheRead`・`cacheWrite`）。フォールバックで動いた別モデルの分も分けて入る
- `webSearches`: Web 検索の回数（トークンとは別に課金される）
- `calls`: API の呼び出し回数
- `complete`: `false` は、中断やエラーで途中までしか分からなかった記録。実際の使用量はこれより多いことがある

費用は、トークン数と検索回数に [Claude の料金](https://platform.claude.com/docs/en/about-claude/pricing)を掛けて見積もります。請求額の正確な値は Anthropic Console で確認してください。

## 提供終了

2027 年 1 月 31 日 23:59（JST）で提供を終了します。日時は `wrangler.jsonc` の最上位の `SERVICE_END_AT` の 1 か所で管理し（business 環境は空のまま）、画面の表示もこの値から作ります。

- 期限まで: 画面の上部に「提供終了のお知らせ」を表示する
- 期限を過ぎた後: `/api/register`・`/api/login`・`/api/generate` が 410 を返し、トップページは終了の案内だけになる。期限前に始まった生成は最後まで続ける。デプロイなどの操作は要らない
- 延期や取りやめは、`SERVICE_END_AT` を書き換える（取りやめは空文字）PR で行う。日時として読めない値は「終了の予定なし」として扱い、ログにエラーを出す
- 会員情報は、提供終了後 30 日以内に削除すると利用者に告知している。KV（`USERS`）の会員情報と Secret は自動では消えないため、削除は手作業で行う

## 既知の制約

- ログインが必要な求人ページは `web_fetch` で読めません。本文の貼り付けか PDF を使ってください。
- 履歴書・職務経歴書・ポートフォリオなどの資料は、Word（.docx）・Excel（.xlsx）・PDF を最大 4 件、合計 10MB まで添付できます。Word と Excel はブラウザで文字だけを取り出すため、図や画像、レイアウトは伝わりません。古い .doc / .xls は .docx / .xlsx か PDF に保存し直してください。画像の多いポートフォリオは PDF にしてください。
- KV は結果整合のため、同時アクセス時は上限を数件超える可能性があります。厳密な制御が必要になったら Durable Objects へ移します。
- 生成に失敗した場合も 1 回として数えます。
- 会員と管理者のログイン試行回数の制限（招待コードにはある）、パスワードの変更・再発行、退会の手段はまだありません。
- PBKDF2 の反復回数は Workers Free プランの CPU 時間（10ms）に合わせて 1 万回です。
- 入力内容（求人票・経歴メモ・添付資料）は Claude API に送信するだけで、このサービスには保存しません。
- 画面のフォント（Noto Sans JP）は Google Fonts から読み込むため、閲覧時に利用者のブラウザから fonts.googleapis.com / fonts.gstatic.com へ接続します（入力内容は送りません）。
- 生成結果は「Word で保存」（.docx をブラウザ内で作成）と「PDF で保存」（pdfmake と Noto Sans JP で .pdf をブラウザ内で作成。印刷ダイアログは使わない）で持ち帰ります。PDF 用のライブラリとフォント（約 12MB）は、初めてボタンを押したときに読み込みます。フォントは `public/vendor/fonts/` に置いた Noto Sans JP（SIL Open Font License 1.1、`OFL.txt`）で、google/fonts の可変フォントから fontTools で 400 と 700 の静的フォントを切り出したものです。
- 拒否時は server-side fallback（`fallbacks: "default"`）で別モデルに切り替わります。

## 更新手順（vendor）

`public/vendor/` の marked・DOMPurify・docx は `npm run vendor` で `node_modules` からコピーしています。
