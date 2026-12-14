# AI開発の入口（paper-sumo / ezumo）

本リポジトリは「指で描いたイラストがそのまま 2D 物理演算で戦う」スマホ向け非同期イラスト紙相撲ゲーム『ezumo』を Cloudflare Workers + D1 上に構築する。技術基盤・テスト責務分離・セキュリティ境界は `gutara`（Next.js 16 + React 19 + Bun 1.4.5 + Drizzle/D1 + Better Auth + OpenNext + Pulumi）を踏襲する。

## 配置ルール

- 文書は `docs/`、Next.js アプリ・テスト・DB マイグレーションは `app/`、Pulumi 定義は `infra/` に置く。ルートに `package.json` やアプリを展開しない。
- `app/` と `infra/` で各 `package.json`・`bun.lock` を管理し、Bun `1.4.5` と `bun audit` 脆弱性ゼロを維持する。
- `app/wrangler.yaml` を正本とし、実行前に `app/wrangler.jsonc` を生成する（生成物は Git 追跡・手編集しない）。

## 必須ルール

- **クリーンアーキテクチャ単方向依存**: `app/ → features/ → components/ → lib/` を厳守し、`lib/` から上位層や `node:*` へ依存しない。`"use client"` から `@/server/*` を import しない。
- **サーバー権威物理＆ページ限定 Server Actions**: 本番取組の物理シミュレーション（Matter.js）・勝敗・決まり手・連勝・金星判定は `app/src/server/sumo/` で実行し、全 `"use server"` Action で 3 層防御（`assertSamePageAction`）を必須とする。
- **SP 9:16 1 画面完結・U1 規約**: 全文字 `12px` 以上・本文 `14px` 以上、全ボタン `44×44px` 以上・主 CTA `64px` 以上、横スクロール・見切れゼロ、`prefers-reduced-motion` 対応。
- **テストと独立サブエージェントレビュー**: 基盤は単体テスト（`test:unit`）＋ E2E、ゲーム物理・対戦ドメインはシナリオテスト（`test:scenario`）＋ Stryker Mutation Test（`test:mutation`）＋ Playwright E2E（`test:e2e`）で検証し、マージ前に別サブエージェントのレビュー承認を得る。
- **運用・永続化・開発手順**: 実コマンドとデプロイ・Pulumi・永続化・レビュー基準は [docs/README.md](docs/README.md)・[docs/development/workflow.md](docs/development/workflow.md)・[docs/architecture/persistence.md](docs/architecture/persistence.md)・[docs/operations/deployment.md](docs/operations/deployment.md)・[docs/operations/infrastructure.md](docs/operations/infrastructure.md) を参照する。
