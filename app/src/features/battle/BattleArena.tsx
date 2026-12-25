"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
import {
  BoltIcon,
  ChartIcon,
  CrownIcon,
  LinkIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  QrIcon,
  ReplayIcon,
  ScrollIcon,
  StarIcon,
  SwordsIcon,
  TaikoIcon,
} from "@/components/EzumoIcons";
import { SumoDialog } from "@/components/SumoDialog";
import { analyzeBattleOutcome } from "@/lib/battleAnalysis";
import {
  type BattleCallout,
  type BattleOpeningBanner,
  type BattleParticle,
  type BattleParticleKind,
  type FighterTrailPose,
  interpolateReplayFrame,
  renderBattleStageFrame,
  type ShockwaveRing,
} from "@/lib/battleStageCanvas";
import { BRAND_DOWNLOAD_PREFIX, BRAND_HASHTAGS, formatBrandHashtagText } from "@/lib/brand";
import { triggerBlobDownload } from "@/lib/browserDownload";
import { triggerSumoHaptic } from "@/lib/haptics";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { notifyNavigationEnd, notifyNavigationStart } from "@/lib/navigationEvents";
import { buildSumoShareText, renderResultCardPng } from "@/lib/resultCard";
import { buildChallengeUrl, buildMatchUrl, buildXShareIntentUrl } from "@/lib/siteUrl";
import { playSumoSfx } from "@/lib/sumoAudio";
import { type SumoBgmTrackId, useSumoBgm } from "@/lib/sumoBgm";
import type { ActionResult, BattlePhase, InkStroke, MatchDetailDto } from "@/lib/types";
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

interface InternalParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  rotation: number;
  vr: number;
  life: number;
  maxLife: number;
  kind: BattleParticleKind;
}

interface InternalShockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface InternalCallout {
  text: string;
  x: number;
  y: number;
  vy: number;
  color: string;
  rotation: number;
  life: number;
  maxLife: number;
}

type ReplaySpeedRate = 0.5 | 1 | 2;

const ZABUTON_COLORS = ["#c9312b", "#d59d29", "#1a5dc9", "#5c3b8c", "#2b231d"] as const;
const HEAVY_CALLOUTS = ["ドゴォン！", "バチィン！", "ズシャッ！", "どすこい！"] as const;
const CHEER_CALLOUTS = ["どすこい！", "よいしょ！", "のこった！", "はっけよい！"] as const;

const INTRO_HAKKEYOI_MS = 380;
const INTRO_NOKOTTA_MS = 740;
const SLOWMO_WINDOW_MS = 860;
const SLOWMO_RATE = 0.32;
const CUTIN_HOLD_MS = 920;
const REPLAY_CLIP_MS = 3000;
const REPLAY_STAMP_HOLD_MS = 1100;

function openXIntentSafely(url: string): boolean {
  try {
    return window.open(url, "_blank", "noopener,noreferrer") !== null;
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function detectInkProfile(strokes: readonly InkStroke[]): {
  readonly hasRed: boolean;
  readonly hasBlue: boolean;
} {
  let redPts = 0;
  let bluePts = 0;
  let totalPts = 0;
  for (const s of strokes) {
    const count = s.pts.length;
    totalPts += count;
    if (s.mat === "red") redPts += count;
    if (s.mat === "blue") bluePts += count;
  }
  const denom = Math.max(1, totalPts);
  return {
    hasRed: redPts / denom >= 0.22,
    hasBlue: bluePts / denom >= 0.22,
  };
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

  const inkTraits = useMemo(() => {
    const east = detectInkProfile(match.east.strokes);
    const west = detectInkProfile(match.west.strokes);
    return {
      hasRed: east.hasRed || west.hasRed,
      hasBlue: east.hasBlue || west.hasBlue,
    };
  }, [match.east.strokes, match.west.strokes]);

  const insight = useMemo(() => analyzeBattleOutcome(match), [match]);

  const [viewMode, setViewMode] = useState<"playing" | "result">("playing");
  const [replayPaused, setReplayPaused] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeedRate>(0.5);
  const [scrubMs, setScrubMs] = useState(0);
  const [clockSec, setClockSec] = useState("0.0");
  const [activePhase, setActivePhase] = useState<BattlePhase>(1);
  const [cheerCombo, setCheerCombo] = useState(0);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingGif, setExportingGif] = useState(false);
  const [sharingX, setSharingX] = useState(false);
  const [nextLoading, setNextLoading] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);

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
  const repaintAtMsRef = useRef<((targetMs: number) => void) | null>(null);
  const stopLoopRef = useRef<(() => void) | null>(null);
  const hasManualScrubRef = useRef(false);
  const replaySpeedRef = useRef<ReplaySpeedRate>(0.5);
  const scrubMsRef = useRef(0);
  const particlesRef = useRef<InternalParticle[]>([]);
  const shockwavesRef = useRef<InternalShockwave[]>([]);
  const calloutsRef = useRef<InternalCallout[]>([]);
  const eastTrailsRef = useRef<FighterTrailPose[]>([]);
  const westTrailsRef = useRef<FighterTrailPose[]>([]);

  // Live kinetic VFX refs
  const shakeEnergyRef = useRef(0);
  const flashAlphaRef = useRef(0);
  const speedLinesRef = useRef(0);
  const cameraZoomRef = useRef(1);
  const cameraFocusXRef = useRef(match.replay.stageWidth / 2);
  const cameraFocusYRef = useRef(match.replay.stageHeight / 2);
  const tontonOffsetRef = useRef(0);
  const hitStopMsRef = useRef(0);
  const lastClashAudioMsRef = useRef(-1000);
  const lastVfxBurstWallMsRef = useRef(-1000);
  const lastBurstSimMsRef = useRef(-1000);
  const lastEdgeWarnMsRef = useRef(-1000);
  const calloutSeqRef = useRef(0);
  const cutinPlayedRef = useRef(false);
  const clockBucketRef = useRef(-1);
  const phaseRef = useRef<BattlePhase>(1);
  const cachedCardPngRef = useRef<Blob | null>(null);

  const challengeUrl = useMemo(
    () => buildChallengeUrl(match.east.id, siteOrigin),
    [match.east.id, siteOrigin],
  );
  const matchUrl = useMemo(() => buildMatchUrl(match.id, siteOrigin), [match.id, siteOrigin]);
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

  const spawnZabutonShower = useCallback(
    (count: number, focusX?: number) => {
      const { stageWidth, dohyoY } = match.replay;
      const burst: InternalParticle[] = [];
      for (let i = 0; i < count; i += 1) {
        const angle = -Math.PI * 0.16 - Math.random() * Math.PI * 0.68;
        const speed = 135 + Math.random() * 165;
        const maxLife = 0.85 + Math.random() * 0.55;
        burst.push({
          x: focusX ?? stageWidth * (0.2 + Math.random() * 0.6),
          y: dohyoY - 22 - Math.random() * 24,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: ZABUTON_COLORS[i % ZABUTON_COLORS.length]!,
          size: 8 + Math.random() * 6,
          rotation: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 11,
          life: maxLife,
          maxLife,
          kind: "zabuton",
        });
      }
      particlesRef.current = [...particlesRef.current.slice(-64), ...burst];
    },
    [match.replay],
  );

  // Main 60fps Canvas playback loop (S5 live bout with full Battle A VFX -> S6 finish loop)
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
    const { stageWidth, stageHeight, dohyoY, dohyoHalfWidth } = match.replay;
    const dohyoLeft = stageWidth / 2 - dohyoHalfWidth;
    const dohyoRight = stageWidth / 2 + dohyoHalfWidth;

    const emitCollisionBurst = (
      cx: number,
      cy: number,
      impact: number,
      now: number,
      simMs: number,
      allowAudio: boolean,
    ) => {
      const heavy = impact >= 0.68;
      if (allowAudio && now - lastClashAudioMsRef.current >= 210) {
        lastClashAudioMsRef.current = now;
        if (heavy) {
          triggerSumoHaptic("heavyClash");
        }
        if (inkTraits.hasRed && heavy) {
          playSumoSfx("rubberBoing");
        } else if (inkTraits.hasBlue && !heavy && Math.random() < 0.5) {
          playSumoSfx("iceSlide");
        } else if (heavy) {
          playSumoSfx("heavyClash");
        } else {
          playSumoSfx("clash");
        }
      }

      if (reducedMotion) {
        return;
      }

      // Deduplicate 30fps replay keyframes so slow-mo (0.32x) & replay (0.62x) never fire hit-stop/VFX repeatedly
      if (
        now - lastVfxBurstWallMsRef.current < 160 ||
        Math.abs(simMs - lastBurstSimMsRef.current) < 48
      ) {
        return;
      }
      lastVfxBurstWallMsRef.current = now;
      lastBurstSimMsRef.current = simMs;

      shakeEnergyRef.current = Math.min(13, Math.max(shakeEnergyRef.current, impact * 10.5));
      if (heavy) {
        flashAlphaRef.current = Math.max(flashAlphaRef.current, 0.24 + impact * 0.14);
        speedLinesRef.current = Math.max(speedLinesRef.current, 0.32 + impact * 0.2);
        if (hitStopMsRef.current <= 0) {
          hitStopMsRef.current = Math.round(40 + impact * 28);
        }
      } else {
        speedLinesRef.current = Math.max(speedLinesRef.current, 0.14);
      }

      const ringColor = inkTraits.hasRed
        ? "#c9312b"
        : inkTraits.hasBlue
          ? "#1a5dc9"
          : heavy
            ? "#c9312b"
            : "#2b231d";

      shockwavesRef.current = [
        ...shockwavesRef.current.slice(-5),
        {
          x: cx,
          y: cy,
          radius: 8,
          maxRadius: heavy ? 64 : 38,
          color: ringColor,
          life: heavy ? 0.34 : 0.24,
          maxLife: heavy ? 0.34 : 0.24,
        },
      ];

      const burst: InternalParticle[] = [];
      const count = heavy ? 14 : 7;
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (heavy ? 110 : 65) + Math.random() * 145;
        let kind: BattleParticleKind = i % 3 === 0 ? "dust" : "ink";
        let color = i % 3 === 0 ? "#dfc48e" : "#2b231d";
        if (inkTraits.hasRed && i % 2 === 0) {
          kind = "rubber";
          color = "#c9312b";
        } else if (inkTraits.hasBlue && i % 2 === 0) {
          kind = "ice";
          color = "#1a5dc9";
        }
        const maxLife = 0.34 + Math.random() * 0.32;
        burst.push({
          x: cx + (Math.random() - 0.5) * 14,
          y: cy + (Math.random() - 0.5) * 14,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 35,
          color,
          size: kind === "dust" ? 6 + Math.random() * 5 : 4 + Math.random() * 4,
          rotation: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 12,
          life: maxLife,
          maxLife,
          kind,
        });
      }
      particlesRef.current = [...particlesRef.current.slice(-64), ...burst];

      if (heavy && calloutsRef.current.length < 3) {
        calloutSeqRef.current += 1;
        const label = inkTraits.hasRed
          ? "ボヨーン！"
          : inkTraits.hasBlue
            ? "ツルッ！"
            : HEAVY_CALLOUTS[calloutSeqRef.current % HEAVY_CALLOUTS.length]!;
        calloutsRef.current = [
          ...calloutsRef.current,
          {
            text: label,
            x: cx + (Math.random() - 0.5) * 28,
            y: cy - 34,
            vy: -42,
            color: inkTraits.hasBlue ? "#1a5dc9" : "#c9312b",
            rotation: (Math.random() - 0.5) * 0.24,
            life: 0.62,
            maxLife: 0.62,
          },
        ];
      }
    };

    const drawFrame = (
      tMs: number,
      kimariteStamp: { readonly progress: number } | null,
      openingBanner: BattleOpeningBanner | null,
      dtSec: number,
      inSlowmo: boolean,
    ) => {
      const { width, height } = stageDimsRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const interp = interpolateReplayFrame(match.replay.frames, tMs);

      // Update trails when fighters move fast
      if (!reducedMotion && dtSec > 0) {
        const lastE = eastTrailsRef.current[eastTrailsRef.current.length - 1];
        if (!lastE || Math.hypot(interp.eastX - lastE.x, interp.eastY - lastE.y) > 5) {
          eastTrailsRef.current = [
            ...eastTrailsRef.current.slice(-4),
            { x: interp.eastX, y: interp.eastY, angle: interp.eastAngle, alpha: 0.45 },
          ];
        }
        const lastW = westTrailsRef.current[westTrailsRef.current.length - 1];
        if (!lastW || Math.hypot(interp.westX - lastW.x, interp.westY - lastW.y) > 5) {
          westTrailsRef.current = [
            ...westTrailsRef.current.slice(-4),
            { x: interp.westX, y: interp.westY, angle: interp.westAngle, alpha: 0.45 },
          ];
        }
        eastTrailsRef.current = eastTrailsRef.current
          .map((tr) => ({ ...tr, alpha: tr.alpha - dtSec * 2.2 }))
          .filter((tr) => tr.alpha > 0.04);
        westTrailsRef.current = westTrailsRef.current
          .map((tr) => ({ ...tr, alpha: tr.alpha - dtSec * 2.2 }))
          .filter((tr) => tr.alpha > 0.04);
      }

      // Decay kinetic VFX channels
      const decay = Math.exp(-12 * dtSec);
      shakeEnergyRef.current *= decay;
      if (shakeEnergyRef.current < 0.15) shakeEnergyRef.current = 0;
      flashAlphaRef.current = Math.max(0, flashAlphaRef.current - dtSec * 2.6);
      tontonOffsetRef.current *= Math.exp(-16 * dtSec);
      if (Math.abs(tontonOffsetRef.current) < 0.1) tontonOffsetRef.current = 0;

      const targetSpeedLines = inSlowmo ? 0.34 : interp.phase === 3 ? 0.14 : 0;
      speedLinesRef.current = Math.max(
        targetSpeedLines,
        speedLinesRef.current * Math.exp(-5 * dtSec),
      );

      // Dynamic camera zoom & focus tracking (pinned to stage center under reducedMotion)
      const midX = reducedMotion ? stageWidth / 2 : (interp.eastX + interp.westX) / 2;
      const midY = reducedMotion
        ? stageHeight / 2
        : Math.min(dohyoY - 34, (interp.eastY + interp.westY) / 2);
      const targetZoom = reducedMotion
        ? 1
        : kimariteStamp
          ? 1.12
          : inSlowmo
            ? 1.15
            : interp.impact > 0.45
              ? 1.07
              : 1.0;
      const camLerp = 1 - Math.exp(-6.5 * Math.max(dtSec, 0.016));
      cameraZoomRef.current = reducedMotion
        ? 1
        : cameraZoomRef.current + (targetZoom - cameraZoomRef.current) * camLerp;
      cameraFocusXRef.current = reducedMotion
        ? stageWidth / 2
        : cameraFocusXRef.current + (midX - cameraFocusXRef.current) * camLerp;
      cameraFocusYRef.current = reducedMotion
        ? stageHeight / 2
        : cameraFocusYRef.current + (midY - cameraFocusYRef.current) * camLerp;

      // Advance particles
      const nextParticles: InternalParticle[] = [];
      const renderParticles: BattleParticle[] = [];
      for (const p of particlesRef.current) {
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.vy += (p.kind === "zabuton" ? 240 : p.kind === "dust" ? -25 : 290) * dtSec;
        p.vx *= 1 - dtSec * (p.kind === "dust" ? 2.4 : 0.8);
        p.rotation += p.vr * dtSec;
        p.life -= dtSec;
        if (p.life > 0) {
          nextParticles.push(p);
          renderParticles.push({
            x: p.x,
            y: p.y,
            color: p.color,
            size: p.size,
            alpha: Math.min(1, p.life / p.maxLife),
            rotation: p.rotation,
            kind: p.kind,
          });
        }
      }
      particlesRef.current = nextParticles;

      // Advance shockwaves
      const nextRings: InternalShockwave[] = [];
      const renderRings: ShockwaveRing[] = [];
      for (const r of shockwavesRef.current) {
        r.life -= dtSec;
        if (r.life > 0) {
          const progress = 1 - r.life / r.maxLife;
          r.radius = 8 + (r.maxRadius - 8) * (1 - (1 - progress) * (1 - progress));
          nextRings.push(r);
          renderRings.push({
            x: r.x,
            y: r.y,
            radius: r.radius,
            color: r.color,
            alpha: r.life / r.maxLife,
          });
        }
      }
      shockwavesRef.current = nextRings;

      // Advance floating callouts
      const nextCallouts: InternalCallout[] = [];
      const renderCallouts: BattleCallout[] = [];
      for (const c of calloutsRef.current) {
        c.y += c.vy * dtSec;
        c.vy *= 1 - dtSec * 3;
        c.life -= dtSec;
        if (c.life > 0) {
          nextCallouts.push(c);
          const ratio = c.life / c.maxLife;
          renderCallouts.push({
            text: c.text,
            x: c.x,
            y: c.y,
            color: c.color,
            rotation: c.rotation,
            alpha: Math.min(1, ratio * 1.6),
            scale: 0.92 + (1 - ratio) * 0.16,
          });
        }
      }
      calloutsRef.current = nextCallouts;

      const shakeX =
        shakeEnergyRef.current > 0 ? (Math.random() - 0.5) * 2 * shakeEnergyRef.current : 0;
      const shakeY =
        shakeEnergyRef.current > 0 ? (Math.random() - 0.5) * 2 * shakeEnergyRef.current : 0;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderBattleStageFrame(ctx, width, height, {
        match,
        frame: interp,
        reducedMotion,
        vfx: {
          cameraZoom: cameraZoomRef.current,
          cameraFocusX: cameraFocusXRef.current,
          cameraFocusY: cameraFocusYRef.current,
          shakeX,
          shakeY,
          tontonOffsetY: tontonOffsetRef.current,
          flashAlpha: flashAlphaRef.current,
          speedLinesAlpha: speedLinesRef.current,
          shockwaves: renderRings,
          particles: renderParticles,
          callouts: renderCallouts,
          eastTrails: eastTrailsRef.current,
          westTrails: westTrailsRef.current,
          openingBanner,
        },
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
        scrubMsRef.current = Math.round(interp.tMs);
        setScrubMs(Math.round(interp.tMs));
      }
      if (interp.phase !== phaseRef.current) {
        phaseRef.current = interp.phase;
        setActivePhase(interp.phase);
      }
      return interp;
    };

    repaintAtMsRef.current = (targetMs: number) => {
      const clamped = Math.max(0, Math.min(endMs, targetMs));
      scrubMsRef.current = clamped;
      clockBucketRef.current = Math.floor(clamped / 100);
      setClockSec((clamped / 1000).toFixed(1));
      setScrubMs(Math.round(clamped));
      const showStamp = clamped >= endMs - 40 ? { progress: 1 } : null;
      drawFrame(clamped, showStamp, null, 0, false);
    };

    // Static render when S6 replay is paused (preserves current scrubbed frame)
    if (viewMode === "result" && replayPaused) {
      stopLoopRef.current = null;
      const paintStatic = () => {
        const atMs = Math.max(0, Math.min(endMs, scrubMsRef.current));
        const showStamp = atMs >= endMs - 40 ? { progress: 1 } : null;
        drawFrame(atMs, showStamp, null, 0, false);
      };
      repaintStaticRef.current = paintStatic;
      paintStatic();
      return () => {
        repaintStaticRef.current = null;
        repaintAtMsRef.current = null;
      };
    }

    repaintStaticRef.current = null;
    let rafId: number | null = null;
    let stopped = false;
    stopLoopRef.current = () => {
      stopped = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    let lastNow = performance.now();
    const defaultReplayStart = Math.max(0, endMs - REPLAY_CLIP_MS);
    let simMs =
      viewMode === "playing"
        ? 0
        : hasManualScrubRef.current
          ? scrubMsRef.current >= endMs - 40
            ? 0
            : Math.max(0, scrubMsRef.current)
          : scrubMsRef.current > 0 && scrubMsRef.current < endMs - 40
            ? scrubMsRef.current
            : defaultReplayStart;
    if (viewMode === "result") {
      hasManualScrubRef.current = false;
    }
    let introElapsedMs = viewMode === "playing" && !reducedMotion ? 0 : INTRO_NOKOTTA_MS;
    let nokottaPlayed = introElapsedMs >= INTRO_HAKKEYOI_MS;
    let cutinElapsedMs = 0;
    let pausedForHidden = document.hidden;

    if (viewMode === "playing") {
      cutinPlayedRef.current = false;
      lastClashAudioMsRef.current = -1000;
      lastVfxBurstWallMsRef.current = -1000;
      lastBurstSimMsRef.current = -1000;
      lastEdgeWarnMsRef.current = -1000;
      hitStopMsRef.current = 0;
      eastTrailsRef.current = [];
      westTrailsRef.current = [];
      playSumoSfx("hyoshigi");
    } else {
      lastVfxBurstWallMsRef.current = -1000;
      lastBurstSimMsRef.current = -1000;
    }

    const tick = (now: number) => {
      if (stopped || pausedForHidden) {
        rafId = null;
        return;
      }
      const rawDtMs = Math.min(50, Math.max(0, now - lastNow));
      lastNow = now;
      const dtSec = rawDtMs / 1000;

      if (viewMode === "playing") {
        // Opening ceremonial "はっけよい… → のこった！" ritual
        let openingBanner: BattleOpeningBanner | null = null;
        if (introElapsedMs < INTRO_NOKOTTA_MS) {
          introElapsedMs += rawDtMs;
          if (introElapsedMs < INTRO_HAKKEYOI_MS) {
            openingBanner = {
              text: "はっけよい…",
              accent: "ink",
              progress: Math.min(1, introElapsedMs / INTRO_HAKKEYOI_MS),
            };
            drawFrame(0, null, openingBanner, dtSec, false);
            rafId = requestAnimationFrame(tick);
            return;
          }
          if (!nokottaPlayed) {
            nokottaPlayed = true;
            playSumoSfx("taiko");
            triggerSumoHaptic("nokotta");
            flashAlphaRef.current = 0.2;
            speedLinesRef.current = 0.28;
          }
          openingBanner = {
            text: "のこった！",
            accent: "vermilion",
            progress: Math.min(
              1,
              (introElapsedMs - INTRO_HAKKEYOI_MS) / (INTRO_NOKOTTA_MS - INTRO_HAKKEYOI_MS),
            ),
          };
        }

        if (simMs < endMs) {
          const inSlowmo = !reducedMotion && endMs - simMs <= SLOWMO_WINDOW_MS;
          if (hitStopMsRef.current > 0) {
            hitStopMsRef.current = Math.max(0, hitStopMsRef.current - rawDtMs);
            drawFrame(simMs, null, openingBanner, dtSec, inSlowmo);
          } else {
            const speed = reducedMotion ? 1.5 : inSlowmo ? SLOWMO_RATE : 1.0;
            simMs = Math.min(endMs, simMs + rawDtMs * speed);
            const interp = drawFrame(simMs, null, openingBanner, dtSec, inSlowmo);

            if (interp.impact > 0.34) {
              const cx = (interp.eastX + interp.westX) / 2;
              const cy = (interp.eastY + interp.westY) / 2;
              emitCollisionBurst(cx, cy, interp.impact, now, simMs, true);
            }

            // Dohyo edge danger chime
            const eastNearEdge = interp.eastX < dohyoLeft + 26 || interp.eastX > dohyoRight - 26;
            const westNearEdge = interp.westX < dohyoLeft + 26 || interp.westX > dohyoRight - 26;
            if ((eastNearEdge || westNearEdge) && now - lastEdgeWarnMsRef.current >= 760) {
              lastEdgeWarnMsRef.current = now;
              playSumoSfx("edgeWarn");
            }
          }
        } else {
          if (!cutinPlayedRef.current) {
            cutinPlayedRef.current = true;
            playSumoSfx("taiko");
            playSumoSfx("crowdRoar");
            triggerSumoHaptic(match.isKinboshi ? "kinboshi" : "finish");
            if (match.isKinboshi) {
              playSumoSfx("kinboshi");
              if (!reducedMotion) {
                spawnZabutonShower(24);
              }
            } else if (match.winnerSide === "east") {
              playSumoSfx("win");
              if (!reducedMotion) {
                spawnZabutonShower(14);
              }
            } else {
              playSumoSfx("lose");
            }
            if (!reducedMotion) {
              flashAlphaRef.current = 0.38;
              shakeEnergyRef.current = 11;
              speedLinesRef.current = 0.45;
            }
          }
          cutinElapsedMs += rawDtMs;
          const progress = Math.min(1, cutinElapsedMs / 420);
          drawFrame(endMs, { progress }, null, dtSec, false);
          if (cutinElapsedMs >= CUTIN_HOLD_MS) {
            scrubMsRef.current = endMs;
            setScrubMs(endMs);
            // Respect prefers-reduced-motion by starting S6 replay paused (user can opt in via 再生)
            if (reducedMotion) {
              setReplayPaused(true);
            }
            setViewMode("result");
            return;
          }
        }
      } else {
        // S6 looping highlight at user-selected speed (0.5x / 1x / 2x)
        const clipStart = Math.max(0, endMs - REPLAY_CLIP_MS);
        if (simMs < endMs) {
          const inSlowmo = !reducedMotion && endMs - simMs <= SLOWMO_WINDOW_MS;
          simMs = Math.min(endMs, simMs + rawDtMs * replaySpeedRef.current);
          const interp = drawFrame(simMs, null, null, dtSec, inSlowmo);
          if (interp.impact > 0.55) {
            const cx = (interp.eastX + interp.westX) / 2;
            const cy = (interp.eastY + interp.westY) / 2;
            emitCollisionBurst(cx, cy, interp.impact * 0.75, now, simMs, false);
          }
        } else {
          cutinElapsedMs += rawDtMs;
          drawFrame(endMs, { progress: Math.min(1, cutinElapsedMs / 350) }, null, dtSec, false);
          if (cutinElapsedMs >= REPLAY_STAMP_HOLD_MS) {
            simMs = clipStart;
            cutinElapsedMs = 0;
            eastTrailsRef.current = [];
            westTrailsRef.current = [];
            lastVfxBurstWallMsRef.current = -1000;
            lastBurstSimMsRef.current = -1000;
          }
        }
      }

      if (!stopped) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handleVisibility = () => {
      if (stopped) {
        return;
      }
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
      drawFrame(simMs, viewMode === "result" ? { progress: 1 } : null, null, 0, false);
    }

    return () => {
      stopped = true;
      stopLoopRef.current = null;
      document.removeEventListener("visibilitychange", handleVisibility);
      repaintAtMsRef.current = null;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [match, endMs, viewMode, replayPaused, inkTraits, spawnZabutonShower]);

  const handleCheer = useCallback(() => {
    playSumoSfx("tonton");
    triggerSumoHaptic("tap");
    setCheerCombo((c) => c + 1);
    if (prefersReducedMotion()) {
      announceStatus("どすこい！力士に応援が届きました");
      return;
    }
    tontonOffsetRef.current = 6.5;
    shakeEnergyRef.current = Math.max(shakeEnergyRef.current, 3.2);
    spawnZabutonShower(10);

    const { stageWidth, dohyoY } = match.replay;
    calloutSeqRef.current += 1;
    const text = CHEER_CALLOUTS[calloutSeqRef.current % CHEER_CALLOUTS.length]!;
    calloutsRef.current = [
      ...calloutsRef.current.slice(-3),
      {
        text,
        x: stageWidth * (0.28 + Math.random() * 0.44),
        y: dohyoY - 62,
        vy: -48,
        color: "#2b231d",
        rotation: (Math.random() - 0.5) * 0.22,
        life: 0.65,
        maxLife: 0.65,
      },
    ];
  }, [announceStatus, match.replay, spawnZabutonShower]);

  // PC keyboard shortcut: Space to cheer during S5 or pause/resume replay in S6
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        event.code !== "Space" ||
        qrOpen ||
        analysisOpen ||
        document.querySelector("dialog[open]") !== null
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.tagName === "BUTTON" ||
          target.tagName === "A" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      if (viewMode === "playing") {
        handleCheer();
      } else {
        setReplayPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [viewMode, qrOpen, analysisOpen, handleCheer]);

  const handleSkipToResult = () => {
    playSumoSfx(match.isKinboshi ? "kinboshi" : match.winnerSide === "east" ? "win" : "lose");
    hasManualScrubRef.current = false;
    scrubMsRef.current = endMs;
    setScrubMs(endMs);
    setClockSec((endMs / 1000).toFixed(1));
    if (prefersReducedMotion()) {
      setReplayPaused(true);
    }
    setViewMode("result");
  };

  const handleCycleReplaySpeed = () => {
    const next: ReplaySpeedRate = replaySpeed === 0.5 ? 1 : replaySpeed === 1 ? 2 : 0.5;
    replaySpeedRef.current = next;
    setReplaySpeed(next);
    playSumoSfx("tick");
  };

  const handleScrubChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextMs = Number(event.target.value);
    if (!Number.isFinite(nextMs)) {
      return;
    }
    // Synchronously halt active rAF loop before painting scrubbed position so no stale frame overwrites it
    stopLoopRef.current?.();
    hasManualScrubRef.current = true;
    scrubMsRef.current = nextMs;
    setScrubMs(nextMs);
    setReplayPaused(true);
    repaintAtMsRef.current?.(nextMs);
  };

  const handleReplayFull = () => {
    particlesRef.current = [];
    shockwavesRef.current = [];
    calloutsRef.current = [];
    eastTrailsRef.current = [];
    westTrailsRef.current = [];
    shakeEnergyRef.current = 0;
    flashAlphaRef.current = 0;
    speedLinesRef.current = 0;
    tontonOffsetRef.current = 0;
    hitStopMsRef.current = 0;
    cameraZoomRef.current = 1;
    cameraFocusXRef.current = match.replay.stageWidth / 2;
    cameraFocusYRef.current = match.replay.stageHeight / 2;
    clockBucketRef.current = -1;
    phaseRef.current = 1;
    hasManualScrubRef.current = false;
    scrubMsRef.current = 0;
    setScrubMs(0);
    setClockSec("0.0");
    setActivePhase(1);
    setStatusMsg(null);
    setReplayPaused(false);
    setCheerCombo(0);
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

  const handleCopyMatchUrl = async () => {
    try {
      await navigator.clipboard.writeText(matchUrl);
      playSumoSfx("tick");
      announceStatus("取組リプレイURLをコピーしました！面白い決着をシェアしよう");
    } catch {
      announceStatus(`取組リプレイURL: ${matchUrl}`);
    }
  };

  const handleNextStreak = async () => {
    if (nextLoading || !canContinueStreak || !pageToken) {
      return;
    }
    setNextLoading(true);
    announceStatus("次の対戦相手を探しています…");
    playSumoSfx("taiko");
    notifyNavigationStart("次の相手を呼出中…");
    try {
      const res = await onNextStreak({
        pageToken,
        currentMatchId: match.id,
        rikishiId: match.east.id,
        lastOpponentId: match.west.id,
      });
      if (!res.ok) {
        notifyNavigationEnd();
        announceStatus(res.error);
        setNextLoading(false);
        return;
      }
      router.push(`/battle/${encodeURIComponent(res.data.id)}`);
    } catch {
      notifyNavigationEnd();
      announceStatus("通信エラーが発生しました。もう一度お試しください");
      setNextLoading(false);
    }
  };

  const eastWon = match.winnerSide === "east";
  const isSparring = match.mode === "sparring";
  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  const isSimultaneousRunnerUp =
    match.mode === "yokozuna" && eastWon && !match.isKinboshi && Boolean(match.west.firstDefeat);
  const firstDefeatWinner = match.west.firstDefeat;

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
          <>
            <div className={styles.stageOverlayTopLeft}>
              <button
                type="button"
                className={styles.stageBtn}
                onClick={() => setAnalysisOpen(true)}
                data-testid="battle-analysis-btn"
              >
                <ChartIcon size={13} />
                <span>分析</span>
              </button>
            </div>
            <div className={styles.stageOverlayTop}>
              <button
                type="button"
                className={styles.stageBtn}
                onClick={handleCycleReplaySpeed}
                aria-label={`リプレイ速度 ${replaySpeed}倍速`}
                data-testid="replay-speed-btn"
              >
                {replaySpeed}x
              </button>
              <button
                type="button"
                className={styles.stageBtn}
                onClick={() => setReplayPaused((p) => !p)}
                aria-pressed={replayPaused}
              >
                {replayPaused ? <PlayIcon size={12} /> : <PauseIcon size={13} />}
                <span>{replayPaused ? "再生" : "停止"}</span>
              </button>
              <button type="button" className={styles.stageBtn} onClick={handleReplayFull}>
                <ReplayIcon size={13} />
                <span>最初から</span>
              </button>
            </div>
            <div className={styles.scrubberBar}>
              <input
                type="range"
                min={0}
                max={Math.max(100, endMs)}
                step={33}
                value={Math.min(endMs, scrubMs)}
                onChange={handleScrubChange}
                className={styles.scrubberInput}
                aria-label="リプレイ再生位置"
                data-testid="replay-scrubber"
              />
            </div>
          </>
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
            <TaikoIcon size={18} />
            <span>{cheerCombo > 0 ? `どすこい！応援 ×${cheerCombo}` : "どすこい！応援"}</span>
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
              match.isKinboshi
                ? styles.resultBannerKinboshi
                : isSimultaneousRunnerUp
                  ? styles.resultBannerRunnerUp
                  : ""
            }`}
            data-testid={isSimultaneousRunnerUp ? "runner-up-banner" : "battle-result-banner"}
          >
            {match.isKinboshi ? (
              <span className={styles.outcomeBadge}>
                <CrownIcon size={13} />
                <span>全国先着1名・新横綱即位！</span>
              </span>
            ) : isSimultaneousRunnerUp ? (
              <span className={`${styles.outcomeBadge} ${styles.outcomeBadgeRunnerUp}`}>
                <StarIcon size={13} />
                <span>大金星級勝利（タッチの差で2着）</span>
              </span>
            ) : isSparring ? (
              <span className={`${styles.outcomeBadge} ${styles.outcomeBadgeSparring}`}>
                <SwordsIcon size={13} />
                <span>部屋内スパーリング（戦績反映なし）</span>
              </span>
            ) : null}

            <h1
              className={`${styles.outcomeTitle} ${eastWon ? "" : styles.outcomeTitleLose}`}
              data-testid="battle-kimarite"
            >
              {match.isKinboshi
                ? `金星獲得！${match.east.name} 新横綱！`
                : eastWon
                  ? `東・${match.east.name} の勝ち！${!isSparring && match.east.currentStreak > 1 ? `（${match.east.currentStreak}連勝）` : ""}`
                  : `西・${match.west.name} の勝ち！`}
            </h1>

            <p className={styles.kimariteLine}>
              {classLabel} · 決まり手「{match.kimarite}」（{(match.durationMs / 1000).toFixed(1)}
              秒）
            </p>

            <p className={styles.insightLine} data-testid="battle-insight-line">
              {insight.headline}
            </p>

            {isSimultaneousRunnerUp && firstDefeatWinner ? (
              <p className={styles.runnerUpNote}>
                一歩先に「{firstDefeatWinner.challengerName}
                」が初撃破＆新横綱に即位！次は新横綱へ挑もう
              </p>
            ) : null}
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
              <QrIcon size={13} />
              <span>挑戦QR</span>
            </button>
            <button
              type="button"
              className={styles.shareBtn}
              onClick={handleCopyChallenge}
              data-testid="copy-challenge-btn"
            >
              <LinkIcon size={13} />
              <span>URL</span>
            </button>
          </div>

          {isSparring ? (
            <Link
              href="/my-beya"
              prefetch={false}
              className={styles.primaryCta}
              data-testid="sparring-return-cta"
            >
              <span className={styles.primaryCtaRow}>
                <SwordsIcon size={18} />
                <span>マイ部屋へ戻る</span>
              </span>
              <span className={styles.primaryCtaSub}>
                別の組み合わせでスパーリングや改良を試そう
              </span>
            </Link>
          ) : isSimultaneousRunnerUp && firstDefeatWinner ? (
            <Link
              href={`/draw?mode=yokozuna&class=${match.weightClass}`}
              prefetch={false}
              className={styles.primaryCta}
              data-testid="runner-up-challenge-cta"
            >
              <span className={styles.primaryCtaRow}>
                <CrownIcon size={18} />
                <span>新横綱「{firstDefeatWinner.challengerName}」に挑む！</span>
              </span>
              <span className={styles.primaryCtaSub}>
                今度は全国先着1名で金星＆王座を奪い取ろう！
              </span>
            </Link>
          ) : match.isKinboshi ? (
            <Link
              href={`/banzuke?class=${match.weightClass}`}
              prefetch={false}
              className={styles.primaryCta}
              data-testid="kinboshi-banzuke-cta"
            >
              <span className={styles.primaryCtaRow}>
                <CrownIcon size={18} />
                <span>新横綱の番付＆金星殿堂を見る</span>
              </span>
              <span className={styles.primaryCtaSub}>
                歴史に刻まれたあなたの初撃破を番付で確認しよう
              </span>
            </Link>
          ) : canContinueStreak ? (
            <button
              type="button"
              className={styles.primaryCta}
              onClick={handleNextStreak}
              disabled={nextLoading}
              data-testid="next-streak-btn"
            >
              <span className={styles.primaryCtaRow}>
                <BoltIcon size={18} />
                <span>{nextLoading ? "次の相手を呼出中…" : "次の相手へ（連戦チャレンジ！）"}</span>
              </span>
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
              <span className={styles.primaryCtaRow}>
                <PencilIcon size={17} />
                <span>
                  {canRedrawEast ? "今の絵を微調整してリベンジ！" : "描き直してリベンジ！"}
                </span>
              </span>
              <span className={styles.primaryCtaSub}>
                {canRedrawEast
                  ? "前の形を引き継いで重心・赤ゴム・青氷を改良"
                  : "重心や赤ゴム・青氷インクで攻略しよう"}
              </span>
            </Link>
          )}

          <div className={styles.subRow3}>
            <button
              type="button"
              className={styles.subLink}
              onClick={handleCopyMatchUrl}
              data-testid="copy-match-url-btn"
            >
              <LinkIcon size={14} />
              <span>試合URL</span>
            </button>
            <Link href="/draw?mode=streak" prefetch={false} className={styles.subLink}>
              <PencilIcon size={14} />
              <span>新しく描く</span>
            </Link>
            <Link
              href={`/yokozuna?class=${match.weightClass}`}
              prefetch={false}
              className={styles.subLink}
            >
              <ScrollIcon size={14} />
              <span>横綱・番付</span>
            </Link>
          </div>

          <SumoDialog
            open={analysisOpen}
            title="取組分析・物理スペック比較"
            onClose={() => setAnalysisOpen(false)}
          >
            <div className={styles.analysisBox} data-testid="battle-analysis-body">
              <p className={styles.analysisHeadline}>{insight.headline}</p>
              <p className={styles.analysisTip}>次の一手ヒント：{insight.nextTip}</p>

              <div className={styles.specCompareGrid}>
                <div className={styles.specCol}>
                  <span className={styles.sideTagEast}>東 · {match.east.name}</span>
                  <div className={styles.specLine}>
                    <span>重さ</span>
                    <strong>{match.east.massScore}</strong>
                  </div>
                  <div className={styles.specLine}>
                    <span>安定性</span>
                    <strong>{match.east.stabilityScore}</strong>
                  </div>
                  <div className={styles.specLine}>
                    <span>機敏さ</span>
                    <strong>{match.east.agilityScore}</strong>
                  </div>
                  <div className={styles.specInkMeta}>
                    黒{insight.eastAnalysis.materialRatios.black}% · 赤
                    {insight.eastAnalysis.materialRatios.red}% · 青
                    {insight.eastAnalysis.materialRatios.blue}%
                  </div>
                </div>
                <div className={styles.specCol}>
                  <span className={styles.sideTagWest}>西 · {match.west.name}</span>
                  <div className={styles.specLine}>
                    <span>重さ</span>
                    <strong>{match.west.massScore}</strong>
                  </div>
                  <div className={styles.specLine}>
                    <span>安定性</span>
                    <strong>{match.west.stabilityScore}</strong>
                  </div>
                  <div className={styles.specLine}>
                    <span>機敏さ</span>
                    <strong>{match.west.agilityScore}</strong>
                  </div>
                  <div className={styles.specInkMeta}>
                    黒{insight.westAnalysis.materialRatios.black}% · 赤
                    {insight.westAnalysis.materialRatios.red}% · 青
                    {insight.westAnalysis.materialRatios.blue}%
                  </div>
                </div>
              </div>

              <button
                type="button"
                className={styles.analysisShareBtn}
                onClick={handleCopyMatchUrl}
              >
                <LinkIcon size={14} />
                <span>この取組のリプレイURLをコピー</span>
              </button>
            </div>
          </SumoDialog>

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
