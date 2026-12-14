"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
import { RikishiPreview } from "@/components/RikishiPreview";
import { BEYA_READ_EVENT } from "@/components/SumoShellControls";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { buildChallengeUrl, isSafeGoogleOAuthRedirectUrl } from "@/lib/siteUrl";
import { playSumoSfx } from "@/lib/sumoAudio";
import type { MyBeyaDto } from "@/lib/types";
import styles from "./MyBeyaPanel.module.css";

interface MyBeyaPanelProps {
  readonly initialData: MyBeyaDto;
  readonly siteOrigin: string;
  readonly lookupFailed?: boolean;
}

type BeyaTab = "defenses" | "rikishi" | "kinboshi";

export function MyBeyaPanel({ initialData, siteOrigin, lookupFailed = false }: MyBeyaPanelProps) {
  const [tab, setTab] = useState<BeyaTab>(
    initialData.defenseLogs.length > 0 || initialData.unreadDefenses > 0 ? "defenses" : "rikishi",
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [qrTarget, setQrTarget] = useState<{ readonly id: string; readonly name: string } | null>(
    null,
  );

  // Mark unread offline defenses read without aborting on quick navigation (keepalive)
  useEffect(() => {
    if (!initialData.authenticated || initialData.unreadDefenses <= 0) {
      return;
    }
    let active = true;
    void fetch("/api/me/beya", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    })
      .then((res) => {
        if (res.ok && active) {
          window.dispatchEvent(new Event(BEYA_READ_EVENT));
        }
      })
      .catch(() => {
        // Non-blocking: retry naturally on next visit
      });
    return () => {
      active = false;
    };
  }, [initialData.authenticated, initialData.unreadDefenses]);

  const handleCopyChallenge = async (rikishiId: string, name: string) => {
    const url = buildChallengeUrl(rikishiId, siteOrigin);
    try {
      await navigator.clipboard.writeText(url);
      playSumoSfx("tick");
      setStatusMsg(`「${name}」の挑戦状URLをコピーしました`);
    } catch {
      setStatusMsg(`挑戦状URL: ${url}`);
    }
  };

  const handleGoogleLink = async () => {
    if (authBusy) {
      return;
    }
    setAuthBusy(true);
    setStatusMsg("Google 連携ページへ移動中…");
    try {
      const res = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: "google", callbackURL: "/my-beya" }),
      });
      const json = (await res.json().catch(() => null)) as { url?: unknown } | null;
      if (
        res.ok &&
        typeof json?.url === "string" &&
        isSafeGoogleOAuthRedirectUrl(json.url, window.location.origin)
      ) {
        window.location.assign(json.url);
        return;
      }
      setStatusMsg("Google 連携を開始できませんでした。時間をおいてお試しください");
    } catch {
      setStatusMsg("通信エラーが発生しました。通常プレイは引き続き保存されます");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusy) {
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (res.ok) {
        window.location.assign("/my-beya");
        return;
      }
      setStatusMsg("ログアウトに失敗しました");
    } catch {
      setStatusMsg("通信エラーが発生しました");
    } finally {
      setAuthBusy(false);
    }
  };

  const activeTabId = `beya-tab-${tab}`;

  return (
    <section className={styles.root} aria-label="マイ部屋と留守番防衛ログ">
      <div className={styles.topBar}>
        <Link href="/" prefetch={false} className={styles.navBtn}>
          ← 戻る
        </Link>
        <h1 className={styles.heading}>マイ部屋・留守番防衛</h1>
        <Link href="/draw?mode=streak" prefetch={false} className={styles.navBtn}>
          描く
        </Link>
      </div>

      {lookupFailed ? (
        <output className={styles.statusToast} aria-live="polite">
          記録の読み込みに失敗しました。再読み込みすると復旧する場合があります
        </output>
      ) : null}

      <div
        className={`${styles.summaryCard} ${
          initialData.unreadDefenses > 0 ? styles.summaryCardAlert : ""
        }`}
        data-testid="beya-summary"
      >
        <div className={styles.summaryTitle}>
          {initialData.unreadDefenses > 0
            ? `新着の留守番防衛 ${initialData.unreadDefenses}件！`
            : "留守番防衛の戦績"}
        </div>
        <div className={styles.summarySub}>
          通算防衛 {initialData.totalDefenseWins}勝 {initialData.totalDefenseLosses}敗 · 登録力士{" "}
          {initialData.myRikishi.length}体 · 獲得金星 {initialData.earnedKinboshi.length}個
        </div>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="マイ部屋カテゴリ">
        <button
          id="beya-tab-defenses"
          type="button"
          role="tab"
          aria-selected={tab === "defenses"}
          aria-controls="beya-tabpanel"
          className={`${styles.tabBtn} ${tab === "defenses" ? styles.tabBtnActive : ""}`}
          onClick={() => setTab("defenses")}
        >
          防衛ログ ({initialData.defenseLogs.length})
        </button>
        <button
          id="beya-tab-rikishi"
          type="button"
          role="tab"
          aria-selected={tab === "rikishi"}
          aria-controls="beya-tabpanel"
          className={`${styles.tabBtn} ${tab === "rikishi" ? styles.tabBtnActive : ""}`}
          onClick={() => setTab("rikishi")}
        >
          自分の力士 ({initialData.myRikishi.length})
        </button>
        <button
          id="beya-tab-kinboshi"
          type="button"
          role="tab"
          aria-selected={tab === "kinboshi"}
          aria-controls="beya-tabpanel"
          className={`${styles.tabBtn} ${tab === "kinboshi" ? styles.tabBtnActive : ""}`}
          onClick={() => setTab("kinboshi")}
        >
          金星 ({initialData.earnedKinboshi.length})
        </button>
      </div>

      <div id="beya-tabpanel" role="tabpanel" aria-labelledby={activeTabId} className={styles.list}>
        {tab === "defenses" ? (
          initialData.defenseLogs.length === 0 ? (
            <div className={styles.emptyBox}>
              <span>
                まだ留守番防衛の記録はありません。力士を登録して挑戦状URLをシェアすると、他の親方が挑んできた結果がここに届きます！
              </span>
              <Link href="/draw?mode=streak" prefetch={false} className={styles.actionBtn}>
                力士を描いて土俵入り
              </Link>
            </div>
          ) : (
            initialData.defenseLogs.map((log) => (
              <article key={log.matchId} className={styles.rowCard} data-testid="defense-log-row">
                <div className={styles.info}>
                  <div className={styles.titleLine}>
                    <span className={log.defendedWon ? styles.winPill : styles.losePill}>
                      {log.defendedWon ? "防衛成功" : "防衛惜敗"}
                    </span>
                    <span className={styles.name}>
                      {log.defenderName} vs {log.challengerName}
                    </span>
                  </div>
                  <div className={styles.meta}>
                    決まり手「{log.kimarite}」 · 挑戦者: {log.challengerAuthor}
                    {log.isKinboshi ? " · ★金星献上" : ""}
                  </div>
                </div>
                <Link
                  href={`/battle/${encodeURIComponent(log.matchId)}`}
                  prefetch={false}
                  className={styles.actionBtn}
                >
                  ▶ リプレイ
                </Link>
              </article>
            ))
          )
        ) : null}

        {tab === "rikishi" ? (
          initialData.myRikishi.length === 0 ? (
            <div className={styles.emptyBox}>
              <span>まだ自分の力士が登録されていません。最初の一体を描いてみよう！</span>
              <Link href="/draw?mode=streak" prefetch={false} className={styles.actionBtn}>
                力士を描く
              </Link>
            </div>
          ) : (
            initialData.myRikishi.map((r) => (
              <article key={r.id} className={styles.rikishiCard} data-testid="my-rikishi-row">
                <div className={styles.rikishiHeader}>
                  <div className={styles.thumbBox}>
                    <RikishiPreview strokes={r.strokes} size={50} label={r.name} />
                  </div>
                  <div className={styles.info}>
                    <div className={styles.titleLine}>
                      <span className={styles.classPill}>
                        {WEIGHT_CLASS_META[r.weightClass].shortLabel}
                      </span>
                      <span className={styles.name}>{r.name}</span>
                    </div>
                    <div className={styles.meta}>
                      最大{r.bestStreak}連勝 · 勝率{r.winRate}% · 防衛 {r.defenseWins}勝
                      {r.defenseLosses}敗
                    </div>
                  </div>
                </div>
                <div className={styles.rikishiActionGrid}>
                  <Link
                    href={`/draw?mode=streak&base=${encodeURIComponent(r.id)}`}
                    prefetch={false}
                    className={styles.actionBtn}
                    aria-label={`${r.name}をベースに描き直す`}
                    data-testid="beya-redraw-btn"
                  >
                    改良して出陣
                  </Link>
                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
                    onClick={() => setQrTarget({ id: r.id, name: r.name })}
                    aria-label={`${r.name}の挑戦状QRを表示`}
                    data-testid="beya-qr-btn"
                  >
                    挑戦QR
                  </button>
                  <button
                    type="button"
                    className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
                    onClick={() => handleCopyChallenge(r.id, r.name)}
                    aria-label={`${r.name}の挑戦状URLをコピー`}
                  >
                    URLコピー
                  </button>
                </div>
              </article>
            ))
          )
        ) : null}

        {tab === "kinboshi" ? (
          initialData.earnedKinboshi.length === 0 ? (
            <div className={styles.emptyBox}>
              <span>
                まだ金星を獲得していません。無敗の横綱を最初に倒すとここに永久記録されます！
              </span>
              <Link href="/banzuke" prefetch={false} className={styles.actionBtn}>
                横綱を見る
              </Link>
            </div>
          ) : (
            initialData.earnedKinboshi.map((k) => (
              <article key={k.matchId} className={styles.rowCard}>
                <div className={styles.info}>
                  <div className={styles.titleLine}>
                    <span className={styles.winPill}>★金星</span>
                    <span className={styles.name}>
                      {k.challengerName} → {k.defenderName} 撃破
                    </span>
                  </div>
                  <div className={styles.meta}>決まり手「{k.kimarite}」</div>
                </div>
                <Link
                  href={`/battle/${encodeURIComponent(k.matchId)}`}
                  prefetch={false}
                  className={styles.actionBtn}
                >
                  ▶ リプレイ
                </Link>
              </article>
            ))
          )
        ) : null}
      </div>

      {statusMsg ? (
        <output className={styles.statusToast} aria-live="polite" data-testid="beya-status-toast">
          {statusMsg}
        </output>
      ) : null}

      <div className={styles.accountCard}>
        <span className={styles.accountText}>
          {!initialData.authenticated
            ? "初回取組で記録をブラウザへ自動保存"
            : initialData.isAnonymous
              ? "このブラウザに記録を自動保存中"
              : "Google アカウント連携済み"}
        </span>
        {initialData.googleLinkEnabled && initialData.isAnonymous ? (
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
            onClick={handleGoogleLink}
            disabled={authBusy}
          >
            Google 連携
          </button>
        ) : null}
        {initialData.authenticated && !initialData.isAnonymous ? (
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
            onClick={handleSignOut}
            disabled={authBusy}
          >
            ログアウト
          </button>
        ) : null}
      </div>

      <ChallengeQrDialog
        open={qrTarget !== null}
        rikishiName={qrTarget?.name ?? ""}
        rikishiId={qrTarget?.id ?? ""}
        challengeUrl={qrTarget ? buildChallengeUrl(qrTarget.id, siteOrigin) : ""}
        onClose={() => setQrTarget(null)}
      />
    </section>
  );
}
