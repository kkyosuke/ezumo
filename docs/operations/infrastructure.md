# インフラ構成と Pulumi 運用（paper-sumo）

状態: 実装済み（ローカル契約テスト・ワークフロー実行テスト・Node.js Pulumi モック検証、および旧ドメインでの実 Cloudflare `dev`/`prd` 初回適用済み / 新ドメイン `dev.ezumo.kyosuke.dev`・`ezumo.kyosuke.dev` への切替 `pulumi up` はマージ後反映）
更新日: 2026-12-14

## 管理範囲と境界

リモート Cloudflare リソースは `infra/` の Pulumi（TypeScript + `@pulumi/cloudflare@6.25.0` + `@pulumi/random@4.21.6` + `@pulumi/pulumi@3.280.0` + Pulumi CLI `3.280.0`）で一元管理し、リモート環境へ `wrangler deploy` を併用しない。`infra/Pulumi.yaml` は `runtime.options.typescript: false`・`main: dist/index.js` とし、`bun run build` で出力した CommonJS エントリを Node.js で実行する。

| リソース | Pulumi 型 | 管理スタック | 役割 |
| --- | --- | --- | --- |
| D1 データベース | `cloudflare.D1Database` | `dev` / `prd` | Better Auth テーブル（`user`・`session`・`account`・`verification`）と相撲テーブル（`rikishi`・`matches`・`yokozuna_history`）を保持（`paper-sumo-dev-db` / `paper-sumo-prd-db`、`primaryLocationHint: "apac"`）。`prd` のみ `protect: true`。非秘密 output `d1DatabaseId` / `d1DatabaseName` をエクスポート |
| `dev` 暗号化シークレット | `random.RandomBytes` | `dev`（環境変数未設定時のみ） | `paper-sumo-action-secret` / `paper-sumo-better-auth-secret` の 256-bit 鍵を暗号化 state へ永続自動生成（`deployWorker` / `pinnedVersionId` 分岐の外に配置しロールバックでも維持） |
| Worker 本体 | `cloudflare.Worker` | `dev` / `prd` | 名前（`paper-sumo-dev` / `paper-sumo-prd`）、observability（`dev: 1`, `prd: 0.1`）、`workers.dev` 無効化（`subdomain.enabled: false`）。`prd` のみ `protect: true` |
| Cloudflare Access ポリシー & アプリ | `cloudflare.ZeroTrustAccessPolicy` / `ZeroTrustAccessApplication` | `dev` | `dev.ezumo.kyosuke.dev` を許可メール限定公開（`pulumi.secret` + `additionalSecretOutputs: ["includes"]`）。`WorkersCustomDomain` より先に作成して誤公開を防止 |
| Zero Trust 組織 / OTP IdP（任意） | `cloudflare.ZeroTrustOrganization` / `ZeroTrustAccessIdentityProvider` | `dev`（オプトイン） | `CLOUDFLARE_ACCESS_AUTH_DOMAIN`・`PULUMI_ENABLE_ACCESS_OTP_IDP=true` 指定時のみ管理 |
| コード・アセット版 | `cloudflare.WorkerVersion` | `dev` / `prd` | `.open-next/bundle` モジュール（`_headers` 昇格含む）、`.open-next/assets-upload` 静的アセット、`ASSETS` / `DB` / `WORKER_SELF_REFERENCE` / `NEXT_PUBLIC_SITE_URL` / `BETTER_AUTH_URL` / `GAME_ACTION_SECRET` / `BETTER_AUTH_SECRET` / 任意 `GOOGLE_CLIENT_ID`・`GOOGLE_CLIENT_SECRET`（秘密値はすべて `secret_text` + `additionalSecretOutputs: ["bindings"]`）、任意 Paid `limits` |
| トラフィック切替 | `cloudflare.WorkersDeployment` | `dev` / `prd` | 100% トラフィックを最新版または `pinnedVersionId` へルーティング |
| カスタムドメイン | `cloudflare.WorkersCustomDomain` | `dev` / `prd` | `dev.ezumo.kyosuke.dev` / `ezumo.kyosuke.dev` を紐付け（`deleteBeforeReplace: true`、`dev` は Access アプリ依存） |
| エッジ Rate Limiting / Smart Tiered Cache / Edge Cache Rules / Web Analytics（任意） | `cloudflare.Ruleset` / `TieredCache` / `WebAnalyticsSite` | `prd`（オプトイン） | 共有 Zone `kyosuke.dev` 上の衝突回避のため既定 `false`。専用 Zone 移行時に環境変数で有効化可能（`paper-sumo` 動的ルート `/`, `/yokozuna`, `/banzuke`, `/draw`, `/battle/*`, `/my-beya`, `/c/*`, `/api/*` を自動バイパス） |
| 月額予算アラート（任意） | `cloudflare.NotificationPolicy` | `prd`（オプトイン） | `CLOUDFLARE_BILLING_BUDGET_USD` ＋ `CLOUDFLARE_BILLING_ALERT_EMAILS`（`pulumi.secret` + `additionalSecretOutputs: ["mechanisms"]`）設定時のみ作成 |

## 共有 Zone（`kyosuke.dev`）衝突防止の設計判断

`ezumo.kyosuke.dev` は `kkyosuke/games`（`gutara-arcade.kyosuke.dev`）と同じ Cloudflare Zone `kyosuke.dev` を共有している。Cloudflare の制約上、1 Zone につき以下のリソースは 1 つしか持てない：

- `http_ratelimit` phase の Zone `Ruleset`
- `TieredCache` 設定
- `http_request_cache_settings` phase の Zone `Ruleset`
- `zoneTag` 単位の `WebAnalyticsSite`

これらは既に `games-infra` の `prd` スタックおよび既存 Zone 設定で管理されているため、`paper-sumo/infra/Pulumi.prd.yaml` では **`manageZoneSecurity: false`・`enableEdgeCache: false`・`enableWebAnalytics: false` を既定値**とし、Cloudflare API の重複作成エラー（Error `20217` / `10023`）やスタック間の状態競合を構造的に防ぐ（[ADR 0002](../decisions/0002-cicd-pulumi-alignment-and-shared-zone.md)）。将来 `paper-sumo` を独自ドメインの専用 Zone へ移行する場合は、`PULUMI_MANAGE_ZONE_SECURITY` / `PULUMI_ENABLE_EDGE_CACHE` / `PULUMI_ENABLE_WEB_ANALYTICS` を `"true"` にするだけで `games` と同一のエッジ保護・キャッシュ制御を有効化できる。

## `app/wrangler.yaml` との設定ドリフト防止

`infra/src/runtime-contract.ts` が `app/wrangler.yaml` を直接検証・読込し、以下を Pulumi 側へ単一正本として反映する：

- `compatibility_date`・`compatibility_flags`（`nodejs_compat` 必須）
- `assets.binding` / `assets.directory`（SPA フォールバック `single-page-application` 拒否）
- `d1_databases`（単一 `DB` binding と `migrations_dir` の `app/` 内閉じ込め）
- `services`（`WORKER_SELF_REFERENCE`）と `observability.enabled`
- `bundle-manifest.json` のパス閉じ込め、全モジュール実在、および `_headers` 昇格時の `.open-next/assets-upload/_headers` 重複不在
- `siteUrl` の `https://<customDomain>` 厳密一致、`customDomain` の `zoneName` 所属、`pulumi.getStack()` と `environment` の一致

## 設定解決の優先順位

| 項目 | 優先順位 |
| --- | --- |
| `environment` | `paper-sumo-infra:environment` → `pulumi.getStack()`（`dev` / `prd` 以外・不一致は停止） |
| `accountId` | `paper-sumo-infra:cloudflareAccountId`（互換 `accountId`）→ `CLOUDFLARE_ACCOUNT_ID`（必須） |
| `workerName` | `paper-sumo-infra:workerName` → `<defaultWorkerName>-<environment>` |
| `d1DatabaseName` | `CLOUDFLARE_D1_DATABASE_NAME` → `paper-sumo-infra:d1DatabaseName` → `<workerName>-db` |
| `d1PrimaryLocationHint` | `CLOUDFLARE_D1_LOCATION_HINT` → `paper-sumo-infra:d1PrimaryLocationHint` → `"apac"` |
| `deployWorker` | `PULUMI_DEPLOY_WORKER` → `paper-sumo-infra:deployWorker` → `false` |
| `enableWorkersDevSubdomain` | `PULUMI_ENABLE_WORKERS_DEV_SUBDOMAIN` → `paper-sumo-infra:enableWorkersDevSubdomain` → `true` |
| `pinnedVersionId` | `PULUMI_PINNED_VERSION_ID` → `paper-sumo-infra:pinnedVersionId`（`deployWorker: false` との併用は拒否） |
| `customDomain` / `zoneId` / `zoneName` / `siteUrl` | Pulumi config → 対応環境変数（`customDomain` 併用時 `siteUrl` は `https://<customDomain>` 厳密一致必須） |
| `observabilityHeadSamplingRate` | `CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE` → Pulumi config → `1` |
| `workerCpuLimitMs` / `workerSubrequestsLimit` | 環境変数 → Pulumi config（Paid 専用オプトイン） |
| `gameActionSecret` / `betterAuthSecret` | 環境変数のみ（`Pulumi.<stack>.yaml` 読込不可。`prd` 通常アップロード必須、`dev` 未設定時は `random.RandomBytes` 自動供給） |
| `googleClientId` / `googleClientSecret` | 環境変数のみ（任意・ペア必須・空白不可・両方 `secret_text` binding） |
| `enableAccessProtection` / `accessAllowedEmails` | `enableAccessProtection` は `dev` 専用、`accessAllowedEmails` は `CLOUDFLARE_ACCESS_ALLOWED_EMAILS` のみ |
| `manageZoneSecurity` / `enableEdgeCache` / `enableWebAnalytics` | 環境変数 → Pulumi config（`prd` 専用、共有 `kyosuke.dev` では既定 `false`） |
| `billingBudgetAlertUsd` / `billingAlertEmails` | `billingBudgetAlertUsd`: `CLOUDFLARE_BILLING_BUDGET_USD` → `paper-sumo-infra:billingBudgetAlertUsd` / `billingAlertEmails`: `CLOUDFLARE_BILLING_ALERT_EMAILS` のみ（`prd` 専用・ペア必須） |

## 削除保護と無停止更新

- `prd` の `cloudflare.Worker` と `cloudflare.D1Database` に `protect: true` を設定し誤削除を防止。
- `cloudflare.WorkerVersion` は `deleteBeforeReplace: false`・`retainOnDelete: true`・`additionalSecretOutputs: ["bindings"]` とし、無停止切替・即時ロールバック・秘密値保護を両立。
- `cloudflare.ZeroTrustAccessApplication` は `replaceOnChanges: ["domain"]`・`deleteBeforeReplace: false`、`cloudflare.WorkersCustomDomain` は `deleteBeforeReplace: true` とし、`dev` では `WorkersCustomDomain` を `ZeroTrustAccessApplication` に依存させることで、ドメイン切替中や途中失敗時も含め Access 確立前の露出を防止。
