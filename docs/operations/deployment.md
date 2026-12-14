# デプロイとローカル検証手順（paper-sumo）

状態: 実装済み（ローカル検証・Playwright E2E・Stryker・Node.js Pulumi モック検証、および旧ドメインでの実 Cloudflare `dev`/`prd` 初回 `pulumi up`・リモート D1 マイグレーション適用済み / 新ドメイン切替 `pulumi up`・実 Cloudflare Access 対話ログイン・実 Google OAuth 連携・`pinned_version_id` ロールバックは未検証）
更新日: 2026-12-14

## 前提ツール

- **Bun**: `1.4.5`（`app/package.json`・`infra/package.json` の `packageManager` と一致）
- **Node.js**: `22.x`（OpenNext / Wrangler / Pulumi Node.js ランタイム用）
- **Pulumi CLI**: `3.280.0`（`@pulumi/pulumi` と一致。GitHub Actions でも `3.280.0` 固定）

## 環境一覧とデプロイ契機

| 環境 | Pulumi Stack / GitHub Environment | Worker 名 | D1 DB 名（既定） | 公開ドメイン | デプロイ契機 |
| --- | --- | --- | --- | --- | --- |
| 開発（dev） | `dev` | `paper-sumo-dev` | `paper-sumo-dev-db` | `https://dev.ezumo.kyosuke.dev` | `main` へのマージ（`push`）時に `.github/workflows/deploy-dev.yml` が自動実行（手動 `workflow_dispatch` も可） |
| 本番（prd） | `prd` | `paper-sumo-prd` | `paper-sumo-prd-db` | `https://ezumo.kyosuke.dev` | `.github/workflows/deploy-prd.yml` を GitHub Actions から手動実行（`workflow_dispatch`、既定 `action: preview`） |

- PR 検証用の `.github/workflows/ci.yml` は秘密値および GitHub Environment を一切参照しない。
- `Deploy Dev` / `Deploy Prd` はシークレットなしの再利用ワークフロー `.github/workflows/_verify.yml`（`refs/heads/main` 限定、`deploy_worker: false` と `pinned_version_id` の矛盾禁止、`app/`・`infra/` 全検証）を通過してから、`environment: dev` / `environment: prd` の `deploy` ジョブへ進む。
- 共通ステップはローカル Composite Action（`.github/actions/validate-deploy-env`・`.github/actions/build-deploy-artifacts`・`.github/actions/run-pulumi`・`.github/actions/apply-d1-migrations`）へ集約し、依存導入・ビルド・外部 Action（Node.js 24 対応の 40 桁コミット SHA 固定）にはシークレットを渡さない。
- `.github/actions/run-pulumi` は `pulumi up` 時の Cloudflare API eventual consistency 由来 `GET /workers/domains/*` `404` / `code: 100114` のみ最大 3 試行（`10s → 20s`）自動再試行し、成功後に非秘密 output `d1DatabaseId` / `d1DatabaseName` を `.github/actions/apply-d1-migrations` へ引き渡して `wrangler d1 migrations apply DB --remote` を自動適用する。
- 双方のワークフローで `concurrency.cancel-in-progress: false` を設定し、Pulumi 実行中断による DIY バックエンドのロック残留を防ぐ。
- `dev` / `prd` とも `enableWorkersDevSubdomain: false` で `*.workers.dev` を閉じ、カスタムドメイン（`dev` は Cloudflare Access 保護配下）へ集約する。

## 作業ディレクトリ別の実装済みコマンド

ルートには `package.json` を置かず、必ず対象ディレクトリ（`app/` または `infra/`）で実行する。

### `app/`

| コマンド | 内容 |
| --- | --- |
| `bun install --frozen-lockfile` | `app/bun.lock` から依存を再現 |
| `bun audit` | 依存の既知脆弱性チェック（0 件維持） |
| `bun run config:generate` | `app/wrangler.yaml` を検証し `app/wrangler.jsonc` を生成（Git 対象外） |
| `bun run dev` | 設定生成後、Next.js 開発サーバーを起動 |
| `bun run lint` | `oxlint --deny-warnings` |
| `bun run format` / `bun run format:check` | `bun fmt --no-script` / `bun fmt --no-script --check` |
| `bun run typecheck` | `next typegen && bun check --no-script && tsc --noEmit` |
| `bun run test` | `bun run test:unit && bun run test:scenario` |
| `bun run test:unit` | `bun test src scripts`（プラットフォーム基盤・認証・Action 防御・GIF/共有・アーキテクチャ境界の単体テスト） |
| `bun run test:scenario` | `bun test tests/scenarios`（サーバー権威 Matter.js 物理・非同期対戦・金星 CAS シナリオテスト） |
| `bun run test:mutation` | `stryker run`（`src/server/sumo/rules.ts` 対象の Mutation Test、閾値 80%） |
| `bun run db:generate` | Drizzle schema（`src/server/db/schema/`）から `app/drizzle/` へ SQL マイグレーションを生成 |
| `bun run db:migrate:local` | 設定生成後、ローカル D1（`DB`）へ `app/drizzle/` の全マイグレーションを適用 |
| `bun run db:migrate:remote` | リモート D1（`DB`）へマイグレーション適用（通常は CI の `apply-d1-migrations` を使用） |
| `bun run build:worker` | 設定生成 → `opennextjs-cloudflare build` → `populateCache local` → `wrangler deploy --dry-run` → `.open-next/assets-upload` ステージング（`_headers` 除外＋モジュール昇格）→ `bundle-manifest.json` 生成 |
| `bun run preview` | ビルド済み Worker をローカル `workerd` で起動 |
| `bun run test:e2e` | ローカル `workerd` preview + ローカル D1 対象 Playwright E2E（別ブラウザ間の留守番防衛検証含む） |

### `infra/`

| コマンド | 内容 |
| --- | --- |
| `bun install --frozen-lockfile` | `infra/bun.lock` から依存を再現 |
| `bun audit` | 依存の既知脆弱性チェック（0 件維持） |
| `bun run build` | `infra/index.ts` を Pulumi Node.js ランタイム向け CommonJS `infra/dist/index.js` へビルド |
| `bun run lint` | `oxlint --deny-warnings` |
| `bun run format` / `bun run format:check` | `bun fmt --no-script` / `bun fmt --no-script --check` |
| `bun run typecheck` | `bun check --no-script && tsc --noEmit` |
| `bun run test` | `bun test`（ランタイム契約・`Pulumi.{dev,prd}.yaml` 検証・ワークフロー/Composite Action 実行検証・Node.js Pulumi モック検証） |
| `bun run preview:dev` / `bun run up:dev` | `bun run build && pulumi preview/up --stack dev` |
| `bun run preview:prd` / `bun run up:prd` | `bun run build && pulumi preview/up --stack prd` |

## Cloudflare API Token と R2 トークンの最小権限

### 1. Cloudflare API Token（`CLOUDFLARE_API_TOKEN`）

`dev` / `prd` で別トークンを発行し、スコープは対象 Account と対象 Zone（`kyosuke.dev`）のみへ限定する。

| 対象 | レベル | 権限名 | `dev` | `prd` | 用途 |
| --- | --- | --- | --- | --- | --- |
| Workers 管理 | Account | `Workers Scripts: Edit` | 必須 | 必須 | Worker・Version（`secret_text` / `d1` binding・`_headers` モジュール）・Deployment 管理 |
| D1 管理 | Account | `D1: Edit` | 必須 | 必須 | `cloudflare.D1Database` 作成・管理および `apply-d1-migrations` 実行 |
| Cloudflare Access | Account | `Access: Apps and Policies: Edit` | 必須 | 不要 | `dev` の `ZeroTrustAccessPolicy` / `ZeroTrustAccessApplication` 管理 |
| Zero Trust 組織 / OTP（任意） | Account | `Access: Organizations, Identity Providers, and Groups: Edit` | 任意 | 不要 | `CLOUDFLARE_ACCESS_AUTH_DOMAIN` または `PULUMI_ENABLE_ACCESS_OTP_IDP=true` 使用時のみ |
| Billing Alert（任意） | Account | `Notifications: Edit` | 不要 | 任意 | `CLOUDFLARE_BILLING_BUDGET_USD` ＋ `CLOUDFLARE_BILLING_ALERT_EMAILS` 使用時のみ |
| Web Analytics（任意） | Account | `Account Settings: Edit` | 不要 | 任意 | 専用 Zone で `PULUMI_ENABLE_WEB_ANALYTICS=true` 有効化時のみ（共有 `kyosuke.dev` では既定オフ） |
| Custom Domain | Zone（`kyosuke.dev`） | `Workers Routes: Edit` | 必須 | 必須 | `cloudflare.WorkersCustomDomain` 紐付け・更新・削除 |
| Zone 解決 | Zone（`kyosuke.dev`） | `Zone: Read` | 必須 | 必須 | `zoneName` 参照・`getZoneOutput` 解決 |
| Rate Limit / Tiered Cache / Cache Rules（専用 Zone 移行時のみ） | Zone | `Zone WAF: Edit` / `Zone Settings: Edit` / `Cache Rules: Edit` | 不要 | 任意 | 共有 Zone `kyosuke.dev` では `games-infra` `prd` 側が一元管理するため既定オフ。専用 Zone でオプトイン時のみ必須 |

### 2. R2 S3 API Token（`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` または `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`）

- **Permissions**: `Object Read & Write`
- **Specify bucket(s)**: Pulumi state 用 R2 バケットのみ（`dev` / `prd` 分離推奨）

## GitHub Environments（`dev` / `prd`）事前設定

**Settings → Environments** に `dev` と `prd` を作成し、以下を設定する（秘密値・個人メールを Git・`Pulumi.<stack>.yaml`・`wrangler.yaml` へ絶対に置かない）。

### 必須 Secrets

| Secret 名 | 対象環境 | 用途 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | `dev` / `prd` | 環境別最小権限 Cloudflare API トークン |
| `CLOUDFLARE_ACCOUNT_ID` | `dev` / `prd` | 対象 Cloudflare Account ID（Variables でも可・Secrets 推奨） |
| `PULUMI_BACKEND_URL` | `dev` / `prd` | 永続リモート DIY バックエンド URL（`s3://`, `gs://`, `azblob://`, `postgres://`, `postgresql://`, または R2 HTTPS URL `https://<32桁16進account-id>.r2.cloudflarestorage.com/<bucket>[/<prefix>]`）。`file:` は拒否 |
| `PULUMI_CONFIG_PASSPHRASE` | `dev` / `prd` | Pulumi `passphrase` シークレットプロバイダー用パスフレーズ（環境別） |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`（または `R2_*`） | `dev` / `prd` | `s3://` または R2 HTTPS バックエンド利用時に必須 |
| `GAME_ACTION_SECRET` | **`prd` 必須** / `dev` 任意 | 32 文字以上の非空白ランダム文字列（例: `openssl rand -hex 32`）。ページ限定 Server Action の `pageToken` 署名鍵。`dev` 未設定時は `random.RandomBytes` が暗号化 state へ永続自動生成 |
| `BETTER_AUTH_SECRET` | **`prd` 必須** / `dev` 任意 | 32 文字以上の非空白ランダム文字列（`GAME_ACTION_SECRET` と別値）。Better Auth セッション署名鍵。`dev` 未設定時は `random.RandomBytes` が暗号化 state へ永続自動生成 |
| `CLOUDFLARE_ACCESS_ALLOWED_EMAILS` | `dev` 必須 | `https://dev.ezumo.kyosuke.dev` 許可メールアドレス（カンマ区切り）。`pulumi.secret` + `additionalSecretOutputs: ["includes"]` で暗号化管理 |

### 任意 Secrets / Variables

| 名前 | 種別 | 対象環境 | 用途 |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Secret（ペア必須） | `dev` / `prd` | Google 連携（別端末引き継ぎ）有効化時のみ設定。両方 `secret_text` binding 注入。Google Cloud Console のリダイレクト URI は `https://<domain>/api/auth/callback/google` |
| `CLOUDFLARE_BILLING_BUDGET_USD` / `CLOUDFLARE_BILLING_ALERT_EMAILS` | Var + Secret（ペア必須） | `prd` | Pay-as-you-go 月額予算アラート（整数 `1〜100000` USD）。※ Workers Paid 契約時は別途 Dashboard **Billing → Spend Management** でハード停止（`usage_block`）を設定 |
| `CLOUDFLARE_OBSERVABILITY_SAMPLE_RATE` | Var | `dev` / `prd` | Observability サンプリング率（既定 `dev: 1`, `prd: 0.1`、`0` で無効） |
| `CLOUDFLARE_WORKER_CPU_LIMIT_MS` / `CLOUDFLARE_WORKER_SUBREQUESTS_LIMIT` | Var | `dev` / `prd` | Workers Paid 専用リクエスト上限（Free プランでは未設定維持） |
| `PULUMI_MANAGE_ZONE_SECURITY` / `PULUMI_ENABLE_EDGE_CACHE` / `PULUMI_ENABLE_WEB_ANALYTICS` | Var | `prd` | 共有 Zone `kyosuke.dev` 衝突回避のため既定 `"false"`。専用 Zone 移行時のみ `"true"` を指定 |

### 推奨保護ルール

- **`dev` Environment**: Deployment branches を `main` に限定。
- **`prd` Environment**: **Required reviewers** を設定し、Deployment branches を `main` に限定。

## 公開手順（初回セットアップ & 通常リリース）

1. Cloudflare で `dev` / `prd` の R2 バケット・R2 トークン・最小権限 `CLOUDFLARE_API_TOKEN` を準備する。
2. GitHub **Settings → Environments** に `dev`・`prd` を作成し、上記必須 Secrets を登録する。
   - 注意: 本リポジトリは `main` への push で `Deploy Dev` が自動起動するため、`deploy-dev.yml` を `main` にマージする前（または直後）に `dev` Environment の必須 Secrets を登録しておくこと。
3. **`dev` 初回反映**: `main` マージまたは Actions → **Deploy Dev**（`action: up`）で、`dev` スタック自動作成 → D1 (`paper-sumo-dev-db`) 作成 → Cloudflare Access 保護作成 → Worker デプロイ → `apply-d1-migrations`（`0000` 適用）が完了する。
4. **`prd` 初回反映**:
   - Actions → **Deploy Prd**（Branch: `main`）で `action: preview`・`create_stack_if_missing: true` を実行し差分を確認する。
   - 差分に問題がなければ、まず `action: up`・`deploy_worker: false` で D1 (`paper-sumo-prd-db`、`protect: true`) 作成＋マイグレーション先行適用を行い、続いて `action: up`・`deploy_worker: true` で `https://ezumo.kyosuke.dev` を公開する。
5. **通常リリース**: PR → CI 全通過＆サブエージェントレビュー承認 → `main` マージ（`dev` 自動反映・動作確認）→ **Deploy Prd**（`preview` 確認 → `up` 反映）。

## ロールバック手順

- **標準復旧**: 直前の正常コミットへ `git revert` PR を `main` マージし、`dev` 自動反映・`prd` 手動反映（`preview` → `up`）する。D1 スキーマ変更は前方追加のみとし、データ障害時は追加マイグレーションまたは Cloudflare D1 Time Travel を用いる。
- **即時切戻し（再ビルド不要）**: 正常な旧 `WorkerVersion` ID を **Deploy Dev** / **Deploy Prd** の `pinned_version_id` へ指定して `preview` → `up` を実行する（`WorkerVersion` は `retainOnDelete: true`）。完了後は `pinned_version_id` を空に戻す。

## 未検証事項

- 新ドメイン（`dev.ezumo.kyosuke.dev` / `ezumo.kyosuke.dev`）への切替 `pulumi up` および切替後の疎通確認（旧ドメインでの初回 `dev`/`prd` `pulumi up`・リモート D1 マイグレーションは適用済み）
- 実 Cloudflare Access 配下での `dev.ezumo.kyosuke.dev` 対話ログイン疎通
- 実 Google OAuth クライアントを設定した状態でのブラウザ間アカウント引き継ぎ
- 実 Cloudflare 環境での `pinned_version_id` 即時ロールバック
