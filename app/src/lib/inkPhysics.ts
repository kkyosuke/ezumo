import type { InkAnalysis, InkMaterial, InkStroke, StrokePoint, WeightClass } from "./types";

export const DRAW_CANVAS_SIZE = 240;
export const MIN_INK_PERCENT = 5;
export const LIGHT_MAX_PERCENT = 30;
export const MID_MAX_PERCENT = 65;
export const MAX_INK_PERCENT = 100;
export const FULL_INK_LENGTH_PX = 900;

export const MAX_STROKES = 40;
export const MAX_POINTS_PER_STROKE = 120;
export const MAX_TOTAL_SEGMENTS = 64;
export const MIN_SEGMENT_LENGTH_PX = 4;

export interface InkMaterialSpec {
  readonly id: InkMaterial;
  readonly label: string;
  readonly shortHint: string;
  readonly friction: number;
  readonly frictionStatic: number;
  readonly restitution: number;
  readonly densityFactor: number;
}

const INK_MATERIAL_SPECS: Readonly<Record<InkMaterial, InkMaterialSpec>> = {
  black: {
    id: "black",
    label: "黒・標準",
    shortHint: "安定した足腰",
    friction: 0.62,
    frictionStatic: 0.72,
    restitution: 0.2,
    densityFactor: 1.0,
  },
  red: {
    id: "red",
    label: "赤・ゴム",
    shortHint: "高反発で跳ねる",
    friction: 0.75,
    frictionStatic: 0.85,
    restitution: 0.88,
    densityFactor: 0.92,
  },
  blue: {
    id: "blue",
    label: "青・氷",
    shortHint: "超低摩擦で滑る",
    friction: 0.04,
    frictionStatic: 0.06,
    restitution: 0.14,
    densityFactor: 1.05,
  },
};

export const WEIGHT_CLASS_META: Readonly<
  Record<
    WeightClass,
    {
      readonly id: WeightClass;
      readonly label: string;
      readonly shortLabel: string;
      readonly maxInkPercent: number;
      readonly minInkPercent: number;
      readonly tagline: string;
    }
  >
> = {
  light: {
    id: "light",
    label: "軽量級",
    shortLabel: "軽量",
    minInkPercent: MIN_INK_PERCENT,
    maxInkPercent: LIGHT_MAX_PERCENT,
    tagline: "一筆・棒人間・超機敏な頭脳戦",
  },
  mid: {
    id: "mid",
    label: "中量級",
    shortLabel: "中量",
    minInkPercent: LIGHT_MAX_PERCENT + 0.1,
    maxInkPercent: MID_MAX_PERCENT,
    tagline: "キャラや動物が映えるメイン戦場",
  },
  heavy: {
    id: "heavy",
    label: "ヘビー級",
    shortLabel: "ヘビー",
    minInkPercent: MID_MAX_PERCENT + 0.1,
    maxInkPercent: MAX_INK_PERCENT,
    tagline: "質量と質量がぶつかる大迫力カオス",
  },
};

export function isWeightClass(value: unknown): value is WeightClass {
  return value === "light" || value === "mid" || value === "heavy";
}

export function isInkMaterial(value: unknown): value is InkMaterial {
  return value === "black" || value === "red" || value === "blue";
}

export function getInkMaterialSpec(mat: InkMaterial): InkMaterialSpec {
  return INK_MATERIAL_SPECS[mat];
}

export function classifyInkPercent(inkPercent: number): WeightClass | null {
  if (!Number.isFinite(inkPercent) || inkPercent < MIN_INK_PERCENT) {
    return null;
  }
  if (inkPercent <= LIGHT_MAX_PERCENT) {
    return "light";
  }
  if (inkPercent <= MID_MAX_PERCENT) {
    return "mid";
  }
  return "heavy";
}

export function getWeightClassMaxInkPercent(weightClass: WeightClass): number {
  return WEIGHT_CLASS_META[weightClass].maxInkPercent;
}

function perpendicularDistance(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return Math.hypot(p[0] - a[0], p[1] - a[1]);
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function simplifyPolylineRdp(
  pts: readonly StrokePoint[],
  epsilon: number,
): readonly StrokePoint[] {
  if (pts.length <= 2) {
    return pts;
  }
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  let maxDist = 0;
  let splitIndex = 0;

  for (let i = 1; i < pts.length - 1; i += 1) {
    const dist = perpendicularDistance(pts[i]!, first, last);
    if (dist > maxDist) {
      maxDist = dist;
      splitIndex = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolylineRdp(pts.slice(0, splitIndex + 1), epsilon);
    const right = simplifyPolylineRdp(pts.slice(splitIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function roundCoord(value: number): number {
  const clamped = Math.max(0, Math.min(DRAW_CANVAS_SIZE, value));
  return Math.round(clamped * 10) / 10;
}

export function computeStrokeLength(pts: readonly StrokePoint[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    len += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
  }
  return len;
}

export function analyzeStrokes(strokes: readonly InkStroke[]): InkAnalysis {
  let totalLengthPx = 0;
  let blackLengthPx = 0;
  let redLengthPx = 0;
  let blueLengthPx = 0;
  let weightedX = 0;
  let weightedY = 0;
  let minX = DRAW_CANVAS_SIZE;
  let minY = DRAW_CANVAS_SIZE;
  let maxX = 0;
  let maxY = 0;
  const allPts: StrokePoint[] = [];

  for (const stroke of strokes) {
    for (let i = 0; i < stroke.pts.length; i += 1) {
      const pt = stroke.pts[i]!;
      allPts.push(pt);
      if (pt[0] < minX) minX = pt[0];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[1] > maxY) maxY = pt[1];

      if (i > 0) {
        const prev = stroke.pts[i - 1]!;
        const segLen = Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
        if (segLen > 0) {
          totalLengthPx += segLen;
          if (stroke.mat === "red") {
            redLengthPx += segLen;
          } else if (stroke.mat === "blue") {
            blueLengthPx += segLen;
          } else {
            blackLengthPx += segLen;
          }
          weightedX += ((prev[0] + pt[0]) / 2) * segLen;
          weightedY += ((prev[1] + pt[1]) / 2) * segLen;
        }
      }
    }
  }

  if (totalLengthPx <= 0 || allPts.length < 2) {
    return {
      totalLengthPx: 0,
      inkPercent: 0,
      inkAmountTenths: 0,
      weightClass: null,
      canEnter: false,
      cogX: DRAW_CANVAS_SIZE / 2,
      cogY: DRAW_CANVAS_SIZE / 2,
      footMinX: 0,
      footMaxX: 0,
      footSpan: 0,
      cogBalanced: false,
      materialRatios: { black: 0, red: 0, blue: 0 },
      massScore: 0,
      stabilityScore: 0,
      agilityScore: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    };
  }

  const inkPercent = Math.min(
    MAX_INK_PERCENT,
    Math.round((totalLengthPx / FULL_INK_LENGTH_PX) * 1000) / 10,
  );
  const inkAmountTenths = Math.round(inkPercent * 10);
  const weightClass = classifyInkPercent(inkPercent);
  const cogX = Math.round((weightedX / totalLengthPx) * 10) / 10;
  const cogY = Math.round((weightedY / totalLengthPx) * 10) / 10;

  const height = Math.max(8, maxY - minY);
  const bottomThreshold = maxY - Math.max(18, height * 0.22);
  let footMinX = DRAW_CANVAS_SIZE;
  let footMaxX = 0;
  for (const pt of allPts) {
    if (pt[1] >= bottomThreshold) {
      if (pt[0] < footMinX) footMinX = pt[0];
      if (pt[0] > footMaxX) footMaxX = pt[0];
    }
  }
  const hasFoot = footMaxX >= footMinX;
  const roundedFootMinX = hasFoot ? Math.round(footMinX * 10) / 10 : Math.round(minX * 10) / 10;
  const roundedFootMaxX = hasFoot ? Math.round(footMaxX * 10) / 10 : Math.round(maxX * 10) / 10;
  const footSpan = hasFoot ? Math.round((footMaxX - footMinX) * 10) / 10 : 0;
  const cogBalanced = footSpan >= 16 && cogX >= roundedFootMinX - 4 && cogX <= roundedFootMaxX + 4;

  const redPct = Math.round((redLengthPx / totalLengthPx) * 100);
  const bluePct = Math.round((blueLengthPx / totalLengthPx) * 100);
  const blackPct = Math.max(0, Math.min(100, Math.round((blackLengthPx / totalLengthPx) * 100)));

  // Mass scales directly with inkPercent
  const massScore = Math.max(10, Math.min(100, Math.round(inkPercent)));
  // Stability rewards wide footSpan relative to height and low CoG (closer to maxY)
  const lowCogRatio = Math.max(0, Math.min(1, (cogY - minY) / height));
  const stanceRatio = Math.max(0, Math.min(1.3, footSpan / Math.max(36, height)));
  const stabilityScore = Math.max(
    15,
    Math.min(100, Math.round((lowCogRatio * 0.55 + Math.min(1, stanceRatio) * 0.45) * 100)),
  );
  // Agility is inversely proportional to mass
  const agilityScore = Math.max(15, Math.min(100, Math.round(108 - inkPercent * 0.88)));

  return {
    totalLengthPx: Math.round(totalLengthPx * 10) / 10,
    inkPercent,
    inkAmountTenths,
    weightClass,
    canEnter: weightClass !== null,
    cogX,
    cogY,
    footMinX: roundedFootMinX,
    footMaxX: roundedFootMaxX,
    footSpan,
    cogBalanced,
    materialRatios: { black: blackPct, red: redPct, blue: bluePct },
    massScore,
    stabilityScore,
    agilityScore,
    bounds: {
      minX: Math.round(minX * 10) / 10,
      minY: Math.round(minY * 10) / 10,
      maxX: Math.round(maxX * 10) / 10,
      maxY: Math.round(maxY * 10) / 10,
    },
  };
}

export interface ValidateStrokesResult {
  readonly ok: true;
  readonly strokes: readonly InkStroke[];
  readonly analysis: InkAnalysis;
}

export interface ValidateStrokesFailure {
  readonly ok: false;
  readonly reason: string;
}

function decimateStrokeToBudget(
  pts: readonly StrokePoint[],
  maxSegs: number,
): readonly StrokePoint[] {
  if (pts.length - 1 <= maxSegs) {
    return pts;
  }
  const result: StrokePoint[] = [pts[0]!];
  const step = (pts.length - 1) / maxSegs;
  for (let i = 1; i < maxSegs; i += 1) {
    result.push(pts[Math.round(i * step)]!);
  }
  result.push(pts[pts.length - 1]!);
  return result;
}

/**
 * Validates untrusted client stroke arrays, simplifies geometry via RDP, caps total segments for
 * bounded Workers CPU physics execution, and enforces minimum and optional class-cap ink limits.
 */
export function normalizeAndValidateStrokes(
  raw: unknown,
  options?: { readonly maxInkPercent?: number },
): ValidateStrokesResult | ValidateStrokesFailure {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_STROKES) {
    return { ok: false, reason: "ストローク数が不正です" };
  }

  const cleaned: InkStroke[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return { ok: false, reason: "ストローク形式が不正です" };
    }
    const rec = item as Record<string, unknown>;
    if (!isInkMaterial(rec.mat)) {
      return { ok: false, reason: "インク材質が不正です" };
    }
    if (!Array.isArray(rec.pts) || rec.pts.length < 2 || rec.pts.length > MAX_POINTS_PER_STROKE) {
      return { ok: false, reason: "描画点数が不正です" };
    }
    const pts: StrokePoint[] = [];
    for (const rawPt of rec.pts) {
      if (!Array.isArray(rawPt) || rawPt.length !== 2) {
        return { ok: false, reason: "座標形式が不正です" };
      }
      const x = Number(rawPt[0]);
      const y = Number(rawPt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { ok: false, reason: "座標値が不正です" };
      }
      const rounded: StrokePoint = [roundCoord(x), roundCoord(y)];
      const prev = pts[pts.length - 1];
      if (
        !prev ||
        Math.hypot(rounded[0] - prev[0], rounded[1] - prev[1]) >= MIN_SEGMENT_LENGTH_PX
      ) {
        pts.push(rounded);
      }
    }
    if (pts.length < 2) {
      continue;
    }
    const simplified = simplifyPolylineRdp(pts, 3.5);
    if (simplified.length >= 2) {
      cleaned.push({ mat: rec.mat, pts: simplified });
    }
  }

  if (cleaned.length === 0) {
    return { ok: false, reason: "もう少し線を長く描いてください" };
  }

  // Ensure total segments stay strictly bounded (<= MAX_TOTAL_SEGMENTS)
  let totalSegs = cleaned.reduce((sum, s) => sum + (s.pts.length - 1), 0);
  let bounded = cleaned;
  if (totalSegs > MAX_TOTAL_SEGMENTS) {
    const perStrokeMax = Math.max(2, Math.floor(MAX_TOTAL_SEGMENTS / cleaned.length));
    bounded = cleaned.map((s) => ({
      mat: s.mat,
      pts: decimateStrokeToBudget(s.pts, perStrokeMax),
    }));
    totalSegs = bounded.reduce((sum, s) => sum + (s.pts.length - 1), 0);
    if (totalSegs > MAX_TOTAL_SEGMENTS) {
      bounded = bounded.slice(0, Math.floor(MAX_TOTAL_SEGMENTS / 2));
    }
  }

  const analysis = analyzeStrokes(bounded);
  if (!analysis.canEnter || analysis.weightClass === null) {
    return { ok: false, reason: `インク量が不足しています（${MIN_INK_PERCENT}%以上必要）` };
  }

  const rawInkPercent = (analysis.totalLengthPx / FULL_INK_LENGTH_PX) * 100;
  const cap = options?.maxInkPercent ?? MAX_INK_PERCENT;
  if (rawInkPercent > cap + 0.2) {
    return { ok: false, reason: `インク量が上限（${cap}%）を超えています` };
  }

  const cappedPercent = Math.min(cap, analysis.inkPercent);
  const cappedAnalysis: InkAnalysis = {
    ...analysis,
    inkPercent: cappedPercent,
    inkAmountTenths: Math.round(cappedPercent * 10),
    weightClass: classifyInkPercent(cappedPercent),
  };

  return {
    ok: true,
    strokes: bounded,
    analysis: cappedAnalysis,
  };
}

export function parseStoredStrokes(strokesJson: string): readonly InkStroke[] {
  try {
    const parsed: unknown = JSON.parse(strokesJson);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: InkStroke[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (!isInkMaterial(rec.mat) || !Array.isArray(rec.pts)) continue;
      const pts: StrokePoint[] = [];
      for (const p of rec.pts) {
        if (Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
          pts.push([Number(p[0]), Number(p[1])]);
        }
      }
      if (pts.length >= 2) {
        result.push({ mat: rec.mat, pts });
      }
    }
    return result;
  } catch {
    return [];
  }
}
