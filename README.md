# ezumo — イラスト紙相撲（paper-sumo）

指でイラストを描くだけで、そのまま 2D 物理演算で戦うスマホ向け非同期イラスト紙相撲ゲーム『ezumo』。

- **1画面完結・10秒で土俵入り**: ログイン不要で即お絵描き → 15 秒以内の完全オート取組 → 決まり手リザルト＆X/GIF 共有
- **インク量による自動 3 階級（軽量級 / 中量級 / ヘビー級）** と **3 種インク材質（黒・標準 / 赤・ゴム / 青・氷）**
- **2 大非同期モード**: 勝ち抜き場所（連勝＆留守番防衛）＋ 横綱チャレンジ（無敗横綱への特攻＆初撃破「金星」の永久刻印）
- **SNS / QR 1タップ挑戦状 (`/c/[rikishiId]`) & マイ部屋 (`/my-beya`)**: 寝ている間の留守番防衛速報・リプレイ再生・PWA 対応・Better Auth 匿名保存（Google OAuth 任意連携対応）

## 実装済み画面（S1〜S8）

| 画面 | パス | 主な機能 |
| --- | --- | --- |
| S1 ロビー | `/` | 階級タブ・現横綱スポットライト・留守番防衛未読バッジ・64px 主 CTA |
| S2 番付表・金星の殿堂 | `/banzuke` | 階級別連勝番付・金星の殿堂・任意力士への指名挑戦 |
| S3/S4 お絵描きスタジオ＆土俵入り確認 | `/draw` | 3 材質描画・インク上限＆重心◎・相手ゴースト比較・1.5 秒遅延ロード試落・ランダムしこ名 |
| S5/S6 オート取組＆リザルト共有 | `/battle/[matchId]` | 60fps 補間再生・0.34×決着スロー・筆文字決まり手・3 秒リプレイ・ゼロ依存 GIF89a・1280×720 PNG X 共有・連戦ループ |
| S7 マイ部屋・防衛ログ | `/my-beya` | 留守番防衛ログ＆リプレイ・登録力士一覧・獲得金星・ブラウザ保存 / Google 連携 |
| S8 SNS / QR 挑戦状入口 | `/c/[rikishiId]` | 動的 OGP メタデータ・対象力士スポットライト・1 タップ特攻お絵描き遷移 |

## 技術スタック（gutara 準拠 + サーバー権威物理）

- **アプリ（`app/`）**: Next.js 16 (App Router) + React 19 + TypeScript strict + CSS Modules + Bun `1.4.5` + Matter.js + Drizzle ORM + Cloudflare D1 + Better Auth (`anonymous()` + Google OAuth 任意連携) + `@opennextjs/cloudflare`
- **インフラ（`infra/`）**: Pulumi (`@pulumi/cloudflare`) による `dev` / `prd` 2 環境一元管理
- **品質・テスト**: `bun audit` / `bun fmt` / `oxlint --deny-warnings` / `bun check` + `tsc --noEmit` / `bun test`（基盤単体テスト＋ゲームシナリオテスト） / Stryker Mutation Test（`src/server/sumo/rules.ts` 98.13%） / ローカル `workerd` preview + ローカル D1 対象 Playwright E2E

## 起動・検証コマンド

作業ディレクトリは `app/` または `infra/` に分離しています。ルートには `package.json` を置きません。

```bash
# アプリ（作業ディレクトリ: app/）
bun install --frozen-lockfile
bun audit
bun run config:generate
bun run format:check
bun run lint
bun run typecheck
bun run test             # 基盤単体テスト + 非同期対戦シナリオテスト
bun run test:mutation    # Stryker Mutation Test (src/server/sumo/rules.ts)
bun run db:migrate:local
bun run build:worker
bun run test:e2e         # ローカル workerd preview + ローカル D1 対象 Playwright E2E

# インフラ（作業ディレクトリ: infra/）
bun install --frozen-lockfile
bun audit
bun run format:check
bun run lint
bun run typecheck
bun run build
bun run test
```

## 未検証項目（実リモート環境前提）

以下は本リポジトリのローカル・CI 検証環境では Cloudflare 本番認証情報および OAuth クライアントを持たないため未実行です。本番・dev デプロイ時に確認してください。

- 実 Cloudflare アカウントへの `pulumi up`（D1 作成・Cloudflare Access・Worker デプロイ・Custom Domain 紐付け）およびリモート D1 マイグレーション（`apply-d1-migrations` / `bun run db:migrate:remote`）
- 実 Google OAuth クライアント（`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`）を設定した状態でのブラウザ間アカウント引き継ぎフロー

設計・UI フロー・ADR・運用手順は [docs/README.md](docs/README.md)（[デプロイ手順](docs/operations/deployment.md)・[インフラ運用](docs/operations/infrastructure.md)・[永続化仕様](docs/architecture/persistence.md)・[開発規約](docs/development/workflow.md)）を参照してください。