# 技術スタック（paper-sumo）

本プロジェクトは `gutara`（`kkyosuke/games`）の技術基盤を踏襲しつつ、UGC 手描き 2D 物理相撲に最適化した構成を採用する。

| 領域 | 採用技術 | 役割 |
| --- | --- | --- |
| アプリ | Next.js 16.5.1 App Router + React 19.3.1 + TypeScript 7.0.2 strict | SP 9:16 1 画面完結 UI、SSR + ページ限定 Server Actions |
| スタイル | 素の CSS + CSS Modules（`tokens.css`） | 和紙・墨・朱印・土俵パレット（WCAG AA 準拠）＋ U1 タップ/文字規約 |
| 物理演算 | `matter-js@0.20.0`（ヘッドレス・サーバー権威） | 描画ストロークの複合剛体化、3 材質、3 フェーズ振動/傾斜、決まり手判定、30fps 軽量キーフレーム生成 |
| DB | Cloudflare D1 + Drizzle ORM `0.45.4` + Drizzle Kit `0.31.11` | Better Auth テーブル＋ `rikishi` / `matches` / `yokozuna_history` |
| 認証 | Better Auth `1.7.30`（`anonymous()` + 任意 Google OAuth） | ログイン不要即出陣、初回登録時の匿名セッション自動発行と別端末引き継ぎ |
| 配信・IaC | `@opennextjs/cloudflare@1.20.20` + Pulumi `@pulumi/cloudflare@6.25.0` | `app/` でローカルビルド・preview、`infra/` で `dev` / `prd` 2 環境一元管理 |
| 品質・テスト | Bun `1.4.5` (`fmt`/`check`/`test`/`audit`), `oxlint`, Stryker, Playwright | 単体テスト＋シナリオテスト＋Mutation Test＋ローカル `workerd` preview E2E |
