import { drawStrokesOnContext } from "./sumoCanvas";
import type { BattlePhase, Kimarite, MatchDetailDto, MatchSide, ReplayFrame } from "./types";

const STAGE_DRAW_SCALE = 0.5;
const STROKE_THICKNESS_STAGE = 7;
const DOHYO_THICKNESS = 22;

export interface InterpolatedBattleFrame {
  readonly tMs: number;
  readonly eastX: number;
  readonly eastY: number;
  readonly eastAngle: number;
  readonly westX: number;
  readonly westY: number;
  readonly westAngle: number;
  readonly dohyoTilt: number;
  readonly phase: BattlePhase;
  readonly impact: number;
}

export interface CheerParticle {
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly size: number;
  readonly alpha: number;
  readonly rotation: number;
}

export interface BattleStageRenderOptions {
  readonly match: MatchDetailDto;
  readonly frame: InterpolatedBattleFrame;
  readonly reducedMotion?: boolean;
  readonly cheers?: readonly CheerParticle[];
  readonly kimariteStamp?: {
    readonly kimarite: Kimarite;
    readonly winnerSide: MatchSide;
    readonly isKinboshi: boolean;
    readonly progress: number;
  } | null;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function tupleToFrame(f: ReplayFrame): InterpolatedBattleFrame {
  return {
    tMs: f[0],
    eastX: f[1],
    eastY: f[2],
    eastAngle: f[3],
    westX: f[4],
    westY: f[5],
    westAngle: f[6],
    dohyoTilt: f[7],
    phase: f[8],
    impact: f[9],
  };
}

/**
 * Smoothly interpolates compact 30fps server replay keyframes for 60fps Canvas rendering.
 */
export function interpolateReplayFrame(
  frames: readonly ReplayFrame[],
  timeMs: number,
): InterpolatedBattleFrame {
  if (frames.length === 0) {
    return {
      tMs: 0,
      eastX: 168,
      eastY: 220,
      eastAngle: 0,
      westX: 312,
      westY: 220,
      westAngle: 0,
      dohyoTilt: 0,
      phase: 1,
      impact: 0,
    };
  }
  const first = frames[0]!;
  if (frames.length === 1 || timeMs <= first[0]) {
    return tupleToFrame(first);
  }
  const last = frames[frames.length - 1]!;
  if (timeMs >= last[0]) {
    return tupleToFrame(last);
  }

  // Binary search for surrounding keyframe interval
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]![0] <= timeMs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = frames[lo]!;
  const b = frames[hi]!;
  const span = Math.max(1, b[0] - a[0]);
  const alpha = Math.max(0, Math.min(1, (timeMs - a[0]) / span));

  return {
    tMs: timeMs,
    eastX: lerp(a[1], b[1], alpha),
    eastY: lerp(a[2], b[2], alpha),
    eastAngle: lerpAngle(a[3], b[3], alpha),
    westX: lerp(a[4], b[4], alpha),
    westY: lerp(a[5], b[5], alpha),
    westAngle: lerpAngle(a[6], b[6], alpha),
    dohyoTilt: lerp(a[7], b[7], alpha),
    phase: alpha < 0.5 ? a[8] : b[8],
    impact: Math.max(a[9], b[9] * alpha),
  };
}

function drawTassel(ctx: CanvasRenderingContext2D, x: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(x - 6, 0, 12, 18);
  ctx.beginPath();
  ctx.moveTo(x - 8, 18);
  ctx.lineTo(x + 8, 18);
  ctx.lineTo(x + 11, 38);
  ctx.lineTo(x - 11, 38);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#b58900";
  ctx.fillRect(x - 7, 15, 14, 4);
  ctx.restore();
}

function drawImpactSparks(
  ctx: CanvasRenderingContext2D,
  midX: number,
  midY: number,
  intensity: number,
  seedMs: number,
): void {
  const rays = 8;
  const radius = 14 + intensity * 30;
  ctx.save();
  ctx.translate(midX, midY);
  ctx.strokeStyle = intensity > 0.6 ? "#c62828" : "#b58900";
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  for (let i = 0; i < rays; i += 1) {
    const a = (i / rays) * Math.PI * 2 + (seedMs % 360) * 0.01;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.stroke();
  }
  ctx.restore();
}

function drawKimariteOverlay(
  ctx: CanvasRenderingContext2D,
  stageWidth: number,
  stageHeight: number,
  stamp: NonNullable<BattleStageRenderOptions["kimariteStamp"]>,
): void {
  const p = Math.max(0, Math.min(1, stamp.progress));
  const scale = 1.45 - 0.45 * Math.min(1, p * 1.8);

  ctx.save();
  ctx.fillStyle = `rgba(31, 25, 22, ${0.42 * Math.min(1, p * 2)})`;
  ctx.fillRect(0, 0, stageWidth, stageHeight);

  ctx.translate(stageWidth / 2, stageHeight * 0.44);
  ctx.scale(scale, scale);

  // Diagonal calligraphy sash
  ctx.fillStyle = stamp.isKinboshi ? "#b58900" : "#c62828";
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.rect(-190, -54, 380, 108);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fffdf7";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 18px "Hiragino Mincho ProN", "Yu Mincho", serif';
  const subLabel = stamp.isKinboshi
    ? "★ 金星獲得！決まり手 ★"
    : stamp.winnerSide === "east"
      ? "東の勝ち！ 決まり手"
      : "西の勝ち！ 決まり手";
  ctx.fillText(subLabel, 0, -26);

  ctx.font = '900 44px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(stamp.kimarite, 0, 18);
  ctx.restore();
}

/**
 * Renders one 2D sumo battle frame aligned identically with server Matter.js body coordinates.
 */
export function renderBattleStageFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: BattleStageRenderOptions,
): void {
  const { match, frame, reducedMotion = false, cheers, kimariteStamp } = options;
  const { stageWidth, stageHeight, dohyoY, dohyoHalfWidth, eastOffset, westOffset } = match.replay;

  const scaleX = width / stageWidth;
  const scaleY = height / stageHeight;
  const uniformScale = Math.min(scaleX, scaleY);
  const padX = (width - stageWidth * uniformScale) / 2;
  const padY = (height - stageHeight * uniformScale) / 2;

  // Washi paper backdrop
  ctx.save();
  ctx.fillStyle = frame.phase === 3 ? "#f6e7d4" : "#f7f1e3";
  ctx.fillRect(0, 0, width, height);

  // Subtle vertical washi framing border
  ctx.translate(padX, padY);
  ctx.scale(uniformScale, uniformScale);

  // Camera impact shake (disabled under prefers-reduced-motion)
  if (!reducedMotion && frame.impact > 0.08) {
    const amp = Math.min(7, frame.impact * 7);
    const sx = Math.sin(frame.tMs * 0.17) * amp;
    const sy = Math.cos(frame.tMs * 0.23) * amp * 0.7;
    ctx.translate(sx, sy);
  }

  // Subtle dojo wall wood stripes
  ctx.strokeStyle = "rgba(181, 169, 148, 0.3)";
  ctx.lineWidth = 1;
  for (let x = 40; x < stageWidth; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, stageHeight);
    ctx.stroke();
  }

  // Hanging tsuri-yane tassels
  drawTassel(ctx, 42, "#512da8");
  drawTassel(ctx, stageWidth - 42, "#c62828");

  // Phase 3 sudden-death warning ring glow
  if (frame.phase === 3) {
    ctx.save();
    ctx.fillStyle = "rgba(198, 40, 40, 0.08)";
    ctx.fillRect(0, 0, stageWidth, stageHeight);
    ctx.restore();
  }

  // Pit / out-of-bounds floor guide
  ctx.fillStyle = "#e6dac4";
  ctx.fillRect(0, dohyoY + 34, stageWidth, stageHeight - (dohyoY + 34));

  // Rotating Dohyo plank
  ctx.save();
  ctx.translate(stageWidth / 2, dohyoY);
  ctx.rotate(frame.dohyoTilt);

  // Clay base
  ctx.fillStyle = "#c9ab78";
  ctx.strokeStyle = "#5c4529";
  ctx.lineWidth = 3;
  ctx.fillRect(-dohyoHalfWidth, -DOHYO_THICKNESS / 2, dohyoHalfWidth * 2, DOHYO_THICKNESS);
  ctx.strokeRect(-dohyoHalfWidth, -DOHYO_THICKNESS / 2, dohyoHalfWidth * 2, DOHYO_THICKNESS);

  // Center shikiri-sen lines
  ctx.strokeStyle = "#fffdf7";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-24, -DOHYO_THICKNESS / 2 + 2);
  ctx.lineTo(-24, -DOHYO_THICKNESS / 2 + 9);
  ctx.moveTo(24, -DOHYO_THICKNESS / 2 + 2);
  ctx.lineTo(24, -DOHYO_THICKNESS / 2 + 9);
  ctx.stroke();

  // Straw tawara edge bumpers
  ctx.fillStyle = frame.phase === 3 ? "#c62828" : "#9c7c48";
  ctx.strokeStyle = "#1f1916";
  ctx.lineWidth = 2;
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.arc(side * dohyoHalfWidth, -DOHYO_THICKNESS / 2 + 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // East fighter (player / challenger)
  ctx.save();
  ctx.translate(frame.eastX, frame.eastY);
  ctx.rotate(frame.eastAngle);
  drawStrokesOnContext(ctx, match.east.strokes, {
    scale: STAGE_DRAW_SCALE,
    mirrorX: false,
    offsetX: eastOffset[0],
    offsetY: eastOffset[1],
    lineWidth: STROKE_THICKNESS_STAGE,
  });
  ctx.restore();

  // West fighter (defender, mirrored)
  ctx.save();
  ctx.translate(frame.westX, frame.westY);
  ctx.rotate(frame.westAngle);
  drawStrokesOnContext(ctx, match.west.strokes, {
    scale: STAGE_DRAW_SCALE,
    mirrorX: true,
    offsetX: westOffset[0],
    offsetY: westOffset[1],
    lineWidth: STROKE_THICKNESS_STAGE,
  });
  ctx.restore();

  // Subtle East/West floating floor tags so viewers can track fighters even during flips
  ctx.save();
  ctx.font = '800 12px "Hiragino Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.fillStyle = "#c62828";
  ctx.fillText(
    "東",
    Math.max(18, Math.min(stageWidth - 18, frame.eastX)),
    Math.max(24, frame.eastY - 62),
  );
  ctx.fillStyle = "#1a5dc9";
  ctx.fillText(
    "西",
    Math.max(18, Math.min(stageWidth - 18, frame.westX)),
    Math.max(24, frame.westY - 62),
  );
  ctx.restore();

  // Impact clash sparks
  if (frame.impact > 0.12) {
    drawImpactSparks(
      ctx,
      (frame.eastX + frame.westX) / 2,
      (frame.eastY + frame.westY) / 2,
      frame.impact,
      frame.tMs,
    );
  }

  // Cheer confetti particles (pure visual flourish)
  if (cheers && cheers.length > 0) {
    for (const p of cheers) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, (p.size * 2) / 3);
      ctx.restore();
    }
  }

  // Kimarite brush cut-in stamp
  if (kimariteStamp) {
    drawKimariteOverlay(ctx, stageWidth, stageHeight, kimariteStamp);
  }

  ctx.restore();
}
