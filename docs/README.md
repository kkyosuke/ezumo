# paper-sumo ドキュメント索引

- [技術構成と品質規約](architecture/technology-stack.md)
- [UI フロー仕様（S1〜S8）](architecture/ui-flow.md)
- [ADR 0001: アーキテクチャ・サーバー権威物理・3層防御](decisions/0001-architecture-and-server-physics.md)

## 実装完了状況（5-PR Stack）

1. **PR #1**: プラットフォーム基盤・Drizzle/D1 スキーマ・Better Auth・3 層 Action 防御・Pulumi IaC (`dev`/`prd`)・GitHub Actions CI
2. **PR #2**: サーバー権威 Matter.js 2D 相撲物理エンジン・判定ルール (`rules.ts`)・D1 非同期対戦/金星 CAS/連勝サービス・シナリオテスト＆Stryker Mutation Test (98.13%)
3. **PR #3**: S1 ロビー・S2 番付＆金星の殿堂・S3 お絵描きスタジオ＆遅延ロード 1.5 秒試落・S4 土俵入り確認シート
4. **PR #4**: S5 60fps オート取組＆筆文字決まり手・S6 リザルト＆3 秒スローリプレイ・ゼロ依存 GIF89a・1280×720 PNG X 共有・連戦ループ
5. **PR #5**: S7 マイ部屋＆留守番防衛ログ・ヘッダー未読バッジ・Google OAuth 連携 UI・S8 `/c/[rikishiId]` 1 タップ挑戦状 LP＆動的 OGP・PWA マニフェスト/SEO・別ブラウザ間非同期防衛 E2E
