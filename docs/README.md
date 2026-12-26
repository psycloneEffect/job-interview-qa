# ドキュメント索引

このリポジトリを初めて触る開発者・運用者向けの文書です。セットアップ、デプロイ、Secret の登録、招待コードの運用手順は、リポジトリ直下の [README.md](../README.md) にあります。

## 設計

- [アーキテクチャ](design/architecture.md): 構成要素、生成リクエストの流れ、2 つの環境へのデプロイ経路を図でつかむ
- [詳細設計](design/detailed-design.md): モジュールの役割、認証、回数制限、入力検証、KV のキー設計、設定値を調べる

## API

- [API 仕様](api/api-spec.md): `/api/*` の各エンドポイントの入力、応答、エラーを調べる

## 意思決定の記録

- [ADR 一覧](adr/README.md): 主な設計判断の背景と選択肢を知る（すべて初稿で、採用理由は確認待ち）

## ロードマップ

- [product 環境の廃止ロードマップ](roadmap/product-shutdown.md): 2027 年 1 月 31 日の提供終了と、その後に business 環境を実質的な本番にする作業を進める
- [ウェルビーへの移管ロードマップ](roadmap/welbe-transfer.md): **中止**（2026-12-22）した計画を記録として残す

## 関連する文書

- [CHANGELOG.md](../CHANGELOG.md): 利用者から見た変更の履歴
- [CLAUDE.md](../CLAUDE.md): コーディング規約と禁止事項（英語）
