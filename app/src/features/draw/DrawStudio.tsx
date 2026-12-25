"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  FlipIcon,
  RedoIcon,
  TrashIcon,
  UndoIcon,
} from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SumoDialog } from "@/components/SumoDialog";
import { readSavedAuthorName, saveAuthorName } from "@/lib/authorStorage";
import type { TrialDropFrame } from "@/lib/clientTrialPhysics";
import {
  buildDrawDraftKey,
  clearDrawDraft,
  readDrawDraft,
  writeDrawDraft,
} from "@/lib/drawDraftStorage";
import { type DrawTemplateId, getDrawTemplateById, getNextDrawTemplate } from "@/lib/drawTemplates";
import {
  analyzeStrokes,
  DRAW_CANVAS_SIZE,
  FULL_INK_LENGTH_PX,
  getWeightClassMaxInkPercent,
  MAX_INK_PERCENT,
  MAX_POINTS_PER_STROKE,
  MAX_STROKES,
  MIN_INK_PERCENT,
  WEIGHT_CLASS_META,
} from "@/lib/inkPhysics";
import { notifyNavigationEnd, notifyNavigationStart } from "@/lib/navigationEvents";
import { generateRandomShikona, MAX_AUTHOR_LENGTH, MAX_SHIKONA_LENGTH } from "@/lib/shikona";
import { playSumoSfx } from "@/lib/sumoAudio";
import { useSumoBgm } from "@/lib/sumoBgm";
import { drawStudioCanvas } from "@/lib/sumoCanvas";
import type {
  ActionResult,
  InkMaterial,
  InkStroke,
  MatchDetailDto,
  MatchMode,
  RikishiPublicDto,
  StrokePoint,
  WeightClass,
} from "@/lib/types";
import styles from "./DrawStudio.module.css";

const MAX_HISTORY_ENTRIES = 40;

interface DrawStudioProps {
  readonly pageToken: string;
  readonly mode: MatchMode;
  readonly targetWeightClass: WeightClass | null;
  readonly targetOpponent: RikishiPublicDto | null;
  readonly initialShikona: string;
  readonly initialStrokes?: readonly InkStroke[];
  readonly baseRikishiName?: string | null;
  readonly onEnterBattle: (payload: {
    readonly pageToken: string;
    readonly mode: MatchMode;
    readonly strokes: readonly InkStroke[];
    readonly shikona: string;
    readonly authorName: string;
    readonly targetWeightClass: WeightClass | null;
    readonly targetRikishiId: string | null;
  }) => Promise<ActionResult<MatchDetailDto>>;
}

function cloneInitialStrokes(raw: readonly InkStroke[] | undefined): InkStroke[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  return raw
    .filter((s) => s.pts.length >= 2)
    .slice(0, MAX_STROKES)
    .map((s) => ({
      mat: s.mat,
      pts: s.pts.slice(0, MAX_POINTS_PER_STROKE).map((p): StrokePoint => [p[0], p[1]]),
    }));
}

export function DrawStudio({
  pageToken,
  mode,
  targetWeightClass,
  targetOpponent,
  initialShikona,
  initialStrokes,
  baseRikishiName = null,
  onEnterBattle,
}: DrawStudioProps) {
  useSumoBgm("draw");
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [initialSeed] = useState(() => {
    const cloned = cloneInitialStrokes(initialStrokes);
    return { strokes: cloned, analysis: analyzeStrokes(cloned) };
  });

  const draftKey = useMemo(
    () =>
      buildDrawDraftKey({
        mode,
        targetWeightClass,
        targetOpponentId: targetOpponent?.id ?? null,
      }),
    [mode, targetWeightClass, targetOpponent?.id],
  );

  const [strokes, setStrokes] = useState<InkStroke[]>(() => initialSeed.strokes);
  const [undoDepth, setUndoDepth] = useState(0);
  const [redoDepth, setRedoDepth] = useState(0);
  const [material, setMaterial] = useState<InkMaterial>("black");
  const [showCog, setShowCog] = useState(true);
  const [showGhost, setShowGhost] = useState(Boolean(targetOpponent));
  const [templateId, setTemplateId] = useState<DrawTemplateId>("none");
  const [capPulsing, setCapPulsing] = useState(false);
  const [canvasCssSize, setCanvasCssSize] = useState(260);

  const [trialVerdict, setTrialVerdict] = useState<string | null>(null);
  const [trialPose, setTrialPose] = useState<TrialDropFrame | null>(null);
  const trialRafRef = useRef<number | null>(null);
  const trialRunIdRef = useRef(0);
  const capPulseTimerRef = useRef<number | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [shikona, setShikona] = useState(initialShikona);
  const [authorName, setAuthorName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const strokesRef = useRef<InkStroke[]>(initialSeed.strokes);
  const undoStackRef = useRef<InkStroke[][]>([]);
  const redoStackRef = useRef<InkStroke[][]>([]);
  const preStrokeSnapshotRef = useRef<InkStroke[] | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const activeLengthRef = useRef(initialSeed.analysis.totalLengthPx);
  const lastClassRef = useRef<WeightClass | null>(initialSeed.analysis.weightClass);
  const authorLoadedRef = useRef(false);
  const capNotifiedRef = useRef(false);

  const maxInkPercent = useMemo(() => {
    if (mode === "challenge" && targetOpponent) {
      return getWeightClassMaxInkPercent(targetOpponent.weightClass);
    }
    if (mode === "yokozuna" && targetWeightClass) {
      return getWeightClassMaxInkPercent(targetWeightClass);
    }
    return MAX_INK_PERCENT;
  }, [mode, targetOpponent, targetWeightClass]);

  const maxLengthPx = (maxInkPercent / 100) * FULL_INK_LENGTH_PX;
  const analysis = useMemo(() => analyzeStrokes(strokes), [strokes]);
  const templateSpec = useMemo(() => getDrawTemplateById(templateId), [templateId]);
  const overInkCap = analysis.inkPercent > maxInkPercent + 0.1;
  const canSubmit = analysis.canEnter && !overInkCap;
  const canUndo = strokes.length > 0 || undoDepth > 0;
  const canRedo = redoDepth > 0;

  const commitStrokes = useCallback(
    (next: InkStroke[], persistDraft = true) => {
      strokesRef.current = next;
      activeLengthRef.current = analyzeStrokes(next).totalLengthPx;
      setStrokes(next);
      if (persistDraft && !baseRikishiName) {
        writeDrawDraft(draftKey, next);
      }
    },
    [baseRikishiName, draftKey],
  );

  // Restore unfinished draft from sessionStorage when starting a blank studio (never overrides ?base= preload)
  useEffect(() => {
    if (initialSeed.strokes.length > 0 || baseRikishiName) {
      return;
    }
    const restored = readDrawDraft(draftKey);
    if (restored.length === 0) {
      return;
    }
    const restoredAnalysis = analyzeStrokes(restored);
    if (restoredAnalysis.inkPercent > maxInkPercent + 0.1) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || strokesRef.current.length > 0) {
        return;
      }
      commitStrokes(restored, false);
      setTrialVerdict("前回の描きかけを復元しました");
    });
    return () => {
      cancelled = true;
    };
  }, [initialSeed.strokes.length, baseRikishiName, draftKey, maxInkPercent, commitStrokes]);

  useEffect(() => {
    if (
      analysis.weightClass &&
      lastClassRef.current &&
      analysis.weightClass !== lastClassRef.current
    ) {
      playSumoSfx("classUp");
    }
    lastClassRef.current = analysis.weightClass;
  }, [analysis.weightClass]);

  const cancelTrial = useCallback(() => {
    trialRunIdRef.current += 1;
    if (trialRafRef.current !== null) {
      cancelAnimationFrame(trialRafRef.current);
      trialRafRef.current = null;
    }
    setTrialPose(null);
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        cancelTrial();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      cancelTrial();
      if (capPulseTimerRef.current !== null) {
        window.clearTimeout(capPulseTimerRef.current);
        capPulseTimerRef.current = null;
      }
    };
  }, [cancelTrial]);

  // Measure available square canvas area cleanly without overflowing 100dvh frame
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) {
      return;
    }
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const side = Math.max(156, Math.floor(Math.min(rect.width - 8, rect.height - 8)));
      setCanvasCssSize(side);
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Render canvas whenever strokes/options/size/trialPose/template change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasCssSize * dpr);
    canvas.height = Math.round(canvasCssSize * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStudioCanvas(ctx, canvasCssSize, {
      strokes,
      analysis,
      showCog,
      ghostStrokes: targetOpponent?.strokes ?? null,
      showGhost,
      templatePaths: templateSpec.paths,
      trialPose,
    });
  }, [
    canvasCssSize,
    strokes,
    analysis,
    showCog,
    targetOpponent,
    showGhost,
    templateSpec.paths,
    trialPose,
  ]);

  const triggerInkCapFeedback = useCallback(
    (kind: "ink" | "strokes" = "ink") => {
      if (capNotifiedRef.current) {
        return;
      }
      capNotifiedRef.current = true;
      playSumoSfx("edgeWarn");
      setTrialVerdict(
        kind === "strokes"
          ? `ストローク上限（${MAX_STROKES}本）に達しました！`
          : `インク上限（${maxInkPercent}%）に達しました！`,
      );
      setCapPulsing(true);
      if (capPulseTimerRef.current !== null) {
        window.clearTimeout(capPulseTimerRef.current);
      }
      capPulseTimerRef.current = window.setTimeout(() => {
        capPulseTimerRef.current = null;
        setCapPulsing(false);
      }, 380);
    },
    [maxInkPercent],
  );

  const pushUndoSnapshot = useCallback((snapshot: InkStroke[]) => {
    undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)), snapshot];
    redoStackRef.current = [];
    setUndoDepth(undoStackRef.current.length);
    setRedoDepth(0);
  }, []);

  const toCanvasCoord = (clientX: number, clientY: number): StrokePoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    const x = Math.max(
      0,
      Math.min(DRAW_CANVAS_SIZE, ((clientX - rect.left) / rect.width) * DRAW_CANVAS_SIZE),
    );
    const y = Math.max(
      0,
      Math.min(DRAW_CANVAS_SIZE, ((clientY - rect.top) / rect.height) * DRAW_CANVAS_SIZE),
    );
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null) {
      return;
    }
    capNotifiedRef.current = false;
    if (activeLengthRef.current >= maxLengthPx) {
      triggerInkCapFeedback("ink");
      return;
    }
    if (strokesRef.current.length >= MAX_STROKES) {
      triggerInkCapFeedback("strokes");
      return;
    }
    const pt = toCanvasCoord(event.clientX, event.clientY);
    if (!pt) {
      return;
    }
    cancelTrial();
    setTrialVerdict(null);
    activePointerIdRef.current = event.pointerId;
    preStrokeSnapshotRef.current = strokesRef.current;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture errors in embedded webviews
    }
    const next: InkStroke[] = [...strokesRef.current, { mat: material, pts: [pt] }];
    strokesRef.current = next;
    setStrokes(next);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== event.pointerId) {
      return;
    }
    const pt = toCanvasCoord(event.clientX, event.clientY);
    if (!pt) {
      return;
    }
    const prev = strokesRef.current;
    const last = prev[prev.length - 1];
    if (!last || last.pts.length >= MAX_POINTS_PER_STROKE) {
      return;
    }
    const prevPt = last.pts[last.pts.length - 1]!;
    const segLen = Math.hypot(pt[0] - prevPt[0], pt[1] - prevPt[1]);
    if (segLen < 3.5) {
      return;
    }

    let nextPoint = pt;
    let addedLen = segLen;
    let hitCap = false;
    if (activeLengthRef.current + segLen > maxLengthPx) {
      const remaining = maxLengthPx - activeLengthRef.current;
      activePointerIdRef.current = null;
      hitCap = true;
      triggerInkCapFeedback();
      if (remaining <= 1) {
        const snapshot = preStrokeSnapshotRef.current;
        preStrokeSnapshotRef.current = null;
        const valid = prev.filter((s) => s.pts.length >= 2);
        if (snapshot && valid.length > snapshot.length) {
          pushUndoSnapshot(snapshot);
        }
        commitStrokes(valid);
        return;
      }
      const ratio = remaining / segLen;
      nextPoint = [
        Math.round((prevPt[0] + (pt[0] - prevPt[0]) * ratio) * 10) / 10,
        Math.round((prevPt[1] + (pt[1] - prevPt[1]) * ratio) * 10) / 10,
      ];
      addedLen = remaining;
    }

    activeLengthRef.current += addedLen;
    const next: InkStroke[] = [
      ...prev.slice(0, -1),
      { mat: last.mat, pts: [...last.pts, nextPoint] },
    ];
    strokesRef.current = next;
    setStrokes(next);

    if (hitCap) {
      const snapshot = preStrokeSnapshotRef.current;
      preStrokeSnapshotRef.current = null;
      if (snapshot) {
        pushUndoSnapshot(snapshot);
      }
      if (!baseRikishiName) {
        writeDrawDraft(draftKey, next);
      }
    }
  };

  const finishActiveStroke = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    const snapshot = preStrokeSnapshotRef.current;
    preStrokeSnapshotRef.current = null;
    const prev = strokesRef.current;
    if (prev.length === 0) {
      return;
    }
    // Prune accidental single-point taps so invisible 1-point strokes never break server validation
    const pruned = prev.filter((s) => s.pts.length >= 2);
    if (pruned.length !== prev.length) {
      commitStrokes(pruned);
      return;
    }
    if (snapshot && pruned.length > snapshot.length) {
      pushUndoSnapshot(snapshot);
      if (!baseRikishiName) {
        writeDrawDraft(draftKey, pruned);
      }
    }
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLCanvasElement>) => {
    finishActiveStroke(event.pointerId);
  };

  const handleFlipHorizontal = () => {
    if (strokesRef.current.length === 0) {
      return;
    }
    cancelTrial();
    playSumoSfx("tick");
    pushUndoSnapshot(strokesRef.current);
    const flipped: InkStroke[] = strokesRef.current.map((s) => ({
      mat: s.mat,
      pts: s.pts.map((p): StrokePoint => [Math.round((DRAW_CANVAS_SIZE - p[0]) * 10) / 10, p[1]]),
    }));
    commitStrokes(flipped);
    setTrialVerdict("左右を反転しました（右が正面です）");
  };

  const handleUndo = useCallback(() => {
    if (
      activePointerIdRef.current !== null ||
      (strokesRef.current.length === 0 && undoStackRef.current.length === 0)
    ) {
      return;
    }
    cancelTrial();
    setTrialVerdict(null);
    playSumoSfx("tick");
    const current = strokesRef.current;
    redoStackRef.current = [...redoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)), current];
    setRedoDepth(redoStackRef.current.length);

    if (undoStackRef.current.length > 0) {
      const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1]!;
      undoStackRef.current = undoStackRef.current.slice(0, -1);
      setUndoDepth(undoStackRef.current.length);
      commitStrokes(prevSnapshot);
    } else {
      commitStrokes(current.slice(0, -1));
    }
  }, [cancelTrial, commitStrokes]);

  const handleRedo = useCallback(() => {
    if (activePointerIdRef.current !== null || redoStackRef.current.length === 0) {
      return;
    }
    cancelTrial();
    setTrialVerdict(null);
    playSumoSfx("tick");
    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1]!;
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    setRedoDepth(redoStackRef.current.length);
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_HISTORY_ENTRIES - 1)),
      strokesRef.current,
    ];
    setUndoDepth(undoStackRef.current.length);
    commitStrokes(nextSnapshot);
  }, [cancelTrial, commitStrokes]);

  const handleClear = () => {
    if (strokesRef.current.length === 0) {
      return;
    }
    cancelTrial();
    setTrialVerdict(null);
    playSumoSfx("tick");
    pushUndoSnapshot(strokesRef.current);
    commitStrokes([], false);
    if (!baseRikishiName) {
      clearDrawDraft(draftKey);
    }
  };

  const handleCycleTemplate = () => {
    const next = getNextDrawTemplate(templateId);
    playSumoSfx("tick");
    setTemplateId(next.id);
    setTrialVerdict(next.hint);
  };

  // PC keyboard shortcuts: Ctrl/Cmd+Z for Undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y for Redo
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        confirmOpen ||
        activePointerIdRef.current !== null ||
        document.querySelector("dialog[open]") !== null ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === "z" && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if ((lower === "z" && event.shiftKey) || lower === "y") {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmOpen, handleUndo, handleRedo]);

  const handleTrialDrop = async () => {
    const validStrokes = strokesRef.current.filter((s) => s.pts.length >= 2);
    if (!analysis.canEnter || validStrokes.length === 0) {
      setTrialVerdict(`インク ${MIN_INK_PERCENT}% 以上描いてから試そう！`);
      return;
    }
    cancelTrial();
    const runId = trialRunIdRef.current;
    playSumoSfx("taiko");

    const { runClientTrialDrop } = await import("@/lib/clientTrialPhysics");
    if (trialRunIdRef.current !== runId) {
      return;
    }

    const result = runClientTrialDrop(validStrokes);
    setTrialVerdict(result.verdict);
    if (result.frames.length === 0) {
      return;
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setTrialPose(result.frames[result.frames.length - 1] ?? null);
      return;
    }
    const startTime = performance.now();
    const stepAnim = (now: number) => {
      if (trialRunIdRef.current !== runId || document.hidden) {
        cancelTrial();
        return;
      }
      const frameIdx = Math.floor(((now - startTime) / 1000) * 60);
      if (frameIdx >= result.frames.length) {
        trialRafRef.current = null;
        setTrialPose(null);
        return;
      }
      setTrialPose(result.frames[frameIdx] ?? null);
      trialRafRef.current = requestAnimationFrame(stepAnim);
    };
    trialRafRef.current = requestAnimationFrame(stepAnim);
  };

  const handleOpenConfirm = () => {
    if (!canSubmit) {
      return;
    }
    if (!authorLoadedRef.current) {
      authorLoadedRef.current = true;
      const saved = readSavedAuthorName();
      if (saved) {
        setAuthorName(saved);
      }
    }
    finishActiveStroke();
    cancelTrial();
    setSubmitError(null);
    playSumoSfx("hyoshigi");
    setConfirmOpen(true);
  };

  const handleBattleSubmit = async () => {
    const validStrokes = strokesRef.current.filter((s) => s.pts.length >= 2);
    if (submitting || !canSubmit || validStrokes.length === 0) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    saveAuthorName(authorName);
    playSumoSfx("taiko");
    notifyNavigationStart("立ち合い準備中…");

    try {
      const result = await onEnterBattle({
        pageToken,
        mode,
        strokes: validStrokes,
        shikona,
        authorName,
        targetWeightClass,
        targetRikishiId: targetOpponent?.id ?? null,
      });
      if (!result.ok) {
        notifyNavigationEnd();
        setSubmitError(result.error);
        setSubmitting(false);
        return;
      }
      if (!baseRikishiName) {
        clearDrawDraft(draftKey);
      }
      router.push(`/battle/${encodeURIComponent(result.data.id)}`);
    } catch {
      notifyNavigationEnd();
      setSubmitError("通信エラーが発生しました。もう一度お試しください");
      setSubmitting(false);
    }
  };

  const classLabel = analysis.weightClass
    ? WEIGHT_CLASS_META[analysis.weightClass].label
    : "もっと描こう";
  const classHint = analysis.weightClass
    ? analysis.cogBalanced
      ? "重心安定◎"
      : "重心やや傾き"
    : `インク ${MIN_INK_PERCENT}% 以上で土俵入り`;

  const baseModeCaption =
    mode === "yokozuna" && targetOpponent
      ? `横綱特攻: ${targetOpponent.name}（上限${maxInkPercent}%）· 先着1名で金星`
      : mode === "challenge" && targetOpponent
        ? `指名挑戦: ${targetOpponent.name}（上限${maxInkPercent}%）`
        : "勝ち抜き場所（描いたインク量で階級自動判定）";

  const modeCaption = overInkCap
    ? `インク超過（上限${maxInkPercent}%）—「戻す」か「全消し」で調整しよう`
    : baseRikishiName
      ? `${baseModeCaption} · 改良元「${baseRikishiName}」`
      : baseModeCaption;

  const backHref =
    mode === "yokozuna"
      ? `/yokozuna?class=${targetWeightClass ?? "mid"}`
      : mode === "challenge" && targetOpponent
        ? `/c/${encodeURIComponent(targetOpponent.id)}`
        : "/";

  return (
    <section className={styles.root} aria-label="お絵描きスタジオ">
      <div className={styles.statusCard}>
        <div className={styles.statusRow}>
          <div className={styles.statusLeft}>
            <Link href={backHref} prefetch={false} className={styles.backChip}>
              <ArrowLeftIcon size={14} />
              <span>戻る</span>
            </Link>
            <span className={styles.classBadge} data-testid="draw-class-label">
              {classLabel}
            </span>
            <span
              className={`${styles.classHint} ${
                analysis.weightClass
                  ? analysis.cogBalanced
                    ? styles.hintBalanced
                    : styles.hintTippy
                  : ""
              }`}
              data-testid="draw-balance-hint"
            >
              {classHint}
            </span>
          </div>
          <span className={styles.pctLabel} data-testid="draw-ink-pct">
            {analysis.inkPercent.toFixed(0)}% / {maxInkPercent}%
          </span>
        </div>
        <div className={`${styles.meterTrack} ${capPulsing ? styles.meterTrackCapPulse : ""}`}>
          <progress
            className={styles.meterProgress}
            aria-label="消費インク量"
            value={Math.round(analysis.inkPercent)}
            max={maxInkPercent}
          />
          <div
            className={styles.meterFill}
            style={{ width: `${Math.min(100, analysis.inkPercent)}%` }}
          />
          <div className={styles.tick30} aria-hidden="true" />
          <div className={styles.tick65} aria-hidden="true" />
          {maxInkPercent < 100 ? (
            <div
              className={styles.capLine}
              style={{ left: `${maxInkPercent}%` }}
              aria-hidden="true"
            />
          ) : null}
        </div>
        <div className={styles.meterLegend}>
          <span>軽量(~30%)</span>
          <span>中量(~65%)</span>
          <span>ヘビー(~100%)</span>
        </div>
        <div
          className={`${styles.modeBar} ${overInkCap ? styles.modeBarOverCap : ""}`}
          data-testid="draw-mode-caption"
        >
          {modeCaption}
        </div>
      </div>

      <div ref={wrapRef} className={styles.canvasWrap}>
        <canvas
          ref={canvasRef}
          data-testid="draw-canvas"
          aria-label="力士のお絵描きキャンバス（右側が正面）"
          className={styles.canvas}
          style={{ width: canvasCssSize, height: canvasCssSize }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
        />

        {/* Non-blocking facing orientation cues */}
        <span className={styles.facingBack} aria-hidden="true" data-testid="draw-facing-back">
          背中
        </span>

        <div className={styles.facingFrontRail} aria-hidden="true" data-testid="draw-facing-front">
          <span className={styles.facingFrontBadge}>
            <span>正面</span>
            <ArrowRightIcon size={12} />
          </span>
          <span className={styles.facingOppHint}>← 相手</span>
        </div>

        {strokes.length === 0 && templateId === "none" ? (
          <div className={styles.emptyGuide} aria-hidden="true">
            <svg viewBox="0 0 120 96" width={108} height={86} className={styles.emptyGuideSvg}>
              <circle
                cx="64"
                cy="24"
                r="12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeDasharray="4 3"
              />
              <path
                d="M36 66 C38 42 74 38 82 54 L96 48 M78 66 L94 74 M44 68 L36 86 M66 68 L74 86"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray="4 3"
              />
              <path
                d="M84 26 L108 26 M102 20 L108 26 L102 32"
                fill="none"
                stroke="#c9312b"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className={styles.emptyGuideText}>右向き（正面 →）で描こう</span>
          </div>
        ) : null}

        <div className={styles.overlayTopRight}>
          <button
            type="button"
            className={`${styles.overlayBtn} ${showCog ? styles.overlayBtnActive : ""}`}
            onClick={() => setShowCog((v) => !v)}
            aria-pressed={showCog}
          >
            重心◎
          </button>
          <button
            type="button"
            className={`${styles.overlayBtn} ${templateId !== "none" ? styles.overlayBtnActive : ""}`}
            onClick={handleCycleTemplate}
            aria-pressed={templateId !== "none"}
            data-testid="draw-template-btn"
          >
            {templateId === "none" ? "型紙" : templateSpec.label}
          </button>
          {targetOpponent ? (
            <button
              type="button"
              className={`${styles.overlayBtn} ${showGhost ? styles.overlayBtnActive : ""}`}
              onClick={() => setShowGhost((v) => !v)}
              aria-pressed={showGhost}
            >
              相手比較
            </button>
          ) : null}
          <button type="button" className={styles.overlayBtn} onClick={handleTrialDrop}>
            試落
          </button>
        </div>

        {trialVerdict ? (
          <output className={styles.verdictToast} aria-live="polite" data-testid="trial-verdict">
            {trialVerdict}
          </output>
        ) : null}
      </div>

      <div className={styles.toolDeck}>
        <fieldset className={styles.toolRow3} aria-label="インク材質">
          <button
            type="button"
            aria-pressed={material === "black"}
            className={`${styles.toolBtn} ${material === "black" ? styles.matBlackActive : ""}`}
            onClick={() => setMaterial("black")}
          >
            <span className={`${styles.inkDot} ${styles.inkDotBlack}`} aria-hidden="true" />
            <span>黒・標準</span>
          </button>
          <button
            type="button"
            aria-pressed={material === "red"}
            className={`${styles.toolBtn} ${material === "red" ? styles.matRedActive : ""}`}
            onClick={() => setMaterial("red")}
          >
            <span className={`${styles.inkDot} ${styles.inkDotRubber}`} aria-hidden="true" />
            <span>赤・ゴム</span>
          </button>
          <button
            type="button"
            aria-pressed={material === "blue"}
            className={`${styles.toolBtn} ${material === "blue" ? styles.matBlueActive : ""}`}
            onClick={() => setMaterial("blue")}
          >
            <span className={`${styles.inkDot} ${styles.inkDotIce}`} aria-hidden="true" />
            <span>青・氷</span>
          </button>
        </fieldset>

        <div className={styles.toolRow4}>
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.toolBtnCompact}`}
            onClick={handleFlipHorizontal}
            disabled={strokes.length === 0}
            aria-label="描いた力士を左右反転する"
            data-testid="draw-flip-btn"
          >
            <FlipIcon size={14} />
            <span>反転</span>
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.toolBtnCompact}`}
            onClick={handleUndo}
            disabled={!canUndo}
            title="戻す (Ctrl+Z)"
            data-testid="draw-undo-btn"
          >
            <UndoIcon size={14} />
            <span>戻す</span>
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.toolBtnCompact}`}
            onClick={handleRedo}
            disabled={!canRedo}
            title="やり直す (Ctrl+Shift+Z)"
            data-testid="draw-redo-btn"
          >
            <RedoIcon size={14} />
            <span>やり直す</span>
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.toolBtnCompact}`}
            onClick={handleClear}
            disabled={strokes.length === 0}
            data-testid="draw-clear-btn"
          >
            <TrashIcon size={14} />
            <span>全消し</span>
          </button>
        </div>
      </div>

      <button
        type="button"
        className={styles.submitCta}
        disabled={!canSubmit}
        onClick={handleOpenConfirm}
        data-testid="draw-complete-btn"
      >
        {overInkCap
          ? `インク上限（${maxInkPercent}%）超過 — 「戻す」で調整`
          : analysis.canEnter
            ? mode === "yokozuna"
              ? "特攻完成！横綱へ挑む"
              : "完成！土俵入りへ"
            : `もう少し描こう！（${MIN_INK_PERCENT}%以上）`}
      </button>

      <SumoDialog
        open={confirmOpen}
        title="土俵入り確認"
        onClose={() => {
          if (!submitting) {
            setConfirmOpen(false);
          }
        }}
      >
        <div className={styles.confirmGrid}>
          <div className={styles.confirmPreview}>
            <RikishiPreview strokes={strokes} size={74} label={shikona} />
          </div>
          <div className={styles.statList}>
            <div className={styles.statRow}>
              <div className={styles.statHead}>
                <span>階級：{classLabel}</span>
                <span>{analysis.inkPercent.toFixed(0)}%</span>
              </div>
            </div>
            <div className={styles.statRow}>
              <div className={styles.statHead}>
                <span>重さ</span>
                <span>{analysis.massScore}</span>
              </div>
              <div className={styles.statBar}>
                <div className={styles.statBarFill} style={{ width: `${analysis.massScore}%` }} />
              </div>
            </div>
            <div className={styles.statRow}>
              <div className={styles.statHead}>
                <span>安定性</span>
                <span>{analysis.stabilityScore}</span>
              </div>
              <div className={styles.statBar}>
                <div
                  className={styles.statBarFill}
                  style={{ width: `${analysis.stabilityScore}%` }}
                />
              </div>
            </div>
            <div className={styles.statRow}>
              <div className={styles.statHead}>
                <span>機敏さ</span>
                <span>{analysis.agilityScore}</span>
              </div>
              <div className={styles.statBar}>
                <div
                  className={styles.statBarFill}
                  style={{ width: `${analysis.agilityScore}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="shikona-input" className={styles.fieldLabel}>
            しこ名（そのまま即出陣OK）
          </label>
          <div className={styles.inputRow}>
            <input
              id="shikona-input"
              type="text"
              maxLength={MAX_SHIKONA_LENGTH}
              value={shikona}
              onChange={(e) => setShikona(e.target.value)}
              className={styles.textInput}
            />
            <button
              type="button"
              className={styles.shuffleBtn}
              onClick={() => setShikona(generateRandomShikona())}
              aria-label="しこ名をランダム変更"
            >
              おまかせ
            </button>
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="author-input" className={styles.fieldLabel}>
            親方名（番付・金星刻印用 / 任意）
          </label>
          <input
            id="author-input"
            type="text"
            maxLength={MAX_AUTHOR_LENGTH}
            placeholder="名無しの親方"
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            className={styles.textInput}
          />
        </div>

        {submitError ? (
          <div className={styles.errorBox} role="alert">
            {submitError}
          </div>
        ) : null}

        <button
          type="button"
          className={styles.submitCta}
          disabled={submitting}
          onClick={handleBattleSubmit}
          data-testid="start-battle-btn"
        >
          {submitting ? "立ち合い準備中…" : "はっけよい！（取組開始）"}
        </button>
      </SumoDialog>
    </section>
  );
}
