"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
import {
  type CheerParticle,
  interpolateReplayFrame,
  renderBattleStageFrame,
} from "@/lib/battleStageCanvas";
import { BRAND_DOWNLOAD_PREFIX, BRAND_HASHTAGS, formatBrandHashtagText } from "@/lib/brand";
import { triggerBlobDownload } from "@/lib/browserDownload";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { buildSumoShareText, renderResultCardPng } from "@/lib/resultCard";
import { buildChallengeUrl, buildXShareIntentUrl } from "@/lib/siteUrl";
import { playSumoSfx } from "@/lib/sumoAudio";
import { type SumoBgmTrackId, useSumoBgm } from "@/lib/sumoBgm";
import type { ActionResult, BattlePhase, MatchDetailDto } from "@/lib/types";
import styles from "./BattleArena.module.css";

interface BattleArenaProps {
  readonly match: MatchDetailDto;
  readonly canContinueStreak: boolean;
  readonly canRedrawEast: boolean;
  readonly pageToken: string;
  readonly siteOrigin: string;
  readonly onNextStreak: (payload: {
    readonly pageToken: string;
    readonly currentMatchId: string;
    readonly rikishiId: string;
    readonly lastOpponentId: string;
  }) => Promise<ActionResult<MatchDetailDto>>;
}

interface InternalCheer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  rotation: number;
  vr: number;
  life: number;
}

const CHEER_COLORS = ["#c62828", "#b58900", "#1a5dc9", "#512da8", "#1f1916"] as const;
const SLOWMO_WINDOW_MS = 800;
const SLOWMO_RATE = 0.34;
const CUTIN_HOLD_MS = 900;
const REPLAY_CLIP_MS = 3000;
const REPLAY_RATE = 0.62;
const REPLAY_STAMP_HOLD_MS = 1100;

function openXIntentSafely(url: string): boolean {
  try {
    return window.open(url, "_blank", "noopener,noreferrer") !== null;
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function BattleArena({
  match,
  canContinueStreak,
  canRedrawEast,
  pageToken,
  siteOrigin,
  onNextStreak,
}: BattleArenaProps) {
  const router = useRouter();
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const endMs = useMemo(() => {
    const frames = match.replay.frames;
    return frames.length > 0 ? frames[frames.length - 1]![0] : Math.max(1000, match.durationMs);
  }, [match.replay.frames, match.durationMs]);

  const [viewMode, setViewMode] = useState<"playing" | "result">("playing");
  const [replayPaused, setReplayPaused] = useState(false);
  const [clockSec, setClockSec] = useState("0.0");
  const [activePhase, setActivePhase] = useState<BattlePhase>(1);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingGif, setExportingGif] = useState(false);
  const [sharingX, setSharingX] = useState(false);
  const [nextLoading, setNextLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const bgmTrack: SumoBgmTrackId | null = useMemo(() => {
    if (viewMode === "playing") {
      if (activePhase === 1) return "battle_1";
      if (activePhase === 2) return "battle_2";
      return "battle_3";
    }
    return match.winnerSide === "east" && !replayPaused ? "victory" : null;
  }, [viewMode, activePhase, match.winnerSide, replayPaused]);
  useSumoBgm(bgmTrack);

  // Refs decoupled from React state so mobile URL-bar/orientation resizes never reset playback
  const stageDimsRef = useRef({ width: 320, height: 240 });
  const repaintStaticRef = useRef<(() => void) | null>(null);
  const cheersRef = useRef<InternalCheer[]>([]);
  const lastClashAudioMsRef = useRef(-1000);
  const cutinPlayedRef = useRef(false);
  const clockBucketRef = useRef(-1);
  const phaseRef = useRef<BattlePhase>(1);
  const cachedCardPngRef = useRef<Blob | null>(null);

  const challengeUrl = useMemo(
    () => buildChallengeUrl(match.east.id, siteOrigin),
    [match.east.id, siteOrigin],
  );
  const shareText = useMemo(() => buildSumoShareText(match), [match]);
  const xIntentUrl = useMemo(
    () =>
      buildXShareIntentUrl({
        text: shareText,
        url: challengeUrl,
        hashtags: BRAND_HASHTAGS,
      }),
    [shareText, challengeUrl],
  );

  // Pre-render 1280x720 result card PNG (with embedded challenge QR) once S6 result appears
  useEffect(() => {
    if (viewMode !== "result" || cachedCardPngRef.current) {
      return;
    }
    let cancelled = false;
    void renderResultCardPng(match, challengeUrl).then((blob) => {
      if (!cancelled && blob) {
        cachedCardPngRef.current = blob;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [viewMode, match, challengeUrl]);

  // Measure responsive stage canvas into ref (never restarts rAF playback on viewport resize)
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) {
      return;
    }
    const syncDims = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(140, Math.floor(rect.height));
      if (stageDimsRef.current.width === w && stageDimsRef.current.height === h) {
        return;
      }
      stageDimsRef.current = { width: w, height: h };
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      repaintStaticRef.current?.();
    };
    syncDims();
    const observer = new ResizeObserver(syncDims);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const announceStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
  }, []);

  // Main 60fps Canvas playback loop (S5 live bout -> S6 3-second slow-mo finish loop)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const reducedMotion = prefersReducedMotion();
    const drawFrame = (
      tMs: number,
      kimariteStamp: { readonly progress: number } | null,
      dtSec: number,
    ) => {
      const { width, height } = stageDimsRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      // Advance optional cheer confetti
      const nextCheers: InternalCheer[] = [];
      const renderCheers: CheerParticle[] = [];
      for (const p of cheersRef.current) {
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vy += 260 * dtSec;
        p.rotation += p.vr * dtSec;
        p.life -= dtSec;
        if (p.life > 0) {
          nextCheers.push(p);
          renderCheers.push({
            x: p.x,
            y: p.y,
            color: p.color,
            size: p.size,
            alpha: Math.min(1, p.life * 1.4),
            rotation: p.rotation,
          });
        }
      }
      cheersRef.current = nextCheers;

      const interp = interpolateReplayFrame(match.replay.frames, tMs);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderBattleStageFrame(ctx, width, height, {
        match,
        frame: interp,
        reducedMotion,
        cheers: renderCheers,
        kimariteStamp: kimariteStamp
          ? {
              kimarite: match.kimarite,
              winnerSide: match.winnerSide,
              isKinboshi: match.isKinboshi,
              progress: kimariteStamp.progress,
            }
          : null,
      });

      const tenthBucket = Math.floor(interp.tMs / 100);
      if (tenthBucket !== clockBucketRef.current) {
        clockBucketRef.current = tenthBucket;
        setClockSec((interp.tMs / 1000).toFixed(1));
      }
      if (interp.phase !== phaseRef.current) {
        phaseRef.current = interp.phase;
        setActivePhase(interp.phase);
      }
      return interp;
    };

    // Static final render when S6 replay is paused
    if (viewMode === "result" && replayPaused) {
      const paintStatic = () => {
        drawFrame(endMs, { progress: 1 }, 0);
      };
      repaintStaticRef.current = paintStatic;
      paintStatic();
      return () => {
        repaintStaticRef.current = null;
      };
    }

    repaintStaticRef.current = null;
    let rafId: number | null = null;
    let lastNow = performance.now();
    let simMs = viewMode === "playing" ? 0 : Math.max(0, endMs - REPLAY_CLIP_MS);
    let cutinElapsedMs = 0;
    let pausedForHidden = document.hidden;

    if (viewMode === "playing") {
      cutinPlayedRef.current = false;
      lastClashAudioMsRef.current = -1000;
      playSumoSfx("hyoshigi");
    }

    const tick = (now: number) => {
      if (pausedForHidden) {
        rafId = null;
        return;
      }
      const rawDtMs = Math.min(50, Math.max(0, now - lastNow));
      lastNow = now;
      const dtSec = rawDtMs / 1000;

      if (viewMode === "playing") {
        if (simMs < endMs) {
          const inSlowmo = !reducedMotion && endMs - simMs <= SLOWMO_WINDOW_MS;
          const speed = reducedMotion ? 1.5 : inSlowmo ? SLOWMO_RATE : 1.0;
          simMs = Math.min(endMs, simMs + rawDtMs * speed);
          const interp = drawFrame(simMs, null, dtSec);
          if (interp.impact > 0.35 && now - lastClashAudioMsRef.current >= 260) {
            lastClashAudioMsRef.current = now;
            playSumoSfx("clash");
          }
        } else {
          if (!cutinPlayedRef.current) {
            cutinPlayedRef.current = true;
            playSumoSfx("taiko");
            if (match.isKinboshi) {
              playSumoSfx("kinboshi");
            } else if (match.winnerSide === "east") {
              playSumoSfx("win");
            } else {
              playSumoSfx("lose");
            }
          }
          cutinElapsedMs += rawDtMs;
          const progress = Math.min(1, cutinElapsedMs / 420);
          drawFrame(endMs, { progress }, dtSec);
          if (cutinElapsedMs >= CUTIN_HOLD_MS) {
            // Respect prefers-reduced-motion by starting S6 replay paused (user can opt in via 再生)
            if (reducedMotion) {
              setReplayPaused(true);
            }
            setViewMode("result");
            return;
          }
        }
      } else {
        // S6 looping 3-second slow-motion finish highlight
        const clipStart = Math.max(0, endMs - REPLAY_CLIP_MS);
        if (simMs < endMs) {
          simMs = Math.min(endMs, simMs + rawDtMs * REPLAY_RATE);
          drawFrame(simMs, null, dtSec);
        } else {
          cutinElapsedMs += rawDtMs;
          drawFrame(endMs, { progress: Math.min(1, cutinElapsedMs / 350) }, dtSec);
          if (cutinElapsedMs >= REPLAY_STAMP_HOLD_MS) {
            simMs = clipStart;
            cutinElapsedMs = 0;
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        pausedForHidden = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (pausedForHidden) {
        pausedForHidden = false;
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    if (!pausedForHidden) {
      rafId = requestAnimationFrame(tick);
    } else {
      drawFrame(simMs, viewMode === "result" ? { progress: 1 } : null, 0);
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [match, endMs, viewMode, replayPaused]);

  const handleCheer = () => {
    playSumoSfx("tick");
    if (prefersReducedMotion()) {
      announceStatus("どすこい！力士に応援が届きました");
      return;
    }
    const { stageWidth, dohyoY } = match.replay;
    const burst: InternalCheer[] = [];
    for (let i = 0; i < 12; i += 1) {
      const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const speed = 130 + Math.random() * 140;
      burst.push({
        x: stageWidth * (0.25 + Math.random() * 0.5),
        y: dohyoY - 30,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: CHEER_COLORS[i % CHEER_COLORS.length]!,
        size: 6 + Math.random() * 6,
        rotation: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 10,
        life: 0.9 + Math.random() * 0.5,
      });
    }
    cheersRef.current = [...cheersRef.current.slice(-36), ...burst];
  };

  const handleSkipToResult = () => {
    playSumoSfx(match.isKinboshi ? "kinboshi" : match.winnerSide === "east" ? "win" : "lose");
    setClockSec((endMs / 1000).toFixed(1));
    if (prefersReducedMotion()) {
      setReplayPaused(true);
    }
    setViewMode("result");
  };

  const handleReplayFull = () => {
    setStatusMsg(null);
    setReplayPaused(false);
    setViewMode("playing");
  };

  const handleExportGif = async () => {
    if (exportingGif) {
      return;
    }
    setExportingGif(true);
    announceStatus("決定的瞬間GIFを作成中…");
    try {
      const { renderMatchHighlightGif } = await import("@/lib/gifEncoder");
      const blob = renderMatchHighlightGif(match);
      if (!blob || blob.size === 0) {
        announceStatus("GIFの書き出しに失敗しました");
        return;
      }
      triggerBlobDownload(blob, `${BRAND_DOWNLOAD_PREFIX}-${match.id}.gif`);
      const kb = Math.max(1, Math.round(blob.size / 1024));
      announceStatus(`決定的瞬間GIFを保存しました（${kb}KB）`);
    } catch {
      announceStatus("GIFの書き出しに失敗しました。もう一度お試しください");
    } finally {
      setExportingGif(false);
    }
  };

  const handleShareX = async () => {
    if (sharingX) {
      return;
    }
    setSharingX(true);
    try {
      const pngBlob = cachedCardPngRef.current ?? (await renderResultCardPng(match, challengeUrl));
      if (pngBlob) {
        cachedCardPngRef.current = pngBlob;
      }

      if (pngBlob && typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const pngFile = new File([pngBlob], `${BRAND_DOWNLOAD_PREFIX}-${match.id}.png`, {
          type: "image/png",
        });
        const canShareFiles =
          typeof navigator.canShare === "function" && navigator.canShare({ files: [pngFile] });
        if (canShareFiles) {
          try {
            await navigator.share({
              files: [pngFile],
              text: `${shareText} ${formatBrandHashtagText()}`,
              url: challengeUrl,
            });
            announceStatus("共有シートを開きました");
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
              announceStatus("共有をキャンセルしました");
              return;
            }
          }
        }
      }

      if (pngBlob) {
        triggerBlobDownload(pngBlob, `${BRAND_DOWNLOAD_PREFIX}-card-${match.id}.png`);
      }
      const opened = openXIntentSafely(xIntentUrl);
      if (opened) {
        announceStatus("リザルト画像保存＆X投稿画面を開きました");
      } else {
        announceStatus("リザルト画像を保存しました（X投稿画面を開いて添付できます）");
      }
    } catch {
      const opened = openXIntentSafely(xIntentUrl);
      announceStatus(
        opened
          ? "X投稿画面を開きました"
          : "ポップアップがブロックされました。挑戦状URLをコピーして共有してください",
      );
    } finally {
      setSharingX(false);
    }
  };

  const handleCopyChallenge = async () => {
    try {
      await navigator.clipboard.writeText(challengeUrl);
      playSumoSfx("tick");
      announceStatus("挑戦状URLをコピーしました！SNSに貼って勝負を挑もう");
    } catch {
      announceStatus(`挑戦状URL: ${challengeUrl}`);
    }
  };

  const handleNextStreak = async () => {
    if (nextLoading || !canContinueStreak || !pageToken) {
      return;
    }
    setNextLoading(true);
    announceStatus("次の対戦相手を探しています…");
    playSumoSfx("taiko");
    try {
      const res = await onNextStreak({
        pageToken,
        currentMatchId: match.id,
        rikishiId: match.east.id,
        lastOpponentId: match.west.id,
      });
      if (!res.ok) {
        announceStatus(res.error);
        setNextLoading(false);
        return;
      }
      router.push(`/battle/${encodeURIComponent(res.data.id)}`);
    } catch {
      announceStatus("通信エラーが発生しました。もう一度お試しください");
      setNextLoading(false);
    }
  };

  const eastWon = match.winnerSide === "east";
  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  const baseRetryHref =
    match.mode === "yokozuna"
      ? `/draw?mode=yokozuna&class=${match.weightClass}`
      : match.mode === "challenge"
        ? `/draw?mode=challenge&target=${encodeURIComponent(match.west.id)}`
        : "/draw?mode=streak";
  const retryHref = canRedrawEast
    ? `${baseRetryHref}&base=${encodeURIComponent(match.east.id)}`
    : baseRetryHref;

  return (
    <section className={styles.root} aria-label="オート取組と結果">
      {viewMode === "playing" ? (
        <h1 className={styles.srOnly}>
          {match.east.name} 対 {match.west.name} の取組
        </h1>
      ) : null}

      <div className={styles.hud}>
        <div className={styles.versusRow}>
          <div className={styles.sideEast}>
            <span className={styles.sideTagEast} aria-hidden="true">
              東
            </span>
            <span className={styles.fighterName} data-testid="battle-east-name">
              {match.east.name}
            </span>
          </div>
          <span className={styles.clockPill} data-testid="battle-clock">
            {clockSec}s
          </span>
          <div className={styles.sideWest}>
            <span className={styles.fighterName} data-testid="battle-west-name">
              {match.west.name}
            </span>
            <span className={styles.sideTagWest} aria-hidden="true">
              西
            </span>
          </div>
        </div>
        <div className={styles.phaseRow} aria-label="取組フェーズ">
          <span
            className={`${styles.phaseChip} ${activePhase === 1 ? styles.phaseChipActive : ""}`}
          >
            立ち合い(0-5s)
          </span>
          <span
            className={`${styles.phaseChip} ${activePhase === 2 ? styles.phaseChipActive : ""}`}
          >
            組み合い(5-10s)
          </span>
          <span
            className={`${styles.phaseChip} ${activePhase === 3 ? styles.phaseChipSudden : ""}`}
          >
            サドンデス(10s~)
          </span>
        </div>
      </div>

      <div ref={stageWrapRef} className={styles.stageWrap}>
        <canvas
          ref={canvasRef}
          className={styles.stageCanvas}
          data-testid="battle-stage-canvas"
          aria-label={`${match.east.name} 対 ${match.west.name} の取組土俵`}
        />
        {viewMode === "result" ? (
          <div className={styles.stageOverlayTop}>
            <button
              type="button"
              className={styles.stageBtn}
              onClick={() => setReplayPaused((p) => !p)}
              aria-pressed={replayPaused}
            >
              {replayPaused ? "再生" : "停止"}
            </button>
            <button type="button" className={styles.stageBtn} onClick={handleReplayFull}>
              最初から
            </button>
          </div>
        ) : null}
        {statusMsg ? (
          <output className={styles.toastBar} aria-live="polite" data-testid="battle-status-toast">
            {statusMsg}
          </output>
        ) : null}
      </div>

      {viewMode === "playing" ? (
        <div className={styles.liveControls}>
          <button
            type="button"
            className={styles.cheerBtn}
            onClick={handleCheer}
            data-testid="cheer-btn"
          >
            どすこい！応援
          </button>
          <button
            type="button"
            className={styles.skipBtn}
            onClick={handleSkipToResult}
            data-testid="skip-battle-btn"
          >
            結果を見る
          </button>
        </div>
      ) : (
        <>
          <div
            className={`${styles.resultBanner} ${
              match.isKinboshi ? styles.resultBannerKinboshi : ""
            }`}
          >
            <h1
              className={`${styles.outcomeTitle} ${eastWon ? "" : styles.outcomeTitleLose}`}
              data-testid="battle-kimarite"
            >
              {match.isKinboshi
                ? "★ 金星獲得！歴史に永久刻印 ★"
                : eastWon
                  ? `東・${match.east.name} の勝ち！${match.east.currentStreak > 1 ? `（${match.east.currentStreak}連勝）` : ""}`
                  : `西・${match.west.name} の勝ち！`}
            </h1>
            <p className={styles.kimariteLine}>
              {classLabel} · 決まり手「{match.kimarite}」（{(match.durationMs / 1000).toFixed(1)}
              秒）
            </p>
          </div>

          <div className={styles.shareRow}>
            <button
              type="button"
              className={`${styles.shareBtn} ${styles.shareBtnX}`}
              onClick={handleShareX}
              disabled={sharingX}
              data-testid="share-x-btn"
              data-share-url={xIntentUrl}
            >
              {sharingX ? "準備中…" : "Xで共有"}
            </button>
            <button
              type="button"
              className={styles.shareBtn}
              onClick={handleExportGif}
              disabled={exportingGif}
              data-testid="export-gif-btn"
            >
              {exportingGif ? "生成中…" : "GIF保存"}
            </button>
            <button
              type="button"
              className={styles.shareBtn}
              onClick={() => setQrOpen(true)}
              data-testid="open-qr-btn"
            >
              挑戦QR
            </button>
            <button
              type="button"
              className={styles.shareBtn}
              onClick={handleCopyChallenge}
              data-testid="copy-challenge-btn"
            >
              URLコピー
            </button>
          </div>

          {canContinueStreak ? (
            <button
              type="button"
              className={styles.primaryCta}
              onClick={handleNextStreak}
              disabled={nextLoading}
              data-testid="next-streak-btn"
            >
              <span>{nextLoading ? "次の相手を呼出中…" : "次の相手へ（連戦チャレンジ！）"}</span>
              <span className={styles.primaryCtaSub}>
                現在 {match.east.currentStreak}連勝中 · このまま防衛記録を伸ばせ！
              </span>
            </button>
          ) : (
            <Link
              href={retryHref}
              prefetch={false}
              className={styles.primaryCta}
              data-testid="revenge-redraw-cta"
            >
              <span>{canRedrawEast ? "今の絵を微調整してリベンジ！" : "描き直してリベンジ！"}</span>
              <span className={styles.primaryCtaSub}>
                {canRedrawEast
                  ? "前の形を引き継いで重心・赤ゴム・青氷を改良"
                  : "重心や赤ゴム・青氷インクで攻略しよう"}
              </span>
            </Link>
          )}

          <div className={styles.subRow}>
            <Link href="/draw?mode=streak" prefetch={false} className={styles.subLink}>
              新しい力士を描く
            </Link>
            <Link href="/" prefetch={false} className={styles.subLink}>
              番付トップへ
            </Link>
          </div>

          <ChallengeQrDialog
            open={qrOpen}
            rikishiName={match.east.name}
            rikishiId={match.east.id}
            challengeUrl={challengeUrl}
            onClose={() => setQrOpen(false)}
          />
        </>
      )}
    </section>
  );
}
