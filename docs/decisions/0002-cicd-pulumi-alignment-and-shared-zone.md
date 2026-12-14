# ADR 0002: CI/CD・Pulumi 運用ガードの games 準拠統一と共有 Zone 衝突回避

- 状態: 採用
- 日付: 2026-12-14

## 背景

`paper-sumo` は `kkyosuke/games`（gutara）と同一のアプリケーション技術基盤を採用しているが、初期 5-PR スタック時点では以下が未統一だった：

1. GitHub Actions の自動デプロイ（`deploy-dev.yml`）・手動本番デプロイ（`deploy-prd.yml`）・デプロイ前検証（`_verify.yml`）および 4 つの Composite Actions（`validate-deploy-env`・`build-deploy-artifacts`・`run-pulumi`・`apply-d1-migrations`）。
2. Pulumi `infra/` の運用ガード（`dev` Cloudflare Access 保護・`pinnedVersionId` 即時ロールバック・`observabilityHeadSamplingRate`・Paid `limits`・Billing Budget Alert・`GOOGLE_CLIENT_ID` の `secret_text` 化・`d1DatabaseName` output 名統一・Node.js 上の `dist/index.js` 直接検証）。
3. 運用文書（`docs/operations/deployment.md`・`docs/operations/infrastructure.md`）・永続化仕様（`docs/architecture/persistence.md`）・開発規約（`docs/development/workflow.md`）。

一方で、`paper-sumo.kyosuke.dev` は `kkyosuke/games`（`gutara-arcade.kyosuke.dev`）と同一の Cloudflare Zone `kyosuke.dev` を共有している。

## 決定事項

1. **CI/CD・Composite Actions の完全統一**:
   - `.github/workflows/{_verify,ci,deploy-dev,deploy-prd}.yml` と `.github/actions/{validate-deploy-env,build-deploy-artifacts,run-pulumi,apply-d1-migrations}/action.yml` を `games` と同一構造・同一 Node.js 24 対応 SHA 固定（Bun `1.4.5` / Node `22` / Pulumi `3.280.0`）で導入する。
   - `build-deploy-artifacts` は `paper-sumo-infra:siteUrl` を `infra/Pulumi.<env>.yaml` から解決し、ビルドステップへシークレットを渡さない。
   - `run-pulumi` は R2 HTTPS バックエンド自動変換（`::add-mask::`）・Cloudflare API `100114` 専属リトライ（最大 3 試行）・非秘密 `d1DatabaseId` / `d1DatabaseName` 出力を受け持ち、`apply-d1-migrations` が `wrangler.jsonc` を一時生成・自動削除してリモート D1 マイグレーションを適用する。
2. **Pulumi 機能パリティ＋共有 Zone `kyosuke.dev` の衝突回避**:
   - `infra/index.ts` および `infra/src/runtime-contract.ts` に `games` と同等の全機能（Cloudflare Access・`random.RandomBytes` 自動シークレット・`pinnedVersionId` ロールバック・`protect: true`・Paid `limits`・Zone Rate Limiting・Smart Tiered Cache・Edge Cache Rules・Web Analytics・Billing Budget Alert）を実装する。
   - ただし共有 Zone `kyosuke.dev` では単一 Ruleset / TieredCache / Web Analytics を `games-infra` `prd` および既存 Zone 設定側が管理しているため、`infra/Pulumi.prd.yaml` では `manageZoneSecurity: false`・`enableEdgeCache: false`・`enableWebAnalytics: false` を既定値として API 衝突（Error `20217` / `10023`）を防ぐ。専用 Zone へ移行する際は環境変数でそのままオプトイン可能とする。
   - `GOOGLE_CLIENT_ID`・`GOOGLE_CLIENT_SECRET` は双方とも `secret_text` binding + `pulumi.secret` として注入し、`siteUrl` ホスト名と `customDomain` の一致も検証する。
3. **検証の自動化**:
   - `infra/src/pulumi-program.test.ts` でコンパイル済み `infra/dist/index.js` を実 Node.js プロセス上でモック実行し、`infra/src/workflows.test.ts` で全ワークフロー・Composite Action の SHA 固定・ツール版整合・`bash -n`・スクリプト実行契約を自動テストする。

## 影響・注意事項

- `deploy-dev.yml` は `main` への `push` で自動実行されるため、本 PR を `main` へマージする前（または直後）に GitHub Repository **Settings → Environments → `dev`** へ必須 Secrets（`CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`・`PULUMI_BACKEND_URL`・`PULUMI_CONFIG_PASSPHRASE`・`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`CLOUDFLARE_ACCESS_ALLOWED_EMAILS`）を設定する必要がある。
