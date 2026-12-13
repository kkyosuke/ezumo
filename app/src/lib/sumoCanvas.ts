import { DRAW_CANVAS_SIZE } from "./inkPhysics";
import type { InkAnalysis, InkMaterial, InkStroke } from "./types";

export const INK_STROKE_COLORS: Readonly<Record<InkMaterial, string>> = {
  black: "#1f1916",
  red: "#c62828",
  blue: "#1a5dc9",
};

export interface DrawStrokesOptions {
  readonly scale?: number;
  readonly mirrorX?: boolean;
  readonly lineWidth?: number;
  readonly alpha?: number;
  readonly offsetX?: number;
  readonly offsetY?: number;
}

export function drawStrokesOnContext(
  ctx: CanvasRenderingContext2D,
  strokes: readonly InkStroke[],
  options: DrawStrokesOptions = {},
): void {
  const scale = options.scale ?? 1;
  const mirrorX = options.mirrorX ?? false;
  const lineWidth = options.lineWidth ?? 6;
  const alpha = options.alpha ?? 1;
  const offsetX = options.offsetX ?? 0;
  const offsetY = options.offsetY ?? 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;

  for (const stroke of strokes) {
    if (stroke.pts.length < 2) {
      continue;
    }
    ctx.strokeStyle = INK_STROKE_COLORS[stroke.mat];
    ctx.beginPath();
    for (let i = 0; i < stroke.pts.length; i += 1) {
      const pt = stroke.pts[i]!;
      const rawX = mirrorX ? DRAW_CANVAS_SIZE - pt[0] : pt[0];
      const x = offsetX + rawX * scale;
      const y = offsetY + pt[1] * scale;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // Subtle crisp inner gleam for ice ink and bold rim feel for rubber ink
    if (stroke.mat === "blue" && lineWidth >= 4) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.25);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

export function drawRikishiThumbnail(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: readonly InkStroke[],
  options?: { readonly mirrorX?: boolean; readonly padding?: number },
): void {
  ctx.clearRect(0, 0, width, height);
  if (strokes.length === 0) {
    return;
  }

  const mirrorX = options?.mirrorX ?? false;
  const padding = options?.padding ?? 8;

  let minX = DRAW_CANVAS_SIZE;
  let maxX = 0;
  let minY = DRAW_CANVAS_SIZE;
  let maxY = 0;

  for (const stroke of strokes) {
    for (const pt of stroke.pts) {
      const x = mirrorX ? DRAW_CANVAS_SIZE - pt[0] : pt[0];
      const y = pt[1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const spanX = Math.max(24, maxX - minX);
  const spanY = Math.max(24, maxY - minY);
  const availW = Math.max(16, width - padding * 2);
  const availH = Math.max(16, height - padding * 2);
  const scale = Math.min(availW / spanX, availH / spanY);
  const offsetX = padding + (availW - spanX * scale) / 2 - minX * scale;
  const offsetY = padding + (availH - spanY * scale) / 2 - minY * scale;

  drawStrokesOnContext(ctx, strokes, {
    scale,
    mirrorX,
    lineWidth: Math.max(2.2, Math.min(6, scale * 10)),
    offsetX,
    offsetY,
  });
}

export function drawStudioCanvas(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  options: {
    readonly strokes: readonly InkStroke[];
    readonly analysis: InkAnalysis;
    readonly showCog: boolean;
    readonly ghostStrokes?: readonly InkStroke[] | null;
    readonly showGhost?: boolean;
    readonly trialPose?: {
      readonly dx: number;
      readonly dy: number;
      readonly angle: number;
    } | null;
  },
): void {
  const scale = canvasSize / DRAW_CANVAS_SIZE;
  ctx.clearRect(0, 0, canvasSize, canvasSize);

  // Subtle washi grid lines
  ctx.save();
  ctx.strokeStyle = "rgba(199, 182, 155, 0.32)";
  ctx.lineWidth = 1;
  const step = canvasSize / 6;
  for (let i = 1; i < 6; i += 1) {
    const p = Math.round(step * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, canvasSize);
    ctx.moveTo(0, p);
    ctx.lineTo(canvasSize, p);
    ctx.stroke();
  }
  ctx.restore();

  // Dohyo baseline near bottom (y = 222 in 240 space)
  const floorY = 222 * scale;
  ctx.save();
  ctx.fillStyle = "rgba(216, 190, 137, 0.38)";
  ctx.fillRect(0, floorY, canvasSize, canvasSize - floorY);
  ctx.strokeStyle = "#a67c37";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(10, floorY);
  ctx.lineTo(canvasSize - 10, floorY);
  ctx.stroke();
  ctx.restore();

  // Optional opponent ghost silhouette for Yokozuna / Challenge counter-design
  if (options.showGhost && options.ghostStrokes && options.ghostStrokes.length > 0) {
    drawStrokesOnContext(ctx, options.ghostStrokes, {
      scale,
      mirrorX: true,
      lineWidth: Math.max(4, 7 * scale),
      alpha: 0.2,
    });
  }

  // Player strokes (transformed during 1.5s trial-drop animation)
  if (options.trialPose) {
    const cx = options.analysis.cogX * scale;
    const cy = options.analysis.cogY * scale;
    ctx.save();
    ctx.translate(cx + options.trialPose.dx * scale, cy + options.trialPose.dy * scale);
    ctx.rotate(options.trialPose.angle);
    ctx.translate(-cx, -cy);
    drawStrokesOnContext(ctx, options.strokes, {
      scale,
      lineWidth: Math.max(4, 8 * scale),
    });
    ctx.restore();
  } else {
    drawStrokesOnContext(ctx, options.strokes, {
      scale,
      lineWidth: Math.max(4, 8 * scale),
    });
  }

  // Real-time Center of Gravity target (◎)
  if (options.showCog && options.analysis.totalLengthPx > 0 && !options.trialPose) {
    const gx = options.analysis.cogX * scale;
    const gy = options.analysis.cogY * scale;
    ctx.save();
    ctx.strokeStyle = "#c62828";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gx, gy, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#c62828";
    ctx.beginPath();
    ctx.arc(gx, gy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
