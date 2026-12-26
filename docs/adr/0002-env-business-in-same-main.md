# 0002. 同じ main の env.business で 2 つのアカウントに置く

## ステータス

初稿（採用理由は要確認）

## 背景

このサービスを Cloudflare アカウント `psyclone-ai-business` にも置くことになりました（#41）。最初は `wrangler.jsonc` の最上位を書き換え、本番そのものを business へ移しました（ba92b27）。その後、最上位を `main` の元の内容（product）に戻し、business 用を `env.business` に分けました（11ab5b5）。

> 要確認: business アカウントへ移すことにした目的は何ですか。

## 検討した選択肢

- 本番を business へ移す（最上位の設定を書き換える。ba92b27 で実施し、11ab5b5 で取りやめ）
- 同じ `main` に `env.business` を追加し、両方に置く

> 要確認: 一括の移行をやめて併存にした理由は何ですか（product の利用者を提供終了日まで残すため、などでしょうか）。

> 要確認: ブランチやリポジトリを分ける方式は検討しましたか。

## 決定

最上位は product のままにし、business は `env.business` に書く。デプロイは `wrangler deploy --env business` を使う。

## 採用理由

> 要確認: 併存の方式を選んだ理由は、コミットメッセージと文書に記録がありません。何でしたか。

## 影響

- `kv_namespaces`・`vars`・`secrets` は引き継がれないため、項目を二重に管理する
- 会員情報と回数は、アカウントごとに別の KV になる
- CI で `build:business` も確認する
- Worker 名をそろえるため `env.business.name` を指定する
- business の URL がデプロイで閉じないよう、`workers_dev` を `true` にした（099a632）
- 2027 年 2 月以降は、business を最上位の設定にする予定（[廃止ロードマップ](../roadmap/product-shutdown.md)）

## 根拠

- コミット: ba92b27、cd5dad9、11ab5b5、099a632（いずれも #41）
- ファイル: `wrangler.jsonc`、`package.json`、`.github/workflows/ci.yml`、[README の business 環境](../../README.md#business-環境)
