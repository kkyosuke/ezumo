# ゲストプレイとアカウント永続化（paper-sumo）

状態: 採用・実装済み / 2026-12-14（Better Auth `anonymous()` による匿名セッション＋D1 永続化を実装済み。Google OAuth 実環境連携のみ未検証）

## 利用者から見た動作

すべてのプレイ（ロビー閲覧・番付表確認・お絵描き・試落・土俵入り・オート取組・結果共有・リプレイ再生）は**ログイン不要**で即座に開始できる。

- **閲覧のみでは Cookie を発行しない**: `/`・`/yokozuna`・`/banzuke`・`/c/[rikishiId]`・`/my-beya` の閲覧および `GET /api/me/beya` だけでは匿名ユーザーを作成しない（`getActiveSessionFromHeaders` は読み取り専用）。
- **初回の土俵入り（出陣）時に匿名セッションを自動発行**: お絵描きを確定して取組を実行する Server Action（`enterAndBattleAction`、`app/src/app/actions.ts`）内で `ensurePlayerSessionForAction` を呼び出し、未認証ブラウザへ Better Auth `anonymous()` の匿名ユーザーと HttpOnly セッション Cookie を発行する。
- **同じブラウザでマイ部屋・留守番防衛ログを自動復元**: 作成した力士（`rikishi`）および挑戦・防衛の取組履歴（`matches`）・未読防衛カウント（`unread_defenses`）は D1 へ保存され、同じブラウザで `/my-beya` や `/` 下部の「マイ部屋・防衛」ボタン・他画面ヘッダーの未読バッジからいつでも確認できる。
- **別端末への引き継ぎ（Google 連携・任意）**: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` が双方設定されている環境（`googleLinkEnabled === true`）では、匿名セッション中の `/my-beya` アカウントカードに「Google 連携」ボタンを表示する。未設定環境（`googleLinkEnabled === false`）では連携ボタンを描画せず、匿名保存のみで通常プレイを継続する（`app/src/features/beya/MyBeyaPanel.tsx`）。

> **ブラウザ `localStorage` の限定利用（認証・勝敗データは保存しない）**:
> - `paper_sumo_author_v1`（`app/src/lib/authorStorage.ts`）: 親方名（ニックネーム）の再入力を省くための入力補助文字列のみ。
> - `paper_sumo_sound_v1`（`app/src/lib/sumoAudio.ts`）: 効果音 ON/OFF 設定フラグ（`"1"` / `"0"`）のみ。
> - `paper_sumo_bgm_v1`（`app/src/lib/sumoAudio.ts`）: 和風 Web Audio BGM の ON/OFF 設定フラグ（`"1"` / `"0"`）のみ。
> いずれも `localStorage` が利用できない環境（プライベートブラウズ等）でも例外を吸収し、通常プレイ・保存を止めない。

| 状態 | 通常プレイ | 保存・防衛ログ・復元 |
| --- | --- | --- |
| ゲスト（Cookie なし） | 即プレイ可能 | 閲覧時は未作成。初回出陣時に匿名ユーザーを自動発行し力士・取組を D1 保存 |
| 匿名保存中 | プレイ可能 | このブラウザの力士・連勝・留守番防衛ログを D1 で復元 |
| Google 連携済み | プレイ可能 | Google アカウント単位で D1 復元・別端末引き継ぎ可能 |
| 認証取得・DB 障害 | 閲覧・お絵描き可 | 既存データを勝手に上書きせずエラー表示から再試行可能（`GET/POST /api/me/beya` は `503`） |
| ログアウト（Google 連携済み） | ゲストとして続行 | セッション破棄後ゲスト表示へ復帰。サーバー側 D1 の力士・番付・取組履歴は削除しない |

## Google 連携と匿名データ統合

- 連携開始は `/my-beya` のアカウントカードからのみ実行する。クライアントは `/api/auth/sign-in/social` の応答に含まれるリダイレクト URL を `isSafeGoogleOAuthRedirectUrl`（`app/src/lib/siteUrl.ts`）で検証し、認証情報なしの `https://accounts.google.com/...` または同一オリジンの `/api/auth/...` のみ遷移を許可する。
- Better Auth の `anonymous({ onLinkAccount })` フックから `mergeAnonymousSumoData`（`app/src/server/auth.ts`）を実行し、匿名ユーザーが所有する以下を `db.batch()` で原子的に連携先ユーザーへ付け替える：
  1. `rikishi.user_id`
  2. `matches.challenger_user_id`
  3. `matches.defender_user_id`
- OAuth トークンは `account.encryptOAuthTokens: true` により暗号化して保存する。実 Google OAuth クライアントを用いたブラウザ間引き継ぎはリモート適用時に確認する（未検証）。

## 保存の責務とセキュリティ境界

```text
クライアント（"use client"）
  ├─ ページ限定 Server Actions（app/src/app/actions.ts: enterAndBattleAction / nextStreakMatchAction）
  │   ├─ assertSamePageAction（Origin + Fetch Metadata + Referer パス完全一致 + 署名 pageToken）
  │   ├─ ensurePlayerSessionForAction / getActiveSessionFromHeaders（app/src/server/auth.ts）
  │   └─ サーバー権威 Matter.js 物理・非同期対戦サービス（app/src/server/sumo/）
  │       └─ Drizzle ORM → Cloudflare D1（rikishi / matches / yokozuna_history）
  └─ マイ部屋 API（app/src/app/api/me/beya/route.ts）
      ├─ GET  /api/me/beya: getActiveSessionFromHeaders（読み取りのみ・匿名ユーザー未作成）→ getMyBeya
      └─ POST /api/me/beya: Origin + Sec-Fetch-Site/Mode 検証 + getActiveSessionFromHeaders → markMyDefensesRead
                            （MyBeyaPanel マウント時に keepalive: true で既読化）
```

- **所有者 ID のサーバー決定**: `userId` は常にサーバーで検証した Better Auth セッションから取得し、クライアント入力から受け取らない。連戦実行の Server Action（`nextStreakMatchAction`）は読み取り専用セッション参照のうえで力士所有者を検証し、留守番防衛ログの既読化（`POST /api/me/beya` → `markMyDefensesRead`）も `Origin`・Fetch Metadata およびセッション所有者の一致をサーバーで検証する。
- **Better Auth エンドポイント許可リスト（`app/src/server/authRoutePolicy.ts`）**:
  - 許可: `GET /api/auth/get-session`, `POST /api/auth/sign-out`, `POST /api/auth/sign-in/social`, `GET|POST /api/auth/callback/google`, `GET /api/auth/error`
  - 拒否: `POST /api/auth/sign-in/anonymous` の直接呼び出しは `403`（匿名ユーザー作成はページ限定 Server Action `enterAndBattleAction` 経由のみ）、許可リスト外パスは `404`、未許可メソッドは `405`。
- **キャッシュと Cookie 属性**:
  - セッション Cookie は HttpOnly・`SameSite=Lax`（HTTPS オリジンでは `Secure` 有効）。
  - `/draw`・`/battle/:matchId`・`/my-beya`・`/api/:path*` は `Cache-Control: private, no-store, max-age=0`（および `/draw`・`/battle/:matchId`・`/my-beya`・`/api/me/beya` に `Vary: Cookie`）を付与し、ユーザー固有情報や署名 `pageToken` が共有キャッシュへ漏れないようにする。
- **D1 制約と金星 CAS**:
  - D1 の対話的トランザクションは使わず（Better Auth adapter も `transaction: false`）、横綱初撃破の「金星」刻印は条件付き UPDATE（`first_defeated_by_match_id IS NULL`）の CAS で競合時の二重刻印を防ぐ。

## 検証範囲

- 単体テスト（`app/src/server/{auth,authRoutePolicy,actionGuard,actionToken,env}.test.ts`・`app/src/lib/{architecture,siteUrl}.test.ts`）: `mergeAnonymousSumoData`・匿名作成・許可リスト `403`/`404`/`405`・3 層 `assertSamePageAction` によるページ外 Action 拒否・`isSafeGoogleOAuthRedirectUrl` 許可リスト・シークレット検証。
- シナリオテスト（`app/tests/scenarios/sumo.scenario.test.ts`）: サーバー権威物理・勝敗/決まり手・連勝・留守番防衛・金星 CAS。
- Playwright E2E（`app/tests/e2e/{platform,draw-and-lobby,battle-and-share,async-defense-and-challenge}.spec.ts`）: ローカル `workerd` + D1 上でのゲスト Cookie 非発行・初回出陣時の匿名保存・別ブラウザコンテキスト間の非同期留守番防衛＆未読バッジ通知＆既読化＆リプレイ・`POST /api/auth/sign-in/anonymous` 直接呼出 `403`・`POST /api/me/beya` の cross-origin / `Origin` 欠如 `403` 拒否。
- **未検証**: 実 Cloudflare リモート環境での Google OAuth コールバック・別端末引き継ぎ。
