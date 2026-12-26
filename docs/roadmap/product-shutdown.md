# product 環境の廃止ロードマップ

> **状態: 別リポジトリへ移管（2026-12-26）**。product 環境は `job-interview-qa-prototype` に切り分けた。以後の作業と更新は、そちらの同名の文書で管理する。この文書は記録として残す。

- 対象: Cloudflare アカウント `psyclone-ai-product` の Worker `job-interview-qa`（`wrangler.jsonc` の最上位の設定）
- 継続: Cloudflare アカウント `psyclone-ai-business` の Worker `job-interview-qa`（`wrangler.jsonc` の `env.business`、<https://job-interview-qa.ai-job-seekers.workers.dev/>）

## 改訂履歴

| 日付       | 内容 |
| ---------- | ---- |
| 2026-12-26 | 初版 |
| 2026-12-26 | 移管 |

## 1. 決定事項

- product の会員情報と招待コードは、business に引き継がない。続けて使う人には、business で新しく会員登録してもらう
- business の招待ログインは、これまでどおり無効のままにする（`INVITE_*` を登録しない）
- 会員情報は、告知のとおり提供終了後 30 日以内（**2027 年 3 月 2 日まで**）に削除する

## 2. 日程

| 時期           | 作業                                               | 詳細 |
| -------------- | -------------------------------------------------- | ---- |
| 1 月 31 日まで | 利用者への案内、MCP の権限の見直し                 | 3.1  |
| 1 月 31 日     | 23:59 を過ぎると受付が自動で止まる（操作は不要）   | 3.2  |
| 2 月 1 日以降  | product の自動デプロイを止め、リポジトリを整理する | 3.3  |
| 3 月 2 日まで  | product の会員情報と招待コードを削除する           | 3.4  |
| 削除の後       | product の Worker などを削除する                   | 3.5  |

## 3. タスク

### 3.1 終了まで（1 月 31 日まで）

- [ ] 施設利用者に、招待コードが 1 月 31 日で使えなくなることと、続けて使う場合は business で会員登録が必要なことを伝える
- [ ] Claude の Cloudflare 連携（MCP）を使う場合は、対象を `psyclone-ai-business` だけ、権限を Read only にしてつなぎ直す

### 3.2 終了の確認（1 月 31 日 23:59 の後）

- [ ] product のトップページが、終了の案内だけになっている
- [ ] business で、ログインと生成ができる

### 3.3 自動デプロイの停止とリポジトリの整理（2 月 1 日以降）

次の順に進める。

1. [ ] product の Workers Builds で、Git 連携を外す
2. [ ] business を最上位の設定にする PR を作る
   - `wrangler.jsonc`: 最上位を `env.business` の内容（`account_id`、KV の id、`vars`、`secrets` など）に置き換え、`env.business` をなくす
   - `package.json` と `.github/workflows/ci.yml`: `build:business` をなくす
   - README と `CLAUDE.md`: product と `env.business` を前提にした説明を直す
3. [ ] マージの直前に、business の Deploy command を `npx wrangler deploy --env business` から `npx wrangler deploy` に変える
4. [ ] マージし、business のデプロイの成功と、ログイン・生成の動作を確認する

3 と 4 の間に、ほかの変更を `main` へ push しない。最上位がまだ product の設定のままデプロイしようとするため。

招待コードの機能は使われなくなるが、残しても動作に影響はない。コードを削除する場合は別の PR に分ける。

### 3.4 会員情報の削除（3 月 2 日まで）

- [ ] product の KV `USERS`（`job-interview-qa-users`）のキーをすべて削除する。会員（`user:`）、招待コード（`invite:`）、共有アカウントの停止スイッチ（`invite-shared`）が入っている
- [ ] 手元に `invite-codes/` が残っていれば削除する

**削除すると元に戻せない。** 3.3 の PR をマージした後は `--binding USERS` が business の KV を指すため、作業には Cloudflare ダッシュボードを使い、アカウントが `psyclone-ai-product` であることを確かめてから削除する。

### 3.5 product のリソースの削除（3.4 の後）

Worker を消すと終了の案内も表示されなくなる。案内を残す期間を決めてから行う。

- [ ] Worker `job-interview-qa` を削除する（登録した Secret も一緒に消える）
- [ ] KV `job-interview-qa-users` と `job-interview-qa-rate-limit` を削除する
- [ ] Turnstile のウィジェットを削除する
- [ ] product だけで使っている Anthropic の API キーがあれば無効にする（business と共用していないことを先に確かめる）

## 4. 完了条件

- product の会員情報と招待コードが、2027 年 3 月 2 日までに削除されている
- `main` への push で、business だけにデプロイされる
- `--env` を付けない `wrangler` コマンドが、business を対象にしている

## 5. 未決定

- 終了の案内を残す期間（Worker を削除する日）
- product の画面に、business の URL の案内を載せるか
