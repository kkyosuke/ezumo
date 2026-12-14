# 開発方針とルール（paper-sumo）

状態: 採用（プラットフォーム基盤・サーバー権威 Matter.js 物理・S1〜S8 全画面・D1 非同期対戦/金星/留守番防衛・Better Auth 匿名保存＆Google OAuth 準備・GIF89a/PNG X 共有・Pulumi `dev`/`prd`・GitHub Actions CI/CD 実装および旧ドメイン初回 `dev`/`prd` 適用済み / 新ドメイン切替 `pulumi up`・実 Cloudflare Access 対話ログイン・実 Google OAuth 連携は未検証） / 2026-12-14

## 基本方針

`kkyosuke/games`（gutara）の技術基盤・品質規約・CI/CD・Pulumi 運用方針を踏襲し、「指で描いたイラストがそのまま 2D 物理演算で戦う」スマホ向け 9:16 非同期イラスト紙相撲ゲーム『ezumo』を開発・保守する。

- 配置は `docs/`（文書・ADR）・`app/`（Next.js 16 + React 19 + Drizzle/D1 + Matter.js + Better Auth + OpenNext）・`infra/`（Pulumi `@pulumi/cloudflare`）に分離し、ルートに `package.json` やアプリを展開しない。
- `app/` と `infra/` で各 `package.json`・`bun.lock` を持ち、Bun `1.4.5` 内蔵機能（`bun fmt` / `bun check` / `bun test` / `bun audit`）を優先する。不足要件のみ `oxlint`・Playwright・Stryker を使用する。
- `app/wrangler.yaml` を正本とし、ローカル実行・ビルド・D1 マイグレーション前に `app/wrangler.jsonc` を生成する（生成物は Git 追跡・手編集しない）。リモート Worker/D1 管理は `infra/` の Pulumi へ一元化する。

## 実装規約

### 1. クリーンアーキテクチャ・SSOT・デッドコード排除

- TypeScript `strict` を有効にし、無根拠な `any`・型抑制・エラー握りつぶしを避ける。
- 単方向依存（`app/ → features/ → components/ → lib/`）を厳守する。
  - `app/src/lib/` は上位層および `node:*` へ依存しない。
  - `app/src/components/` は `features/`・`server/`・`app/` へ依存しない。
  - `"use client"` コンポーネントから `@/server/*` を import しない。
- 物理定数・インク階級閾値・決まり手定義・URL 正規化・共有文面は `app/src/lib/` の正本へ集約し、未使用コードや不要 `export` を残さない。
- アーキテクチャ境界は `app/src/lib/architecture.test.ts`（`bun run test:unit`）で自動検査する。

### 2. サーバー権威物理とページ限定 Server Actions

- 本番取組の物理シミュレーション（ヘッドレス Matter.js・60Hz 固定ステップ・最大 15 秒・決定論 PRNG）・勝敗/決まり手判定・連勝更新・横綱/金星 CAS 刻印は `app/src/server/sumo/` で実行し、クライアント送信の勝敗結果を信用しない（[ADR 0001](../decisions/0001-architecture-and-server-physics.md)）。
- すべての `"use server"` Action（`app/src/app/actions.ts`）は先頭で `assertSamePageAction`（`app/src/server/actionGuard.ts`）を実行し、3 層防御（1: `Origin` + Fetch Metadata、2: 対象ページパス完全一致 `Referer`、3: SSR 発行 HMAC 署名 `pageToken`）を通過しない呼び出しを拒否する。
- 秘密値に `NEXT_PUBLIC_` を付けず、コード・文書・ログ・`Pulumi.<stack>.yaml`・`wrangler.yaml`・`artifacts/` へ秘密値や個人メールを残さない。

### 3. UI/UX・U1 規約・高速化

- **SP 9:16 1 画面完結・U1 規約**: 全文字 `12px` 以上・本文/説明 `14px` 以上、全ボタン `44×44px` 以上・主 CTA `64px` 以上、横スクロール・`overflow: hidden` 見切れゼロ、`prefers-reduced-motion` 対応。
- **遅延ロードと描画負荷対策**: 試落用クライアント物理（`matter-js`）は S3「試しに落としてみる」操作時まで動的 import で遅延ロードする。取組再生 rAF は `document.hidden`・リサイズ・アンマウント時に確実に解放し、音声もユーザー操作後のみ鳴動する。
- **非クラッシュフォールバック**: GIF 生成・クリップボード/Web Share・認証/保存の失敗で通常プレイを止めず、再試行または代替導線を提供する。

## テスト方針（基盤とゲームドメインの責務分離）

| 対象領域 | 必須テスト | 配置・コマンド |
| --- | --- | --- |
| **プラットフォーム基盤**（`app/src/lib/`, `app/src/server/{actionGuard,actionToken,auth,authRoutePolicy,env}`, `app/scripts/`, `infra/`） | **単体テスト（厚く書く）** ＋ **Playwright E2E** | `app/`: `bun run test:unit`（`bun test src scripts`）<br>`infra/`: `bun run test`（ランタイム契約・ワークフロー実実行・Node.js Pulumi モック） |
| **相撲物理・非同期対戦ドメイン**（`app/src/server/sumo/`・S1〜S8 体験） | **シナリオテスト** ＋ **Mutation Test** ＋ **Playwright E2E** | `app/`: `bun run test:scenario`（`tests/scenarios/`）、`bun run test:mutation`（Stryker `rules.ts` 閾値 80%）、`bun run test:e2e`（ローカル `workerd` preview + ローカル D1） |

## CI・デプロイの契約

- `.github/workflows/ci.yml`: PR / `main` push 時にシークレット・GitHub Environment なしで `app`（`audit`・`config:generate`・`format:check`・`lint`・`typecheck`・`test:unit`・`test:scenario`・`test:mutation`・`build:worker`・空 D1 への 2 連続 `db:migrate:local`・Playwright E2E）と `infra`（`audit`・`format:check`・`lint`・`typecheck`・`build`・`test`）を全実行する。
- `.github/workflows/deploy-dev.yml` / `.github/workflows/deploy-prd.yml`: `_verify.yml` を通過した `refs/heads/main` のみを対象とし、Composite Actions によりビルドと秘密値を分離して Pulumi 適用とリモート D1 マイグレーションを実行する（詳細は [デプロイ手順](../operations/deployment.md)・[インフラ運用](../operations/infrastructure.md)）。

## ブランチ・PR・独立サブエージェントレビュー

1. 1 PR = 1 目的とし、`feat/`・`fix/`・`docs/`・`refactor/` ブランチから `.github/pull_request_template.md` を使って PR を作成する。
2. 実装・自己検証・文書更新の完了後、実装担当とは別の read-only サブエージェントに base/head SHA・変更範囲・検証結果・未確認事項を渡して独立レビューを依頼する。
3. 判定（「修正必要」「検証不足」「マージ可能」）と指摘（重要度・箇所・根拠・修正案）を受け、マージを妨げる指摘をすべて修正・再検証し、最終 head SHA が「マージ可能」と判定されるまで反復する。
4. PR 本文にレビュー担当識別子・最終 base/head SHA・指摘と対応・検証結果・未確認事項を記録してからマージする。
