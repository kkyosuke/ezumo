# イラスト相撲（paper-sumo）

指でイラストを描くだけで、そのまま 2D 物理演算で戦うスマホ向け非同期相撲ゲーム。

- **1画面完結・10秒で土俵入り**: ログイン不要で即お絵描き → 15 秒以内の完全オート取組 → 決まり手リザルト＆X/GIF 共有
- **インク量による自動 3 階級（軽量級 / 中量級 / ヘビー級）** と **3 種インク材質（黒・標準 / 赤・ゴム / 青・氷）**
- **2 大非同期モード**: 勝ち抜き場所（連勝＆留守番防衛）＋ 横綱チャレンジ（無敗横綱への特攻＆初撃破「金星」の永久刻印）

## 技術スタック（gutara 準拠 + サーバー権威物理）

- **アプリ（`app/`）**: Next.js 16 (App Router) + React 19 + TypeScript strict + CSS Modules + Bun `1.4.5` + Matter.js + Drizzle ORM + Cloudflare D1 + Better Auth (`anonymous()` + Google OAuth 任意連携) + `@opennextjs/cloudflare`
- **インフラ（`infra/`）**: Pulumi (`@pulumi/cloudflare`) による `dev` / `prd` 2 環境一元管理
- **品質・テスト**: `bun audit` / `bun fmt` / `oxlint --deny-warnings` / `bun check` + `tsc --noEmit` / `bun test`（基盤単体テスト＋ゲームシナリオテスト） / Stryker Mutation Test / ローカル `workerd` preview + ローカル D1 対象 Playwright E2E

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
bun run test:unit
bun run db:migrate:local
bun run build:worker
bun run test:e2e

# インフラ（作業ディレクトリ: infra/）
bun install --frozen-lockfile
bun audit
bun run format:check
bun run lint
bun run typecheck
bun run build
bun run test
```

設計・UI フロー・ADR は [docs/README.md](docs/README.md) を参照してください。