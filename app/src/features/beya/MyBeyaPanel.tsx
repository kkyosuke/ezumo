"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
import {
  ArrowLeftIcon,
  CheckIcon,
  LinkIcon,
  PencilIcon,
  PlayIcon,
  QrIcon,
  SoundOffIcon,
  SoundOnIcon,
  StarIcon,
  SwordsIcon,
} from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SegmentedTabs, type SegmentedTabItem } from "@/components/SegmentedTabs";
import { SumoDialog } from "@/components/SumoDialog";
import { BEYA_READ_EVENT } from "@/components/SumoShellControls";
import { ALL_KIMARITE } from "@/lib/battleAnalysis";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { notifyNavigationEnd, notifyNavigationStart } from "@/lib/navigationEvents";
import { buildChallengeUrl, isSafeGoogleOAuthRedirectUrl } from "@/lib/siteUrl";
import {
  playSumoSfx,
  readBgmEnabled,
  readSoundEnabled,
  subscribeBgmPref,
  subscribeSoundPref,
  writeBgmEnabled,
  writeSoundEnabled,
} from "@/lib/sumoAudio";
import { unlockSumoBgmFromUserGesture } from "@/lib/sumoBgm";
import type { ActionResult, MatchDetailDto, MyBeyaDto } from "@/lib/types";
import styles from "./MyBeyaPanel.module.css";

interface MyBeyaPanelProps {
  readonly initialData: MyBeyaDto;
  readonly siteOrigin: string;
  readonly pageToken?: string;
  readonly onRunSparring?: (payload: {
    readonly pageToken: string;
    readonly eastRikishiId: string;
    readonly westRikishiId: string;
  }) => Promise<ActionResult<MatchDetailDto>>;
  readonly lookupFailed?: boolean;
}

type BeyaTab = "defenses" | "rikishi" | "records";
type RikishiSort = "recent" | "streak" | "winrate";

function getServerAudioSnapshot(): boolean {
  return true;
}

export function MyBeyaPanel({
  initialData,
  siteOrigin,
  pageToken = "",
  onRunSparring,
  lookupFailed = false,
}: MyBeyaPanelProps) {
  const router = useRouter();
  const [tab, setTab] = useState<BeyaTab>(
    initialData.defenseLogs.length > 0 || initialData.unreadDefenses > 0 ? "defenses" : "rikishi",
  );
  const [sortBy, setSortBy] = useState<RikishiSort>("recent");
  const [slideDir, setSlideDir] = useState<"left" | "right" | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [qrTarget, setQrTarget] = useState<{ readonly id: string; readonly name: string } | null>(
    null,
  );

  // Self-sparring dialog state
  const [sparringOpen, setSparringOpen] = useState(false);
  const [sparEastId, setSparEastId] = useState(() => initialData.myRikishi[0]?.id ?? "");
  const [sparWestId, setSparWestId] = useState(
    () => initialData.myRikishi[1]?.id ?? initialData.myRikishi[0]?.id ?? "",
  );
  const [sparringBusy, setSparringBusy] = useState(false);
  const [sparringError, setSparringError] = useState<string | null>(null);

  const bgmEnabled = useSyncExternalStore(subscribeBgmPref, readBgmEnabled, getServerAudioSnapshot);
  const soundEnabled = useSyncExternalStore(
    subscribeSoundPref,
    readSoundEnabled,
    getServerAudioSnapshot,
  );

  const sortedRikishi = useMemo(() => {
    const list = [...initialData.myRikishi];
    if (sortBy === "streak") {
      list.sort((a, b) => b.bestStreak - a.bestStreak || b.wins - a.wins);
    } else if (sortBy === "winrate") {
      list.sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);
    }
    return list;
  }, [initialData.myRikishi, sortBy]);

  const unlockedKimarite = useMemo(
    () => new Set(initialData.kimariteDex),
    [initialData.kimariteDex],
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

  const handleToggleBgm = () => {
    const next = !bgmEnabled;
    writeBgmEnabled(next);
    if (next) {
      unlockSumoBgmFromUserGesture();
    }
    if (soundEnabled) {
      playSumoSfx("tick");
    }
  };

  const handleToggleSfx = () => {
    const next = !soundEnabled;
    writeSoundEnabled(next);
    if (next) {
      playSumoSfx("tick");
    }
  };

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

  const handleStartSparring = async () => {
    if (sparringBusy || !onRunSparring || !pageToken || !sparEastId || !sparWestId) {
      return;
    }
    setSparringBusy(true);
    setSparringError(null);
    playSumoSfx("taiko");
    notifyNavigationStart("スパーリング準備中…");
    try {
      const res = await onRunSparring({
        pageToken,
        eastRikishiId: sparEastId,
        westRikishiId: sparWestId,
      });
      if (!res.ok) {
        notifyNavigationEnd();
        setSparringError(res.error);
        setSparringBusy(false);
        return;
      }
      router.push(`/battle/${encodeURIComponent(res.data.id)}`);
    } catch {
      notifyNavigationEnd();
      setSparringError("通信エラーが発生しました。もう一度お試しください");
      setSparringBusy(false);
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

  const beyaTabs: readonly SegmentedTabItem<BeyaTab>[] = [
    {
      id: "defenses",
      label: `防衛 (${initialData.defenseLogs.length})`,
      domId: "beya-tab-defenses",
      controls: "beya-tabpanel",
    },
    {
      id: "rikishi",
      label: `自分の力士 (${initialData.myRikishi.length})`,
      domId: "beya-tab-rikishi",
      controls: "beya-tabpanel",
    },
    {
      id: "records",
      label: "金星・図鑑",
      domId: "beya-tab-records",
      controls: "beya-tabpanel",
    },
  ];

  const activeTabId = `beya-tab-${tab}`;
  const canSpar = Boolean(pageToken && onRunSparring && initialData.myRikishi.length > 0);
  const daily = initialData.dailyChallenge;

  return (
    <section className={styles.root} aria-label="マイ部屋と留守番防衛ログ">
      <div className={styles.topBar}>
        <Link href="/" prefetch={false} className={styles.navPill}>
          <ArrowLeftIcon size={15} />
          <span>戻る</span>
        </Link>
        <h1 className={styles.heading}>マイ部屋・留守番防衛</h1>
        <Link
          href="/draw?mode=streak"
          prefetch={false}
          className={`${styles.navPill} ${styles.navPillAccent}`}
        >
          <PencilIcon size={15} />
          <span>描く</span>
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
          {initialData.myRikishi.length}体 · 金星 {initialData.earnedKinboshi.length} · 図鑑{" "}
          {initialData.kimariteDex.length}/{ALL_KIMARITE.length}
        </div>
      </div>

      <SegmentedTabs
        items={beyaTabs}
        value={tab}
        onChange={(next, dir) => {
          playSumoSfx("tick");
          setSlideDir(dir);
          setTab(next);
        }}
        ariaLabel="マイ部屋カテゴリ"
      />

      <div
        key={tab}
        id="beya-tabpanel"
        role="tabpanel"
        aria-labelledby={activeTabId}
        className={`${styles.list} ${
          slideDir === "right"
            ? styles.slideFromRight
            : slideDir === "left"
              ? styles.slideFromLeft
              : ""
        }`}
      >
        {tab === "defenses" ? (
          initialData.defenseLogs.length === 0 ? (
            <div className={styles.emptyBox}>
              <span>
                まだ留守番防衛の記録はありません。力士を登録して挑戦状URLをシェアすると、他の親方が挑んできた結果がここに届きます！
              </span>
              <Link href="/draw?mode=streak" prefetch={false} className={styles.actionBtn}>
                <PencilIcon size={14} />
                <span>力士を描いて土俵入り</span>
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
                    {log.isKinboshi ? " · 金星献上" : ""}
                  </div>
                </div>
                <Link
                  href={`/battle/${encodeURIComponent(log.matchId)}`}
                  prefetch={false}
                  className={styles.actionBtn}
                >
                  <PlayIcon size={12} />
                  <span>リプレイ</span>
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
                <PencilIcon size={14} />
                <span>力士を描く</span>
              </Link>
            </div>
          ) : (
            <>
              <div className={styles.toolbarRow}>
                <fieldset className={styles.sortGroup} aria-label="力士の並び替え">
                  <button
                    type="button"
                    className={`${styles.sortChip} ${sortBy === "recent" ? styles.sortChipActive : ""}`}
                    onClick={() => setSortBy("recent")}
                    aria-pressed={sortBy === "recent"}
                    data-testid="beya-sort-recent"
                  >
                    新着
                  </button>
                  <button
                    type="button"
                    className={`${styles.sortChip} ${sortBy === "streak" ? styles.sortChipActive : ""}`}
                    onClick={() => setSortBy("streak")}
                    aria-pressed={sortBy === "streak"}
                    data-testid="beya-sort-streak"
                  >
                    連勝
                  </button>
                  <button
                    type="button"
                    className={`${styles.sortChip} ${sortBy === "winrate" ? styles.sortChipActive : ""}`}
                    onClick={() => setSortBy("winrate")}
                    aria-pressed={sortBy === "winrate"}
                    data-testid="beya-sort-winrate"
                  >
                    勝率
                  </button>
                </fieldset>
                {canSpar ? (
                  <button
                    type="button"
                    className={styles.sparTriggerBtn}
                    onClick={() => {
                      setSparringError(null);
                      setSparringOpen(true);
                    }}
                    data-testid="open-sparring-btn"
                  >
                    <SwordsIcon size={14} />
                    <span>スパーリング</span>
                  </button>
                ) : null}
              </div>

              {sortedRikishi.map((r) => (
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
                      <PencilIcon size={13} />
                      <span>改良して出陣</span>
                    </Link>
                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
                      onClick={() => setQrTarget({ id: r.id, name: r.name })}
                      aria-label={`${r.name}の挑戦状QRを表示`}
                      data-testid="beya-qr-btn"
                    >
                      <QrIcon size={13} />
                      <span>挑戦QR</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.actionBtnSecondary}`}
                      onClick={() => handleCopyChallenge(r.id, r.name)}
                      aria-label={`${r.name}の挑戦状URLをコピー`}
                    >
                      <LinkIcon size={13} />
                      <span>URLコピー</span>
                    </button>
                  </div>
                </article>
              ))}
            </>
          )
        ) : null}

        {tab === "records" ? (
          <>
            <article
              className={`${styles.dailyCard} ${daily.completed ? styles.dailyCardDone : ""}`}
              data-testid="daily-challenge-card"
            >
              <div className={styles.dailyHead}>
                <span className={styles.classPill}>今日のお題 · {daily.dateKeyJst}</span>
                <span className={daily.completed ? styles.dailyDonePill : styles.dailyProgText}>
                  {daily.completed ? <CheckIcon size={13} /> : null}
                  <span>{daily.progressText}</span>
                </span>
              </div>
              <div className={styles.dailyTitle}>{daily.title}</div>
              <div className={styles.dailyDesc}>{daily.description}</div>
              {!daily.completed ? (
                <Link href={daily.drawHref} prefetch={false} className={styles.actionBtn}>
                  <PencilIcon size={13} />
                  <span>お題に挑む</span>
                </Link>
              ) : null}
            </article>

            <article className={styles.dexCard} data-testid="kimarite-dex-card">
              <div className={styles.sectionHead}>
                <span>決まり手図鑑</span>
                <strong>
                  {initialData.kimariteDex.length} / {ALL_KIMARITE.length}
                </strong>
              </div>
              <div className={styles.dexGrid}>
                {ALL_KIMARITE.map((k) => {
                  const earned = unlockedKimarite.has(k);
                  return (
                    <span
                      key={k}
                      className={`${styles.dexStamp} ${earned ? styles.dexStampEarned : ""}`}
                    >
                      {earned ? <CheckIcon size={12} /> : null}
                      <span>{k}</span>
                    </span>
                  );
                })}
              </div>
            </article>

            <div className={styles.subSectionTitle}>
              直近の自分の取組 ({initialData.recentBattles.length})
            </div>
            {initialData.recentBattles.length === 0 ? (
              <div className={styles.emptyBox}>
                <span>まだ取組の履歴がありません。描いて土俵入りしてみよう！</span>
              </div>
            ) : (
              initialData.recentBattles.map((b) => (
                <article key={b.matchId} className={styles.rowCard} data-testid="recent-battle-row">
                  <div className={styles.info}>
                    <div className={styles.titleLine}>
                      <span
                        className={
                          b.mode === "sparring"
                            ? styles.classPill
                            : b.won
                              ? styles.winPill
                              : styles.losePill
                        }
                      >
                        {b.mode === "sparring" ? "スパー" : b.won ? "勝利" : "惜敗"}
                      </span>
                      <span className={styles.name}>
                        {b.eastName} vs {b.westName}
                      </span>
                    </div>
                    <div className={styles.meta}>
                      決まり手「{b.kimarite}」 · {(b.durationMs / 1000).toFixed(1)}秒
                      {b.isKinboshi ? " · 金星！" : ""}
                    </div>
                  </div>
                  <Link
                    href={`/battle/${encodeURIComponent(b.matchId)}`}
                    prefetch={false}
                    className={styles.actionBtn}
                  >
                    <PlayIcon size={12} />
                    <span>観る</span>
                  </Link>
                </article>
              ))
            )}

            <div className={styles.subSectionTitle}>
              獲得金星 ({initialData.earnedKinboshi.length})
            </div>
            {initialData.earnedKinboshi.length === 0 ? (
              <div className={styles.emptyBox}>
                <span>
                  まだ金星を獲得していません。無敗の横綱を全国先着1名で倒すとここに永久記録されます！
                </span>
                <Link href="/yokozuna" prefetch={false} className={styles.actionBtn}>
                  <span>横綱を見る</span>
                </Link>
              </div>
            ) : (
              initialData.earnedKinboshi.map((k) => (
                <article key={k.matchId} className={styles.rowCard}>
                  <div className={styles.info}>
                    <div className={styles.titleLine}>
                      <span className={styles.winPill}>
                        <StarIcon size={12} />
                        <span>金星</span>
                      </span>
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
                    <PlayIcon size={12} />
                    <span>リプレイ</span>
                  </Link>
                </article>
              ))
            )}
          </>
        ) : null}
      </div>

      {statusMsg ? (
        <output className={styles.statusToast} aria-live="polite" data-testid="beya-status-toast">
          {statusMsg}
        </output>
      ) : null}

      <div className={styles.audioRow} aria-label="BGMと効果音の個別設定">
        <span className={styles.audioTitle}>音設定</span>
        <div className={styles.audioBtns}>
          <button
            type="button"
            className={`${styles.audioToggleBtn} ${bgmEnabled ? styles.audioToggleActive : ""}`}
            onClick={handleToggleBgm}
            aria-pressed={bgmEnabled}
            data-testid="beya-bgm-toggle"
          >
            {bgmEnabled ? <SoundOnIcon size={14} /> : <SoundOffIcon size={14} />}
            <span>BGM {bgmEnabled ? "ON" : "OFF"}</span>
          </button>
          <button
            type="button"
            className={`${styles.audioToggleBtn} ${soundEnabled ? styles.audioToggleActive : ""}`}
            onClick={handleToggleSfx}
            aria-pressed={soundEnabled}
            data-testid="beya-sfx-toggle"
          >
            {soundEnabled ? <SoundOnIcon size={14} /> : <SoundOffIcon size={14} />}
            <span>効果音 {soundEnabled ? "ON" : "OFF"}</span>
          </button>
        </div>
      </div>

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

      <SumoDialog
        open={sparringOpen}
        title="部屋内スパーリング"
        onClose={() => {
          if (!sparringBusy) {
            setSparringOpen(false);
          }
        }}
      >
        <div className={styles.sparForm}>
          <p className={styles.sparHint}>
            自分の力士同士を戦わせて強さや相性をテストできます（公式戦績・連勝には影響しません）。
          </p>
          <label className={styles.sparLabel} htmlFor="spar-east-select">
            東の力士（左から突進）
          </label>
          <select
            id="spar-east-select"
            className={styles.sparSelect}
            value={sparEastId}
            onChange={(e) => setSparEastId(e.target.value)}
            data-testid="spar-east-select"
          >
            {initialData.myRikishi.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}（{WEIGHT_CLASS_META[r.weightClass].shortLabel}・{r.inkPercent.toFixed(0)}
                %）
              </option>
            ))}
          </select>

          <label className={styles.sparLabel} htmlFor="spar-west-select">
            西の力士（右から迎え撃つ）
          </label>
          <select
            id="spar-west-select"
            className={styles.sparSelect}
            value={sparWestId}
            onChange={(e) => setSparWestId(e.target.value)}
            data-testid="spar-west-select"
          >
            {initialData.myRikishi.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}（{WEIGHT_CLASS_META[r.weightClass].shortLabel}・{r.inkPercent.toFixed(0)}
                %）
              </option>
            ))}
          </select>

          {sparringError ? (
            <div className={styles.sparError} role="alert">
              {sparringError}
            </div>
          ) : null}

          <button
            type="button"
            className={styles.sparSubmitBtn}
            onClick={handleStartSparring}
            disabled={sparringBusy || !sparEastId || !sparWestId}
            data-testid="start-sparring-btn"
          >
            <SwordsIcon size={16} />
            <span>{sparringBusy ? "取組準備中…" : "スパーリング開始！"}</span>
          </button>
        </div>
      </SumoDialog>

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
