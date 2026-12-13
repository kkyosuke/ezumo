"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SumoDialog } from "@/components/SumoDialog";
import { readSavedAuthorName, saveAuthorName } from "@/lib/authorStorage";
import { runClientTrialDrop, type TrialDropFrame } from "@/lib/clientTrialPhysics";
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
import { generateRandomShikona, MAX_AUTHOR_LENGTH, MAX_SHIKONA_LENGTH } from "@/lib/shikona";
import { playSumoSfx } from "@/lib/sumoAudio";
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

interface DrawStudioProps {
  readonly pageToken: string;
  readonly mode: MatchMode;
  readonly targetWeightClass: WeightClass | null;
  readonly targetOpponent: RikishiPublicDto | null;
  readonly initialShikona: string;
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

export function DrawStudio({
  pageToken,
  mode,
  targetWeightClass,
  targetOpponent,
  initialShikona,
  onEnterBattle,
}: DrawStudioProps) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [strokes, setStrokes] = useState<InkStroke[]>([]);
  const [material, setMaterial] = useState<InkMaterial>("black");
  const [showCog, setShowCog] = useState(true);
  const [showGhost, setShowGhost] = useState(Boolean(targetOpponent));
  const [canvasCssSize, setCanvasCssSize] = useState(280);

  const [trialVerdict, setTrialVerdict] = useState<string | null>(null);
  const [trialPose, setTrialPose] = useState<TrialDropFrame | null>(null);
  const trialRafRef = useRef<number | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [shikona, setShikona] = useState(initialShikona);
  const [authorName, setAuthorName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const drawingRef = useRef(false);
  const activeLengthRef = useRef(0);
  const lastClassRef = useRef<WeightClass | null>(null);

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

  useEffect(() => {
    setAuthorName(readSavedAuthorName());
  }, []);

  useEffect(() => {
    activeLengthRef.current = analysis.totalLengthPx;
    if (
      analysis.weightClass &&
      lastClassRef.current &&
      analysis.weightClass !== lastClassRef.current
    ) {
      playSumoSfx("classUp");
    }
    lastClassRef.current = analysis.weightClass;
  }, [analysis.totalLengthPx, analysis.weightClass]);

  const cancelTrial = useCallback(() => {
    if (trialRafRef.current !== null) {
      cancelAnimationFrame(trialRafRef.current);
      trialRafRef.current = null;
    }
    setTrialPose(null);
  }, []);

  useEffect(() => {
    return () => {
      cancelTrial();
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
      const side = Math.max(180, Math.floor(Math.min(rect.width - 8, rect.height - 8)));
      setCanvasCssSize(side);
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Render canvas whenever strokes/options/size/trialPose change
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
      trialPose,
    });
  }, [canvasCssSize, strokes, analysis, showCog, targetOpponent, showGhost, trialPose]);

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
    if (activeLengthRef.current >= maxLengthPx || strokes.length >= MAX_STROKES) {
      return;
    }
    const pt = toCanvasCoord(event.clientX, event.clientY);
    if (!pt) {
      return;
    }
    cancelTrial();
    setTrialVerdict(null);
    drawingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    setStrokes((prev) => [...prev, { mat: material, pts: [pt] }]);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) {
      return;
    }
    const pt = toCanvasCoord(event.clientX, event.clientY);
    if (!pt) {
      return;
    }
    setStrokes((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.pts.length >= MAX_POINTS_PER_STROKE) {
        return prev;
      }
      const prevPt = last.pts[last.pts.length - 1]!;
      const segLen = Math.hypot(pt[0] - prevPt[0], pt[1] - prevPt[1]);
      if (segLen < 3.5) {
        return prev;
      }
      if (activeLengthRef.current + segLen > maxLengthPx) {
        const remaining = maxLengthPx - activeLengthRef.current;
        drawingRef.current = false;
        if (remaining <= 1) {
          return prev;
        }
        const ratio = remaining / segLen;
        const clampedPt: StrokePoint = [
          Math.round((prevPt[0] + (pt[0] - prevPt[0]) * ratio) * 10) / 10,
          Math.round((prevPt[1] + (pt[1] - prevPt[1]) * ratio) * 10) / 10,
        ];
        activeLengthRef.current = maxLengthPx;
        const updated = prev.slice(0, -1);
        updated.push({ mat: last.mat, pts: [...last.pts, clampedPt] });
        return updated;
      }
      activeLengthRef.current += segLen;
      const updated = prev.slice(0, -1);
      updated.push({ mat: last.mat, pts: [...last.pts, pt] });
      return updated;
    });
  };

  const handlePointerEnd = () => {
    drawingRef.current = false;
  };

  const handleUndo = () => {
    cancelTrial();
    setTrialVerdict(null);
    playSumoSfx("tick");
    setStrokes((prev) => {
      const next = prev.slice(0, -1);
      activeLengthRef.current = analyzeStrokes(next).totalLengthPx;
      return next;
    });
  };

  const handleClear = () => {
    cancelTrial();
    setTrialVerdict(null);
    playSumoSfx("tick");
    activeLengthRef.current = 0;
    setStrokes([]);
  };

  const handleTrialDrop = () => {
    if (!analysis.canEnter) {
      setTrialVerdict(`インク ${MIN_INK_PERCENT}% 以上描いてから試そう！`);
      return;
    }
    cancelTrial();
    playSumoSfx("taiko");
    const result = runClientTrialDrop(strokes);
    setTrialVerdict(result.verdict);
    if (result.frames.length === 0) {
      return;
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setTrialPose(result.frames[result.frames.length - 1] ?? null);
      return;
    }
    let idx = 0;
    const stepAnim = () => {
      if (document.hidden) {
        cancelTrial();
        return;
      }
      if (idx >= result.frames.length) {
        trialRafRef.current = null;
        setTrialPose(null);
        return;
      }
      setTrialPose(result.frames[idx] ?? null);
      idx += 2;
      trialRafRef.current = requestAnimationFrame(stepAnim);
    };
    trialRafRef.current = requestAnimationFrame(stepAnim);
  };

  const handleOpenConfirm = () => {
    if (!analysis.canEnter) {
      return;
    }
    cancelTrial();
    setSubmitError(null);
    playSumoSfx("hyoshigi");
    setConfirmOpen(true);
  };

  const handleBattleSubmit = async () => {
    if (submitting || !analysis.canEnter) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    saveAuthorName(authorName);
    playSumoSfx("taiko");

    try {
      const result = await onEnterBattle({
        pageToken,
        mode,
        strokes,
        shikona,
        authorName,
        targetWeightClass,
        targetRikishiId: targetOpponent?.id ?? null,
      });
      if (!result.ok) {
        setSubmitError(result.error);
        setSubmitting(false);
        return;
      }
      router.push(`/battle/${encodeURIComponent(result.data.id)}`);
    } catch {
      setSubmitError("通信エラーが発生しました。もう一度お試しください");
      setSubmitting(false);
    }
  };

  const classLabel = analysis.weightClass
    ? WEIGHT_CLASS_META[analysis.weightClass].label
    : "もっと描こう";
  const classHint = analysis.weightClass
    ? WEIGHT_CLASS_META[analysis.weightClass].tagline
    : `インク ${MIN_INK_PERCENT}% 以上で土俵入り`;

  const modeCaption =
    mode === "yokozuna" && targetOpponent
      ? `横綱特攻: ${targetOpponent.name}（上限${maxInkPercent}%）`
      : mode === "challenge" && targetOpponent
        ? `指名挑戦: ${targetOpponent.name}（上限${maxInkPercent}%）`
        : "勝ち抜き場所（階級自動判定）";

  return (
    <section className={styles.root} aria-label="お絵描きスタジオ">
      <div className={styles.statusCard}>
        <div className={styles.statusRow}>
          <div className={styles.statusLeft}>
            <Link href="/" prefetch={false} className={styles.backChip}>
              ← 戻る
            </Link>
            <span className={styles.classBadge} data-testid="draw-class-label">
              {classLabel}
            </span>
            <span className={styles.classHint}>{classHint}</span>
          </div>
          <span className={styles.pctLabel} data-testid="draw-ink-pct">
            {analysis.inkPercent.toFixed(0)}% / {maxInkPercent}%
          </span>
        </div>
        <div
          className={styles.meterTrack}
          role="progressbar"
          aria-label="消費インク量"
          aria-valuenow={Math.round(analysis.inkPercent)}
          aria-valuemin={0}
          aria-valuemax={maxInkPercent}
        >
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
        <div className={styles.modeBar} data-testid="draw-mode-caption">
          {modeCaption}
        </div>
      </div>

      <div ref={wrapRef} className={styles.canvasWrap}>
        <canvas
          ref={canvasRef}
          data-testid="draw-canvas"
          className={styles.canvas}
          style={{ width: canvasCssSize, height: canvasCssSize }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        />
        <div className={styles.overlayTopRight}>
          <button
            type="button"
            className={`${styles.overlayBtn} ${showCog ? styles.overlayBtnActive : ""}`}
            onClick={() => setShowCog((v) => !v)}
            aria-pressed={showCog}
          >
            重心◎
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
          <div className={styles.verdictToast} data-testid="trial-verdict">
            {trialVerdict}
          </div>
        ) : null}
      </div>

      <div className={styles.toolRow}>
        <div className={styles.matGroup} role="radiogroup" aria-label="インク材質">
          <button
            type="button"
            role="radio"
            aria-checked={material === "black"}
            className={`${styles.toolBtn} ${material === "black" ? styles.matBlackActive : ""}`}
            onClick={() => setMaterial("black")}
          >
            黒・標準
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={material === "red"}
            className={`${styles.toolBtn} ${material === "red" ? styles.matRedActive : ""}`}
            onClick={() => setMaterial("red")}
          >
            赤・ゴム
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={material === "blue"}
            className={`${styles.toolBtn} ${material === "blue" ? styles.matBlueActive : ""}`}
            onClick={() => setMaterial("blue")}
          >
            青・氷
          </button>
        </div>
        <div className={styles.editGroup}>
          <button type="button" className={styles.toolBtn} onClick={handleUndo}>
            戻す
          </button>
          <button type="button" className={styles.toolBtn} onClick={handleClear}>
            全消し
          </button>
        </div>
      </div>

      <button
        type="button"
        className={styles.submitCta}
        disabled={!analysis.canEnter}
        onClick={handleOpenConfirm}
        data-testid="draw-complete-btn"
      >
        {analysis.canEnter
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
