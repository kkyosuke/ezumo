import { DRAW_CANVAS_SIZE } from "./inkPhysics";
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

export type BattleParticleKind = "dust" | "ink" | "rubber" | "ice" | "zabuton";

export interface BattleParticle {
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly size: number;
  readonly alpha: number;
  readonly rotation: number;
  readonly kind: BattleParticleKind;
}

export interface ShockwaveRing {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: string;
  readonly alpha: number;
}

export interface BattleCallout {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly rotation: number;
  readonly alpha: number;
  readonly scale: number;
}

export interface FighterTrailPose {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly alpha: number;
}

export interface BattleOpeningBanner {
  readonly text: string;
  readonly accent: "ink" | "vermilion";
  readonly progress: number;
}

interface BattleVfxState {
  readonly cameraZoom?: number;
  readonly cameraFocusX?: number;
  readonly cameraFocusY?: number;
  readonly shakeX?: number;
  readonly shakeY?: number;
  readonly tontonOffsetY?: number;
  readonly flashAlpha?: number;
  readonly speedLinesAlpha?: number;
  readonly shockwaves?: readonly ShockwaveRing[];
  readonly particles?: readonly BattleParticle[];
  readonly callouts?: readonly BattleCallout[];
  readonly eastTrails?: readonly FighterTrailPose[];
  readonly westTrails?: readonly FighterTrailPose[];
  readonly openingBanner?: BattleOpeningBanner | null;
}

export interface BattleStageRenderOptions {
  readonly match: MatchDetailDto;
  readonly frame: InterpolatedBattleFrame;
  readonly reducedMotion?: boolean;
  readonly vfx?: BattleVfxState | null;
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
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = "#e5a000";
  ctx.fillRect(x - 7, 15, 14, 4);
  ctx.restore();
}

function drawGyojiGunbai(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  dohyoY: number,
  tMs: number,
  reducedMotion: boolean,
): void {
  const sway = reducedMotion ? 0 : Math.sin(tMs * 0.008) * 0.14;
  ctx.save();
  ctx.translate(centerX, dohyoY - 96);
  ctx.rotate(sway);
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = "#5c4529";
  ctx.fillRect(-3, 8, 6, 26);
  ctx.beginPath();
  ctx.ellipse(0, 0, 17, 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#c9312b";
  ctx.fill();
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawAudienceSilhouettes(
  ctx: CanvasRenderingContext2D,
  stageWidth: number,
  dohyoY: number,
  tMs: number,
  excitement: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  ctx.fillStyle = "rgba(92, 80, 71, 0.13)";
  const step = 36;
  const count = Math.ceil(stageWidth / step) + 1;
  const amp = reducedMotion ? 0 : 2 + excitement * 4;
  for (let i = 0; i < count; i += 1) {
    const x = i * step + 12;
    const bob = Math.sin(tMs * 0.009 + i * 1.1) * amp;
    const baseY = dohyoY + 34 + bob;
    ctx.beginPath();
    ctx.arc(x, baseY, 13, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, baseY - 14, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawImpactSparks(
  ctx: CanvasRenderingContext2D,
  midX: number,
  midY: number,
  intensity: number,
  seedMs: number,
): void {
  const rays = intensity > 0.55 ? 10 : 8;
  const radius = 16 + intensity * 36;
  ctx.save();
  ctx.translate(midX, midY);
  ctx.strokeStyle = intensity > 0.55 ? "#c9312b" : "#e5a000";
  ctx.lineWidth = intensity > 0.55 ? 3 : 2.4;
  ctx.lineCap = "round";
  for (let i = 0; i < rays; i += 1) {
    const a = (i / rays) * Math.PI * 2 + (seedMs % 360) * 0.012;
    const inner = 7 + (i % 2) * 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpeedLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  tMs: number,
): void {
  if (alpha <= 0.02) {
    return;
  }
  const cx = width / 2;
  const cy = height / 2;
  const innerR = Math.min(width, height) * 0.36;
  const outerR = Math.hypot(width, height) * 0.62;
  const count = 22;
  ctx.save();
  ctx.strokeStyle = `rgba(43, 35, 29, ${Math.min(0.32, alpha * 0.3)})`;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2 + (tMs % 900) * 0.0025;
    const jitter = (i % 3) * 10;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (innerR + jitter), cy + Math.sin(a) * (innerR + jitter));
    ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    ctx.stroke();
  }
  ctx.restore();
}

function drawOpeningCutIn(
  ctx: CanvasRenderingContext2D,
  stageWidth: number,
  stageHeight: number,
  banner: BattleOpeningBanner,
): void {
  const p = Math.max(0, Math.min(1, banner.progress));
  const isNokotta = banner.accent === "vermilion";
  const scale = isNokotta ? 1.24 - 0.14 * Math.min(1, p * 2.5) : 1.06 - 0.06 * Math.min(1, p * 2);

  ctx.save();
  ctx.translate(stageWidth / 2, stageHeight * 0.43);
  ctx.rotate(isNokotta ? -0.055 : 0);
  ctx.scale(scale, scale);

  ctx.fillStyle = isNokotta ? "#c9312b" : "#2b231d";
  ctx.strokeStyle = "#fffdf8";
  ctx.lineWidth = 3.5;
  ctx.fillRect(-156, -34, 312, 68);
  ctx.strokeRect(-156, -34, 312, 68);

  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 32px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(banner.text, 0, 2);
  ctx.restore();
}

function drawKimariteOverlay(
  ctx: CanvasRenderingContext2D,
  stageWidth: number,
  stageHeight: number,
  stamp: NonNullable<BattleStageRenderOptions["kimariteStamp"]>,
  reducedMotion: boolean,
): void {
  const p = Math.max(0, Math.min(1, stamp.progress));
  const scale = reducedMotion ? 1 : 1.45 - 0.45 * Math.min(1, p * 1.9);

  ctx.save();
  ctx.fillStyle = `rgba(43, 35, 29, ${0.4 * Math.min(1, p * 2)})`;
  ctx.fillRect(0, 0, stageWidth, stageHeight);

  ctx.translate(stageWidth / 2, stageHeight * 0.44);
  ctx.rotate(reducedMotion ? 0 : -0.055);
  ctx.scale(scale, scale);

  // Slanted brush calligraphy sash with paper double-frame
  ctx.fillStyle = stamp.isKinboshi ? "#b58900" : "#c9312b";
  ctx.strokeStyle = "#fffdf8";
  ctx.lineWidth = 4;
  ctx.fillRect(-194, -56, 388, 112);
  ctx.strokeRect(-194, -56, 388, 112);

  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-198, -60, 396, 120);

  ctx.fillStyle = "#fff3cc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '900 17px "Hiragino Mincho ProN", "Yu Mincho", serif';
  const subLabel = stamp.isKinboshi
    ? "全国先着1名・金星＆新横綱即位！"
    : stamp.winnerSide === "east"
      ? "東の勝ち！ 決まり手"
      : "西の勝ち！ 決まり手";
  ctx.fillText(subLabel, 0, -27);

  ctx.fillStyle = "#fffdf8";
  ctx.font = '900 44px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.fillText(stamp.kimarite, 0, 18);
  ctx.restore();
}

function drawPaperBackedFighter(
  ctx: CanvasRenderingContext2D,
  strokes: MatchDetailDto["east"]["strokes"],
  offset: readonly [number, number],
  mirrorX: boolean,
  alpha = 1,
): void {
  if (alpha >= 0.99) {
    // Crisp white paper cutout backing so hand-drawn strokes pop off sketchbook background
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fffdf8";
    ctx.lineWidth = STROKE_THICKNESS_STAGE + 5;
    for (const stroke of strokes) {
      if (stroke.pts.length < 2) {
        continue;
      }
      ctx.beginPath();
      for (let i = 0; i < stroke.pts.length; i += 1) {
        const pt = stroke.pts[i]!;
        const rawX = mirrorX ? DRAW_CANVAS_SIZE - pt[0] : pt[0];
        const x = offset[0] + rawX * STAGE_DRAW_SCALE;
        const y = offset[1] + pt[1] * STAGE_DRAW_SCALE;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawStrokesOnContext(ctx, strokes, {
    scale: STAGE_DRAW_SCALE,
    mirrorX,
    offsetX: offset[0],
    offsetY: offset[1],
    lineWidth: STROKE_THICKNESS_STAGE,
    alpha,
  });
}

/**
 * Renders one 2D sumo battle frame aligned identically with server Matter.js body coordinates,
 * enhanced with sketchbook graph washi aesthetics, dynamic camera, shockwaves, particles,
 * manga callouts, and reduced-motion-safe cut-ins.
 */
export function renderBattleStageFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: BattleStageRenderOptions,
): void {
  const { match, frame, reducedMotion = false, vfx = null, kimariteStamp } = options;
  const { stageWidth, stageHeight, dohyoY, dohyoHalfWidth, eastOffset, westOffset } = match.replay;

  const scaleX = width / stageWidth;
  const scaleY = height / stageHeight;
  const uniformScale = Math.min(scaleX, scaleY);
  const padX = (width - stageWidth * uniformScale) / 2;
  const padY = (height - stageHeight * uniformScale) / 2;

  // Sketchbook warm washi backdrop
  ctx.save();
  ctx.fillStyle = frame.phase === 3 ? "#f6e7d4" : "#fbf7ee";
  ctx.fillRect(0, 0, width, height);

  ctx.translate(padX, padY);
  ctx.scale(uniformScale, uniformScale);

  // Dynamic camera transform: pin center when zoom <= 1 or reducedMotion, and clamp zoomed focus
  // strictly to visible frustum bounds so roof tassels and stage edges never clip or expose blanks.
  const zoom = !reducedMotion && vfx?.cameraZoom ? Math.max(1, Math.min(1.25, vfx.cameraZoom)) : 1;
  let camX = stageWidth / 2;
  let camY = stageHeight / 2;
  if (!reducedMotion && zoom > 1.001) {
    const halfVisibleW = stageWidth / (2 * zoom);
    const halfVisibleH = stageHeight / (2 * zoom);
    const desiredX = vfx?.cameraFocusX ?? stageWidth / 2;
    const desiredY = vfx?.cameraFocusY ?? stageHeight / 2;
    camX = Math.max(halfVisibleW, Math.min(stageWidth - halfVisibleW, desiredX));
    camY = Math.max(halfVisibleH, Math.min(stageHeight - halfVisibleH, desiredY));
  }

  let shakeX = 0;
  let shakeY = 0;
  if (!reducedMotion) {
    if (vfx?.shakeX !== undefined || vfx?.shakeY !== undefined) {
      shakeX = vfx.shakeX ?? 0;
      shakeY = vfx.shakeY ?? 0;
    } else if (frame.impact > 0.08) {
      const amp = Math.min(8, frame.impact * 8);
      shakeX = Math.sin(frame.tMs * 0.17) * amp;
      shakeY = Math.cos(frame.tMs * 0.23) * amp * 0.7;
    }
  }

  ctx.save();
  ctx.translate(stageWidth / 2 + shakeX, stageHeight / 2 + shakeY);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);

  // Sketchbook graph grid lines
  ctx.strokeStyle = "rgba(164, 184, 198, 0.2)";
  ctx.lineWidth = 1;
  for (let x = -48; x <= stageWidth + 48; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, -48);
    ctx.lineTo(x, stageHeight + 48);
    ctx.stroke();
  }
  for (let y = -48; y <= stageHeight + 48; y += 28) {
    ctx.beginPath();
    ctx.moveTo(-48, y);
    ctx.lineTo(stageWidth + 48, y);
    ctx.stroke();
  }

  // Cheering audience silhouettes & Gyoji gunbai behind dohyo
  const excitement = frame.phase === 3 ? 1 : frame.impact > 0.2 ? 0.8 : 0.35;
  drawAudienceSilhouettes(ctx, stageWidth, dohyoY, frame.tMs, excitement, reducedMotion);
  drawGyojiGunbai(ctx, stageWidth / 2, dohyoY, frame.tMs, reducedMotion);

  // Hanging tsuri-yane tassels
  drawTassel(ctx, 42, "#5c3ca8");
  drawTassel(ctx, stageWidth - 42, "#c9312b");

  // Phase 3 sudden-death crimson aura
  if (frame.phase === 3) {
    ctx.save();
    ctx.fillStyle = "rgba(201, 49, 43, 0.08)";
    ctx.fillRect(-48, -48, stageWidth + 96, stageHeight + 96);
    ctx.restore();
  }

  // Edge danger glow when either wrestler nears the tawara edge
  const centerX = stageWidth / 2;
  const dangerThreshold = dohyoHalfWidth * 0.72;
  const leftDanger =
    Math.min(frame.eastX, frame.westX) < centerX - dangerThreshold &&
    Math.min(frame.eastX, frame.westX) > centerX - dohyoHalfWidth - 50;
  const rightDanger =
    Math.max(frame.eastX, frame.westX) > centerX + dangerThreshold &&
    Math.max(frame.eastX, frame.westX) < centerX + dohyoHalfWidth + 50;

  if (!reducedMotion && (leftDanger || rightDanger)) {
    const pulse = 0.1 + Math.sin(frame.tMs * 0.025) * 0.05;
    ctx.fillStyle = `rgba(201, 49, 43, ${pulse})`;
    if (leftDanger) {
      ctx.fillRect(0, 70, centerX - dangerThreshold + 24, dohyoY - 50);
    }
    if (rightDanger) {
      ctx.fillRect(
        centerX + dangerThreshold - 24,
        70,
        stageWidth - (centerX + dangerThreshold - 24),
        dohyoY - 50,
      );
    }
  }

  // Pit / out-of-bounds floor guide
  ctx.fillStyle = "#e8dcc8";
  ctx.fillRect(-48, dohyoY + 34, stageWidth + 96, stageHeight - (dohyoY + 34) + 60);

  // Rotating Dohyo plank (with subtle vertical tonton bounce on cheer taps)
  const tontonY = reducedMotion ? 0 : (vfx?.tontonOffsetY ?? 0);
  ctx.save();
  ctx.translate(centerX, dohyoY + tontonY);
  ctx.rotate(frame.dohyoTilt);

  // Clay base
  ctx.fillStyle = "#dfc48e";
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 2.6;
  ctx.fillRect(-dohyoHalfWidth, -DOHYO_THICKNESS / 2, dohyoHalfWidth * 2, DOHYO_THICKNESS);
  ctx.strokeRect(-dohyoHalfWidth, -DOHYO_THICKNESS / 2, dohyoHalfWidth * 2, DOHYO_THICKNESS);

  // Center shikiri-sen lines
  ctx.strokeStyle = "#fffdf8";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-24, -DOHYO_THICKNESS / 2 + 2);
  ctx.lineTo(-24, -DOHYO_THICKNESS / 2 + 9);
  ctx.moveTo(24, -DOHYO_THICKNESS / 2 + 2);
  ctx.lineTo(24, -DOHYO_THICKNESS / 2 + 9);
  ctx.stroke();

  // Straw tawara edge bumpers (glow crimson on edge danger or Phase 3)
  ctx.strokeStyle = "#2b231d";
  ctx.lineWidth = 2;
  for (const side of [-1, 1] as const) {
    const isHot = frame.phase === 3 || (side === -1 ? leftDanger : rightDanger);
    ctx.fillStyle = isHot ? "#c9312b" : "#9c7c48";
    ctx.beginPath();
    ctx.arc(side * dohyoHalfWidth, -DOHYO_THICKNESS / 2 + 2, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Optional fast motion ghost trails
  if (!reducedMotion && vfx?.eastTrails) {
    for (const trail of vfx.eastTrails) {
      ctx.save();
      ctx.translate(trail.x, trail.y + tontonY * 0.65);
      ctx.rotate(trail.angle);
      drawPaperBackedFighter(ctx, match.east.strokes, eastOffset, false, trail.alpha);
      ctx.restore();
    }
  }
  if (!reducedMotion && vfx?.westTrails) {
    for (const trail of vfx.westTrails) {
      ctx.save();
      ctx.translate(trail.x, trail.y + tontonY * 0.65);
      ctx.rotate(trail.angle);
      drawPaperBackedFighter(ctx, match.west.strokes, westOffset, true, trail.alpha);
      ctx.restore();
    }
  }

  // East fighter (player / challenger)
  ctx.save();
  ctx.translate(frame.eastX, frame.eastY + tontonY * 0.7);
  ctx.rotate(frame.eastAngle);
  drawPaperBackedFighter(ctx, match.east.strokes, eastOffset, false, 1);
  ctx.restore();

  // West fighter (defender, mirrored)
  ctx.save();
  ctx.translate(frame.westX, frame.westY + tontonY * 0.7);
  ctx.rotate(frame.westAngle);
  drawPaperBackedFighter(ctx, match.west.strokes, westOffset, true, 1);
  ctx.restore();

  // Crisp East/West floating tracking pills
  ctx.save();
  ctx.font = '800 12px "Hiragino Sans", sans-serif';
  ctx.textAlign = "center";
  ctx.fillStyle = "#c9312b";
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

  // Expanding shockwave rings
  if (!reducedMotion && vfx?.shockwaves && vfx.shockwaves.length > 0) {
    for (const ring of vfx.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ring.alpha));
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Typed impact / rubber / ice / spinning zabuton particles
  if (vfx?.particles && vfx.particles.length > 0) {
    for (const p of vfx.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.kind === "zabuton") {
        ctx.strokeStyle = "#2b231d";
        ctx.lineWidth = 1.5;
        ctx.fillRect(-p.size / 2, -p.size * 0.42, p.size, p.size * 0.84);
        ctx.strokeRect(-p.size / 2, -p.size * 0.42, p.size, p.size * 0.84);
      } else if (p.kind === "ice") {
        // Diamond crystal shard
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 0.85);
        ctx.lineTo(p.size * 0.55, 0);
        ctx.lineTo(0, p.size * 0.85);
        ctx.lineTo(-p.size * 0.55, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === "rubber") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Floating manga onomatopoeia callouts ("バチン！", "ドスッ！", "ビヨーン！", "ツルッ！")
  if (!reducedMotion && vfx?.callouts && vfx.callouts.length > 0) {
    for (const c of vfx.callouts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, c.alpha));
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rotation);
      ctx.scale(c.scale, c.scale);
      ctx.font = '900 22px "Hiragino Mincho ProN", "Yu Mincho", serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#fffdf8";
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  ctx.restore(); // End camera world transform

  // Screen-space radial manga speed lines
  if (!reducedMotion && vfx?.speedLinesAlpha && vfx.speedLinesAlpha > 0.02) {
    drawSpeedLines(ctx, stageWidth, stageHeight, vfx.speedLinesAlpha, frame.tMs);
  }

  // Screen-space white impact flash
  if (!reducedMotion && vfx?.flashAlpha && vfx.flashAlpha > 0.02) {
    ctx.fillStyle = `rgba(255, 253, 248, ${Math.min(0.65, vfx.flashAlpha)})`;
    ctx.fillRect(0, 0, stageWidth, stageHeight);
  }

  // Opening "はっけよい… → のこった！" cut-in banner
  if (vfx?.openingBanner) {
    drawOpeningCutIn(ctx, stageWidth, stageHeight, vfx.openingBanner);
  }

  // Kimarite brush cut-in stamp
  if (kimariteStamp) {
    drawKimariteOverlay(ctx, stageWidth, stageHeight, kimariteStamp, reducedMotion);
  }

  ctx.restore();
}
