# paper-sumo ドキュメント索引

## 設計・アーキテクチャ

- [技術構成と品質規約](architecture/technology-stack.md)
- [UI フロー仕様（S1〜S8）](architecture/ui-flow.md)
- [ゲストプレイとアカウント永続化](architecture/persistence.md)

## 開発・運用

- [開発方針とルール](development/workflow.md)
- [デプロイとローカル検証手順](operations/deployment.md)
- [インフラ構成と Pulumi 運用](operations/infrastructure.md)

## アーキテクチャ決定記録（ADR）

- [ADR 0001: アーキテクチャ・サーバー権威物理・3層防御](decisions/0001-architecture-and-server-physics.md)
- [ADR 0002: CI/CD・Pulumi 運用ガードの games 準拠統一と共有 Zone 衝突回避](decisions/0002-cicd-pulumi-alignment-and-shared-zone.md)

## 実装状況

1. **PR #1**: プラットフォーム基盤・Drizzle/D1 スキーマ・Better Auth・3 層 Action 防御・Pulumi IaC (`dev`/`prd`)・GitHub Actions CI
2. **PR #2**: サーバー権威 Matter.js 2D 相撲物理エンジン・判定ルール (`rules.ts`)・D1 非同期対戦/金星 CAS/連勝サービス・シナリオテスト＆Stryker Mutation Test (98.13%)
3. **PR #3**: S1 ロビー・S2 番付＆金星の殿堂・S3 お絵描きスタジオ＆遅延ロード 1.5 秒試落・S4 土俵入り確認シート
4. **PR #4**: S5 60fps オート取組＆筆文字決まり手・S6 リザルト＆3 秒スローリプレイ・ゼロ依存 GIF89a・1280×720 PNG X 共有・連戦ループ
5. **PR #5**: S7 マイ部屋＆留守番防衛ログ・ヘッダー未読バッジ・Google OAuth 連携 UI・S8 `/c/[rikishiId]` 1 タップ挑戦状 LP＆動的 OGP・PWA マニフェスト/SEO・別ブラウザ間非同期防衛 E2E
6. **PR #6**: `kkyosuke/games` 準拠の CI/CD（`_verify.yml` / `deploy-dev.yml` / `deploy-prd.yml` / 4 Composite Actions）・Pulumi 運用ガード（Cloudflare Access・即時ロールバック・共有 Zone 衝突回避・Node.js モック＆ワークフロー契約テスト）・運用/永続化/開発文書整備
7. **PR #7**: ゼロ依存 ISO/IEC 18004 QR コードエンコーダ（ECC-M・V1〜V10）・挑戦状 QR モーダル＆PNG 保存（S6/S7/S8）・1280×720 リザルト PNG への QR 埋め込み
8. **PR #9（2/4）**: ゼロ依存 1200×630 OGP ラスタライザ＆RFC 2083 PNG エンコーダ・静的 `/og-home.png`・実力士ストローク入り動的 `/og/[rikishiId].png`・`summary_large_image` メタデータ＆`_headers`/Edge Cache ルール整合
9. **PR #10（3/4）**: ゼロ依存和風ペンタトニック Web Audio ループ BGM シーケンサー（ロビー/お絵描き/立ち合い→組み合い→サドンデス加速/勝利の 6 曲）・BGM/効果音の個別 `localStorage` 設定（`?` モーダル＋ヘッダー一括ミュート）・タブ非表示自動停止＆画面遷移オーナー保護
10. **PR #11（4/4）**: お絵描きのリベンジ微調整（所有者セッション検証付き `/draw?base=<rikishiId>` ストローク引き継ぎ・`改` しこ名自動採番・インク上限超過ガード・S6 リザルト＆S7 マイ部屋「改良して出陣」導線・`/draw` `Vary: Cookie`）
11. **PR #8（ブランディング刷新 `ezumo`）**: サービス名を `ezumo`（イラスト紙相撲）へ統一し、案 01（描きかけ力士＆えんぴつ）の純粋ベクター SVG アプリアイコン（`app/src/app/icon.svg`）・ヘッダーロゴ（`EzumoHeaderLogo`）・1280×720 リザルトカード PNG・挑戦状 QR カード・PWA/OGP/X 共有・ブランド SSOT（`app/src/lib/brand.ts`）を実装
12. **ドメイン移行（`ezumo.kyosuke.dev`）**: `dev` / `prd` のカスタムドメインおよび `siteUrl` を `dev.ezumo.kyosuke.dev` / `ezumo.kyosuke.dev` へ移行（`Worker` / `D1Database` 名は既存データ保護のため維持）
