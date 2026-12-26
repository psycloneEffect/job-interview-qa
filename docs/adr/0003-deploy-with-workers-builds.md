# 0003. GitHub Actions ではなく Workers Builds でデプロイする

## ステータス

初稿（採用理由は要確認）

## 背景

本番は Workers Builds（Git 連携）で自動デプロイしていました（7bd660e で README に記載）。本番を business へ移す変更では、GitHub Actions の deploy ジョブに切り替えました（ba92b27）。当時の README は理由を「Cloudflare は GitHub アカウント 1 つにつき Cloudflare アカウント 1 つの接続を案内しており、別のサービスを別の Cloudflare アカウントで運用しているため」としています。約 20 分後の cd5dad9 で、この切り替えを取りやめました。

## 検討した選択肢

- Workers Builds（Cloudflare の Git 連携）
- GitHub Actions の deploy ジョブ（API トークンを Actions Secret に置く。ba92b27）

## 決定

Workers Builds を使い、GitHub Actions はチェックと dry-run のビルドだけを行う。

## 採用理由

- 移行先のアカウントで Git 連携が接続済みで、ビルドが KV の確認まで進むことを確かめたため（cd5dad9）

> 要確認: 「GitHub アカウント 1 つにつき Cloudflare アカウント 1 つ」という制約は、実際には問題にならなかったのですか。現在は product と business の両方を Workers Builds で接続していますか。

> 要確認: 最初に Workers Builds を選んだ理由は何ですか（API トークンを GitHub に置かないため、などでしょうか）。

## 影響

- ビルドの結果は Cloudflare ダッシュボードで確認する（GitHub のコミットにもチェックが出る）
- ビルド環境の npm は `packageManager` で固定する（3b49dbc）
- デプロイは CI の完了を待たない
- 接続と Deploy command はリポジトリで管理されない

## 根拠

- コミット: 7bd660e、3b49dbc、ba92b27、cd5dad9、11ab5b5
- ファイル: `.github/workflows/ci.yml`、`package.json`、[README のデプロイ](../../README.md#デプロイ)
