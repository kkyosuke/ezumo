import { DRAW_CANVAS_SIZE } from "./inkPhysics";
import type { InkAnalysis, InkMaterial, InkStroke, StrokePoint } from "./types";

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

    // Subtle crisp inner gleam for ice ink and elastic highlight sheen for rubber ink
    if (stroke.mat === "blue" && lineWidth >= 4) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.26);
      ctx.stroke();
      ctx.restore();
    } else if (stroke.mat === "red" && lineWidth >= 4) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 224, 218, 0.34)";
      ctx.lineWidth = Math.max(1.1, lineWidth * 0.22);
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
    readonly templatePaths?: readonly (readonly StrokePoint[])[] | null;
    readonly trialPose?: {
      readonly dx: number;
      readonly dy: number;
      readonly angle: number;
    } | null;
  },
): void {
  const scale = canvasSize / DRAW_CANVAS_SIZE;
  ctx.clearRect(0, 0, canvasSize, canvasSize);

  // Warm sketchbook graph grid lines
  ctx.save();
  ctx.strokeStyle = "rgba(164, 184, 198, 0.24)";
  ctx.lineWidth = 1;
  const step = canvasSize / 8;
  for (let i = 1; i < 8; i += 1) {
    const p = Math.round(step * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, canvasSize);
    ctx.moveTo(0, p);
    ctx.lineTo(canvasSize, p);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle crimson front-attack zone wash on the RIGHT edge (east wrestler charges RIGHT ->)
  ctx.save();
  const frontZoneW = Math.round(canvasSize * 0.2);
  const frontGrad = ctx.createLinearGradient(canvasSize - frontZoneW, 0, canvasSize, 0);
  frontGrad.addColorStop(0, "rgba(201, 49, 43, 0)");
  frontGrad.addColorStop(1, "rgba(201, 49, 43, 0.1)");
  ctx.fillStyle = frontGrad;
  ctx.fillRect(canvasSize - frontZoneW, 0, frontZoneW, canvasSize);
  ctx.strokeStyle = "rgba(201, 49, 43, 0.32)";
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(canvasSize - frontZoneW + 0.5, 10);
  ctx.lineTo(canvasSize - frontZoneW + 0.5, canvasSize - 14);
  ctx.stroke();
  ctx.restore();

  // Dohyo baseline near bottom (y = 222 in 240 space) with rightward charge chevrons
  const floorY = 222 * scale;
  ctx.save();
  ctx.fillStyle = "rgba(223, 196, 142, 0.48)";
  ctx.fillRect(0, floorY, canvasSize, canvasSize - floorY);
  ctx.strokeStyle = "#9c7c48";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(10, floorY);
  ctx.lineTo(canvasSize - 10, floorY);
  ctx.stroke();
  ctx.setLineDash([]);
  // Subtle rightward chevrons on the floor pointing toward 正面 (right)
  ctx.strokeStyle = "rgba(156, 124, 72, 0.72)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const midFloorY = floorY + (canvasSize - floorY) / 2;
  for (let i = 0; i < 3; i += 1) {
    const cx = canvasSize * (0.42 + i * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx - 3, midFloorY - 3);
    ctx.lineTo(cx + 1.5, midFloorY);
    ctx.lineTo(cx - 3, midFloorY + 3);
    ctx.stroke();
  }
  ctx.restore();

  // Optional tracing template underlay (stays visible even after player begins drawing)
  if (options.templatePaths && options.templatePaths.length > 0 && !options.trialPose) {
    ctx.save();
    ctx.strokeStyle = "rgba(93, 109, 126, 0.34)";
    ctx.lineWidth = Math.max(2.5, 4 * scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([6, 5]);
    for (const path of options.templatePaths) {
      if (path.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < path.length; i += 1) {
        const pt = path[i]!;
        const x = pt[0] * scale;
        const y = pt[1] * scale;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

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

  // Real-time Center of Gravity target (◎) + support-base plumb line (green = balanced, vermilion = tippy)
  if (options.showCog && options.analysis.totalLengthPx > 0 && !options.trialPose) {
    const gx = options.analysis.cogX * scale;
    const gy = options.analysis.cogY * scale;
    const balanced = options.analysis.cogBalanced;
    const cogColor = balanced ? "#2e7d32" : "#c62828";

    ctx.save();
    // Foot support base highlight bracket on the dohyo line
    if (options.analysis.footSpan > 0) {
      const fx1 = options.analysis.footMinX * scale;
      const fx2 = options.analysis.footMaxX * scale;
      ctx.strokeStyle = balanced ? "rgba(46, 125, 50, 0.72)" : "rgba(198, 40, 40, 0.72)";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(fx1, floorY);
      ctx.lineTo(fx2, floorY);
      ctx.stroke();
    }

    // Vertical plumb line from CoG down to floor
    ctx.strokeStyle = balanced ? "rgba(46, 125, 50, 0.55)" : "rgba(198, 40, 40, 0.65)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(gx, gy + 8);
    ctx.lineTo(gx, floorY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Floor projection dot
    ctx.fillStyle = cogColor;
    ctx.beginPath();
    ctx.arc(gx, floorY, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // CoG bullseye (◎)
    ctx.strokeStyle = cogColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(gx, gy, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = cogColor;
    ctx.beginPath();
    ctx.arc(gx, gy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
