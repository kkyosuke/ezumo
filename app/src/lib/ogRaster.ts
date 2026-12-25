import { MAX_TOTAL_SEGMENTS } from "./inkPhysics";
import { SEED_RIKISHI_DEFINITIONS } from "./seedRikishi";
import type {
  InkMaterial,
  InkStroke,
  MatchDetailDto,
  RikishiPublicDto,
  WeightClass,
} from "./types";

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface OgRgbImage {
  readonly width: number;
  readonly height: number;
  readonly rgb: Uint8Array;
}

type RgbColor = readonly [number, number, number];

const COLOR_WASHI: RgbColor = [247, 241, 227]; // #f7f1e3
const COLOR_WASHI_GRID: RgbColor = [235, 225, 206];
const COLOR_CARD_BG: RgbColor = [255, 253, 247]; // #fffdf7
const COLOR_BORDER_MUTED: RgbColor = [212, 195, 163];
const COLOR_SUMI: RgbColor = [31, 25, 22]; // #1f1916
const COLOR_TEXT_SUB: RgbColor = [84, 74, 66]; // #544a42
const COLOR_VERMILION: RgbColor = [198, 40, 40]; // #c62828
const COLOR_GOLD: RgbColor = [158, 102, 8]; // #9e6608 (WCAG AA >= 4.6:1 with #fffdf7)
const COLOR_GOLD_BRIGHT: RgbColor = [247, 208, 96]; // #f7d060
const COLOR_INDIGO: RgbColor = [21, 101, 192]; // #1565c0
const COLOR_EMERALD: RgbColor = [46, 125, 50]; // #2e7d32
const COLOR_DOHYO: RgbColor = [215, 185, 139]; // #d7b98b
const COLOR_DOHYO_DEEP: RgbColor = [132, 92, 46]; // #845c2e (high contrast with #fffdf7)
const COLOR_TAWARA: RgbColor = [138, 98, 48];
const COLOR_BAR_TRACK: RgbColor = [232, 222, 204];

const INK_RGB: Readonly<Record<InkMaterial, RgbColor>> = {
  black: COLOR_SUMI,
  red: COLOR_VERMILION,
  blue: COLOR_INDIGO,
};

const WEIGHT_CLASS_BADGE: Readonly<
  Record<WeightClass, { readonly label: string; readonly color: RgbColor }>
> = {
  light: { label: "LIGHT CLASS", color: COLOR_EMERALD },
  mid: { label: "MID CLASS", color: COLOR_GOLD },
  heavy: { label: "HEAVY CLASS", color: COLOR_VERMILION },
};

/**
 * Compact 5x7 uppercase ASCII bitmap font (each row is 5 bits, MSB on the left).
 */
const FONT_5X7: Readonly<Record<string, readonly number[]>> = {
  " ": [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  "!": [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  "%": [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
  "&": [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  "(": [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ")": [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  "+": [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  "-": [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  ".": [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  "/": [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  ":": [0x00, 0x0c, 0x0c, 0x00, 0x0c, 0x0c, 0x00],
  ">": [0x10, 0x08, 0x04, 0x02, 0x04, 0x08, 0x10],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  "3": [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
};

/**
 * 9x9 crisp pixel-art glyph for the traditional Hanko seal 「紙」.
 */
const HANKO_KAMI_9X9: readonly string[] = [
  "..#...###",
  ".#...#...",
  "###..#...",
  ".#.#.####",
  "####.#.#.",
  "..#..#.#.",
  ".###.#.#.",
  "#.#..#..#",
  "..#..##.#",
];

/**
 * 9x7 crown emblem for Yokozuna badges.
 */
const CROWN_9X7: readonly string[] = [
  "#...#...#",
  "##.###.##",
  "#########",
  "#########",
  ".#######.",
  ".#######.",
  "#########",
];

/**
 * 9x9 star emblem for Kinboshi stamps.
 */
const STAR_9X9: readonly string[] = [
  "....#....",
  "....#....",
  "...###...",
  "#########",
  ".#######.",
  "..#####..",
  ".###.###.",
  ".##...##.",
  "#.......#",
];

class RgbSurface {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width: number, height: number, fill: RgbColor) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    this.fillRect(0, 0, width, height, fill);
  }

  blendPixel(x: number, y: number, color: RgbColor, alpha: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) {
      return;
    }
    const idx = (y * this.width + x) * 3;
    if (alpha >= 1) {
      this.data[idx] = color[0];
      this.data[idx + 1] = color[1];
      this.data[idx + 2] = color[2];
      return;
    }
    const inv = 1 - alpha;
    this.data[idx] = Math.round(color[0] * alpha + this.data[idx]! * inv);
    this.data[idx + 1] = Math.round(color[1] * alpha + this.data[idx + 1]! * inv);
    this.data[idx + 2] = Math.round(color[2] * alpha + this.data[idx + 2]! * inv);
  }

  fillRect(x: number, y: number, w: number, h: number, color: RgbColor): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    if (x0 >= x1 || y0 >= y1) {
      return;
    }
    const [r, g, b] = color;
    const spanPx = x1 - x0;
    const rows = y1 - y0;
    // Use native memcpy via TypedArray.set() for multi-row fills (>= 4 rows)
    if (rows >= 4 && spanPx >= 16) {
      const rowBuf = new Uint8Array(spanPx * 3);
      for (let i = 0; i < rowBuf.length; i += 3) {
        rowBuf[i] = r;
        rowBuf[i + 1] = g;
        rowBuf[i + 2] = b;
      }
      const stride = this.width * 3;
      let offset = (y0 * this.width + x0) * 3;
      for (let py = y0; py < y1; py += 1) {
        this.data.set(rowBuf, offset);
        offset += stride;
      }
      return;
    }
    for (let py = y0; py < y1; py += 1) {
      let idx = (py * this.width + x0) * 3;
      for (let px = x0; px < x1; px += 1) {
        this.data[idx] = r;
        this.data[idx + 1] = g;
        this.data[idx + 2] = b;
        idx += 3;
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, thickness: number, color: RgbColor): void {
    const t = Math.max(1, Math.round(thickness));
    this.fillRect(x, y, w, t, color);
    this.fillRect(x, y + h - t, w, t, color);
    this.fillRect(x, y, t, h, color);
    this.fillRect(x + w - t, y, t, h, color);
  }

  fillCircle(cx: number, cy: number, radius: number, color: RgbColor, alpha = 1): void {
    const r = Math.max(0.5, radius);
    const outerR = r + 0.5;
    const innerR = Math.max(0, r - 0.5);
    const outerRSq = outerR * outerR;
    const innerRSq = innerR * innerR;
    const x0 = Math.max(0, Math.floor(cx - outerR));
    const y0 = Math.max(0, Math.floor(cy - outerR));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + outerR));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + outerR));

    for (let py = y0; py <= y1; py += 1) {
      const dy = py + 0.5 - cy;
      const dySq = dy * dy;
      if (dySq >= outerRSq) {
        continue;
      }
      for (let px = x0; px <= x1; px += 1) {
        const dx = px + 0.5 - cx;
        const distSq = dx * dx + dySq;
        if (distSq >= outerRSq) {
          continue;
        }
        if (distSq <= innerRSq) {
          this.blendPixel(px, py, color, alpha);
        } else {
          this.blendPixel(px, py, color, (outerR - Math.sqrt(distSq)) * alpha);
        }
      }
    }
  }

  drawCapsule(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    radius: number,
    color: RgbColor,
    alpha = 1,
  ): void {
    const r = Math.max(0.75, radius);
    const outerR = r + 0.5;
    const innerR = Math.max(0, r - 0.5);
    const outerRSq = outerR * outerR;
    const innerRSq = innerR * innerR;

    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - outerR));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - outerR));
    const x1 = Math.min(this.width - 1, Math.ceil(Math.max(ax, bx) + outerR));
    const y1 = Math.min(this.height - 1, Math.ceil(Math.max(ay, by) + outerR));

    const vx = bx - ax;
    const vy = by - ay;
    const lenSq = vx * vx + vy * vy;
    const hasLength = lenSq >= 1e-6;
    const invLenSq = hasLength ? 1 / lenSq : 0;
    const hasVerticalSpan = Math.abs(vy) >= 1e-6;
    const invVy = hasVerticalSpan ? 1 / vy : 0;

    for (let py = y0; py <= y1; py += 1) {
      const pcy = py + 0.5;
      let rowX0 = x0;
      let rowX1 = x1;
      if (hasVerticalSpan) {
        const tA = (pcy - outerR - ay) * invVy;
        const tB = (pcy + outerR - ay) * invVy;
        const tLo = Math.max(0, Math.min(tA, tB));
        const tHi = Math.min(1, Math.max(tA, tB));
        if (tLo > tHi) {
          continue;
        }
        const segXLo = ax + tLo * vx;
        const segXHi = ax + tHi * vx;
        rowX0 = Math.max(x0, Math.floor(Math.min(segXLo, segXHi) - outerR));
        rowX1 = Math.min(x1, Math.ceil(Math.max(segXLo, segXHi) + outerR));
      }

      const relY = pcy - ay;
      const projY = relY * vy;
      for (let px = rowX0; px <= rowX1; px += 1) {
        const relX = px + 0.5 - ax;
        let distSq: number;
        if (!hasLength) {
          distSq = relX * relX + relY * relY;
        } else {
          let t = (relX * vx + projY) * invLenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const dx = relX - t * vx;
          const dy = relY - t * vy;
          distSq = dx * dx + dy * dy;
        }
        if (distSq >= outerRSq) {
          continue;
        }
        if (distSq <= innerRSq) {
          this.blendPixel(px, py, color, alpha);
        } else {
          this.blendPixel(px, py, color, (outerR - Math.sqrt(distSq)) * alpha);
        }
      }
    }
  }

  drawGlyphGrid(
    grid: readonly string[],
    x: number,
    y: number,
    scale: number,
    color: RgbColor,
  ): void {
    const s = Math.max(1, Math.round(scale));
    for (let row = 0; row < grid.length; row += 1) {
      const line = grid[row]!;
      for (let col = 0; col < line.length; col += 1) {
        if (line[col] === "#") {
          this.fillRect(x + col * s, y + row * s, s, s, color);
        }
      }
    }
  }

  measureText(text: string, scale: number): number {
    if (text.length === 0) {
      return 0;
    }
    const s = Math.max(1, Math.round(scale));
    return (text.length * 6 - 1) * s;
  }

  drawText(
    rawText: string,
    x: number,
    y: number,
    scale: number,
    color: RgbColor,
    align: "left" | "center" | "right" = "left",
  ): void {
    const text = rawText.toUpperCase();
    const s = Math.max(1, Math.round(scale));
    const width = this.measureText(text, s);
    let cursorX =
      align === "center"
        ? Math.round(x - width / 2)
        : align === "right"
          ? Math.round(x - width)
          : Math.round(x);
    const startY = Math.round(y);

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]!;
      const glyph = FONT_5X7[ch] ?? FONT_5X7[" "]!;
      for (let row = 0; row < 7; row += 1) {
        const bits = glyph[row] ?? 0;
        for (let col = 0; col < 5; col += 1) {
          if ((bits & (1 << (4 - col))) !== 0) {
            this.fillRect(cursorX + col * s, startY + row * s, s, s, color);
          }
        }
      }
      cursorX += 6 * s;
    }
  }
}

function drawCommonFrame(surface: RgbSurface, headerTag: string): void {
  // Traditional Washi double border
  surface.strokeRect(18, 18, OG_WIDTH - 36, OG_HEIGHT - 36, 8, COLOR_SUMI);
  surface.strokeRect(30, 30, OG_WIDTH - 60, OG_HEIGHT - 60, 2, COLOR_BORDER_MUTED);

  // Sumi top header bar
  surface.fillRect(26, 26, OG_WIDTH - 52, 86, COLOR_SUMI);

  // Vermilion Hanko seal ("紙")
  surface.fillRect(46, 40, 58, 58, COLOR_VERMILION);
  surface.strokeRect(46, 40, 58, 58, 2, COLOR_GOLD_BRIGHT);
  surface.drawGlyphGrid(HANKO_KAMI_9X9, 57, 51, 4, COLOR_CARD_BG);

  // Brand title
  surface.drawText("PAPER SUMO // EZUMO", 122, 55, 4, COLOR_CARD_BG, "left");

  // Header right badge
  const tagWidth = Math.max(180, surface.measureText(headerTag, 3) + 34);
  const tagX = OG_WIDTH - 46 - tagWidth;
  surface.fillRect(tagX, 46, tagWidth, 46, COLOR_VERMILION);
  surface.drawText(headerTag, tagX + tagWidth / 2, 59, 3, COLOR_CARD_BG, "center");
}

function drawDohyoStage(surface: RgbSurface, x: number, y: number, w: number, h: number): number {
  surface.fillRect(x, y, w, h, COLOR_CARD_BG);

  // Subtle Washi sketchbook grid
  const gridStep = 36;
  for (let gx = x + gridStep; gx < x + w; gx += gridStep) {
    surface.fillRect(gx, y + 4, 1, h - 8, COLOR_WASHI_GRID);
  }
  for (let gy = y + gridStep; gy < y + h - 104; gy += gridStep) {
    surface.fillRect(x + 4, gy, w - 8, 1, COLOR_WASHI_GRID);
  }

  // Dohyo clay platform
  const floorY = y + h - 104;
  surface.fillRect(x + 4, floorY, w - 8, 26, COLOR_DOHYO);
  surface.fillRect(x + 4, floorY + 26, w - 8, h - (floorY - y) - 30, COLOR_DOHYO_DEEP);
  surface.fillRect(x + 4, floorY, w - 8, 4, COLOR_SUMI);

  // Traditional straw tawara markers along the dohyo edge
  const tawaraCount = Math.max(6, Math.floor((w - 48) / 36));
  const spacing = (w - 48) / tawaraCount;
  for (let i = 0; i < tawaraCount; i += 1) {
    const cx = x + 24 + spacing * (i + 0.5);
    surface.fillCircle(cx, floorY + 14, 7, COLOR_TAWARA);
    surface.fillCircle(cx - 1, floorY + 13, 3, COLOR_DOHYO);
  }

  surface.strokeRect(x, y, w, h, 4, COLOR_SUMI);
  return floorY;
}

function drawRikishiStrokesOnStage(
  surface: RgbSurface,
  strokes: readonly InkStroke[],
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly flipX?: boolean;
    readonly strokeRadius: number;
  },
): void {
  if (strokes.length === 0) {
    // Graceful silhouette placeholder when strokes are unexpectedly empty
    surface.fillCircle(
      box.x + box.width / 2,
      box.y + box.height * 0.55,
      Math.min(box.width, box.height) * 0.25,
      COLOR_BORDER_MUTED,
    );
    return;
  }

  // Collect up to MAX_TOTAL_SEGMENTS segments defensively so malformed/legacy DB JSON stays O(1) bounded
  const segments: {
    readonly color: RgbColor;
    readonly ax: number;
    readonly ay: number;
    readonly bx: number;
    readonly by: number;
  }[] = [];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  outer: for (const stroke of strokes) {
    const color = INK_RGB[stroke.mat] ?? COLOR_SUMI;
    for (let i = 1; i < stroke.pts.length; i += 1) {
      const p0 = stroke.pts[i - 1]!;
      const p1 = stroke.pts[i]!;
      if (
        !Number.isFinite(p0[0]) ||
        !Number.isFinite(p0[1]) ||
        !Number.isFinite(p1[0]) ||
        !Number.isFinite(p1[1])
      ) {
        continue;
      }
      if (p0[0] < minX) minX = p0[0];
      if (p0[0] > maxX) maxX = p0[0];
      if (p0[1] < minY) minY = p0[1];
      if (p0[1] > maxY) maxY = p0[1];
      if (p1[0] < minX) minX = p1[0];
      if (p1[0] > maxX) maxX = p1[0];
      if (p1[1] < minY) minY = p1[1];
      if (p1[1] > maxY) maxY = p1[1];

      segments.push({ color, ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1] });
      if (segments.length >= MAX_TOTAL_SEGMENTS) {
        break outer;
      }
    }
  }

  if (segments.length === 0) {
    surface.fillCircle(
      box.x + box.width / 2,
      box.y + box.height * 0.55,
      Math.min(box.width, box.height) * 0.25,
      COLOR_BORDER_MUTED,
    );
    return;
  }

  const actualW = maxX - minX;
  const actualH = maxY - minY;
  const pad = box.strokeRadius * 2 + 12;
  const availW = Math.max(24, box.width - pad * 2);
  const availH = Math.max(24, box.height - pad * 2);
  // Clamp denominator only so single horizontal/vertical lines still center & ground accurately
  const scale = Math.min(availW / Math.max(24, actualW), availH / Math.max(24, actualH));

  const drawnW = actualW * scale;
  const drawnH = actualH * scale;
  const offsetX = box.x + (box.width - drawnW) / 2;
  // Ground the lowest stroke edge cleanly onto the dohyo floor line
  const offsetY = box.y + box.height - box.strokeRadius - 5 - drawnH;

  const mapX = (px: number): number => offsetX + (box.flipX ? maxX - px : px - minX) * scale;
  const mapY = (py: number): number => offsetY + (py - minY) * scale;

  // Subtle drop shadow directly under strokes
  for (const seg of segments) {
    surface.drawCapsule(
      mapX(seg.ax) + 4,
      mapY(seg.ay) + 5,
      mapX(seg.bx) + 4,
      mapY(seg.by) + 5,
      box.strokeRadius,
      COLOR_SUMI,
      0.14,
    );
  }

  // Ink strokes in exact material color
  for (const seg of segments) {
    surface.drawCapsule(
      mapX(seg.ax),
      mapY(seg.ay),
      mapX(seg.bx),
      mapY(seg.by),
      box.strokeRadius,
      seg.color,
      1,
    );
  }
}

function drawStatBar(
  surface: RgbSurface,
  x: number,
  y: number,
  width: number,
  label: string,
  score: number,
  color: RgbColor,
): void {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  surface.drawText(label, x, y + 3, 2, COLOR_SUMI, "left");
  const trackX = x + 76;
  const trackW = width - 134;
  const trackH = 18;
  surface.fillRect(trackX, y + 1, trackW, trackH, COLOR_BAR_TRACK);
  const fillW = Math.round((trackW * clamped) / 100);
  if (fillW > 0) {
    surface.fillRect(trackX, y + 1, fillW, trackH, color);
  }
  surface.strokeRect(trackX, y + 1, trackW, trackH, 2, COLOR_SUMI);
  surface.drawText(`${clamped}`, x + width, y + 3, 2, COLOR_SUMI, "right");
}

/**
 * Renders the 1200x630 static Home OGP card featuring two iconic seed rikishi facing off
 * on the sumo dohyo, rendered purely in TypeScript with zero native or external dependencies.
 */
export function renderHomeOgRgb(): OgRgbImage {
  const surface = new RgbSurface(OG_WIDTH, OG_HEIGHT, COLOR_WASHI);
  drawCommonFrame(surface, "FREE WEB GAME");

  // Left Dohyo VS Stage
  const stageX = 46;
  const stageY = 136;
  const stageW = 680;
  const stageH = 442;
  const floorY = drawDohyoStage(surface, stageX, stageY, stageW, stageH);

  // Corner labels inside stage
  surface.fillRect(stageX + 16, stageY + 16, 108, 32, COLOR_VERMILION);
  surface.drawText("EAST", stageX + 70, stageY + 25, 2, COLOR_CARD_BG, "center");
  surface.fillRect(stageX + stageW - 124, stageY + 16, 108, 32, COLOR_INDIGO);
  surface.drawText("WEST", stageX + stageW - 70, stageY + 25, 2, COLOR_CARD_BG, "center");

  // Two iconic seed rikishi facing off
  const eastSeed =
    SEED_RIKISHI_DEFINITIONS.find((r) => r.id === "npc_mid_yokozuna") ??
    SEED_RIKISHI_DEFINITIONS[0]!;
  const westSeed =
    SEED_RIKISHI_DEFINITIONS.find((r) => r.id === "npc_mid_daruma") ?? SEED_RIKISHI_DEFINITIONS[1]!;

  drawRikishiStrokesOnStage(surface, eastSeed.strokes, {
    x: stageX + 26,
    y: stageY + 58,
    width: 264,
    height: floorY - (stageY + 58),
    flipX: false,
    strokeRadius: 6.5,
  });
  drawRikishiStrokesOnStage(surface, westSeed.strokes, {
    x: stageX + stageW - 290,
    y: stageY + 58,
    width: 264,
    height: floorY - (stageY + 58),
    flipX: true,
    strokeRadius: 6.5,
  });

  // Bold center VS medallion
  const vsCx = stageX + stageW / 2;
  const vsCy = stageY + 196;
  surface.fillCircle(vsCx, vsCy, 48, COLOR_SUMI);
  surface.fillCircle(vsCx, vsCy, 42, COLOR_VERMILION);
  surface.drawText("VS", vsCx, vsCy - 14, 4, COLOR_CARD_BG, "center");

  // Stage bottom caption inside clay band
  surface.drawText(
    "15 SEC AUTO SUMO PHYSICS",
    stageX + stageW / 2,
    floorY + 52,
    3,
    COLOR_CARD_BG,
    "center",
  );

  // Right Pitch Panel
  const rightX = 750;
  const rightW = 404;
  surface.drawText("DRAW YOUR", rightX, 146, 5, COLOR_SUMI, "left");
  surface.drawText("RIKISHI!", rightX, 198, 5, COLOR_VERMILION, "left");
  surface.drawText("HAND-DRAWN 2D SUMO", rightX, 256, 2, COLOR_TEXT_SUB, "left");
  surface.drawText("ZERO LOGIN - INSTANT PLAY", rightX, 282, 2, COLOR_TEXT_SUB, "left");

  // Ink Material Legend Box
  surface.fillRect(rightX, 320, rightW, 152, COLOR_CARD_BG);
  surface.strokeRect(rightX, 320, rightW, 152, 3, COLOR_SUMI);

  surface.fillCircle(rightX + 28, 350, 11, COLOR_SUMI);
  surface.drawText("BLACK : STABLE", rightX + 54, 343, 2, COLOR_SUMI, "left");

  surface.fillCircle(rightX + 28, 396, 11, COLOR_VERMILION);
  surface.drawText("RED   : BOUNCY", rightX + 54, 389, 2, COLOR_VERMILION, "left");

  surface.fillCircle(rightX + 28, 442, 11, COLOR_INDIGO);
  surface.drawText("BLUE  : SLIPPY", rightX + 54, 435, 2, COLOR_INDIGO, "left");

  // Bottom CTA Pill
  surface.fillRect(rightX, 498, rightW, 80, COLOR_VERMILION);
  surface.strokeRect(rightX, 498, rightW, 80, 4, COLOR_SUMI);
  surface.drawText("PLAY NOW >>", rightX + rightW / 2, 524, 4, COLOR_CARD_BG, "center");

  return { width: OG_WIDTH, height: OG_HEIGHT, rgb: surface.data };
}

/**
 * Renders the 1200x630 dynamic Challenge OGP card for a specific D1 rikishi, displaying
 * their actual hand-drawn strokes, weight class, Yokozuna/Kinboshi status, and stats.
 */
export function renderRikishiOgRgb(rikishi: RikishiPublicDto): OgRgbImage {
  const surface = new RgbSurface(OG_WIDTH, OG_HEIGHT, COLOR_WASHI);
  drawCommonFrame(surface, "CHALLENGE");

  // Left Rikishi Dohyo Stage
  const stageX = 46;
  const stageY = 136;
  const stageW = 610;
  const stageH = 442;
  const floorY = drawDohyoStage(surface, stageX, stageY, stageW, stageH);

  // Actual hand-drawn rikishi strokes
  drawRikishiStrokesOnStage(surface, rikishi.strokes, {
    x: stageX + 95,
    y: stageY + 62,
    width: stageW - 190,
    height: floorY - (stageY + 62),
    flipX: false,
    strokeRadius: 7.5,
  });

  // Yokozuna ribbon badge (top-left of stage)
  if (rikishi.isYokozuna) {
    surface.fillRect(stageX + 16, stageY + 16, 226, 42, COLOR_GOLD);
    surface.strokeRect(stageX + 16, stageY + 16, 226, 42, 3, COLOR_SUMI);
    surface.drawGlyphGrid(CROWN_9X7, stageX + 28, stageY + 26, 3, COLOR_CARD_BG);
    surface.drawText("YOKOZUNA", stageX + 66, stageY + 28, 3, COLOR_CARD_BG, "left");
  }

  // Kinboshi star count pill (top-right of stage)
  if (rikishi.kinboshiCount > 0) {
    const label = `X${rikishi.kinboshiCount}`;
    const pillW = Math.max(108, surface.measureText(label, 3) + 56);
    const pillX = stageX + stageW - 16 - pillW;
    surface.fillRect(pillX, stageY + 16, pillW, 42, COLOR_SUMI);
    surface.strokeRect(pillX, stageY + 16, pillW, 42, 3, COLOR_GOLD);
    surface.drawGlyphGrid(STAR_9X9, pillX + 12, stageY + 23, 3, COLOR_GOLD_BRIGHT);
    surface.drawText(label, pillX + 46, stageY + 28, 3, COLOR_GOLD_BRIGHT, "left");
  }

  // Stage bottom caption inside clay band
  const inkText = `INK ${Math.round(rikishi.inkPercent)}%  /  ${rikishi.wins}W - ${rikishi.losses}L`;
  surface.drawText(inkText, stageX + stageW / 2, floorY + 52, 3, COLOR_CARD_BG, "center");

  // Right Info Panel
  const rightX = 684;
  const rightW = 470;

  // Weight Class Banner
  const classSpec = WEIGHT_CLASS_BADGE[rikishi.weightClass];
  surface.fillRect(rightX, 136, rightW, 56, classSpec.color);
  surface.strokeRect(rightX, 136, rightW, 56, 4, COLOR_SUMI);
  surface.drawText(classSpec.label, rightX + rightW / 2, 154, 3, COLOR_CARD_BG, "center");

  // KPI Cards: Best Streak & Win Rate
  const kpiY = 212;
  const kpiH = 104;
  const kpiGap = 18;
  const kpiW = (rightW - kpiGap) / 2;

  surface.fillRect(rightX, kpiY, kpiW, kpiH, COLOR_CARD_BG);
  surface.strokeRect(rightX, kpiY, kpiW, kpiH, 3, COLOR_SUMI);
  surface.drawText("BEST STREAK", rightX + kpiW / 2, kpiY + 14, 2, COLOR_TEXT_SUB, "center");
  surface.drawText(
    `${rikishi.bestStreak}`,
    rightX + kpiW / 2,
    kpiY + 46,
    5,
    COLOR_VERMILION,
    "center",
  );

  const kpi2X = rightX + kpiW + kpiGap;
  surface.fillRect(kpi2X, kpiY, kpiW, kpiH, COLOR_CARD_BG);
  surface.strokeRect(kpi2X, kpiY, kpiW, kpiH, 3, COLOR_SUMI);
  surface.drawText("WIN RATE", kpi2X + kpiW / 2, kpiY + 14, 2, COLOR_TEXT_SUB, "center");
  surface.drawText(`${rikishi.winRate}%`, kpi2X + kpiW / 2, kpiY + 46, 5, COLOR_SUMI, "center");

  // Physical Spec Bars Card
  const statY = 334;
  const statH = 142;
  surface.fillRect(rightX, statY, rightW, statH, COLOR_CARD_BG);
  surface.strokeRect(rightX, statY, rightW, statH, 3, COLOR_SUMI);

  drawStatBar(surface, rightX + 20, statY + 22, rightW - 40, "MASS", rikishi.massScore, COLOR_SUMI);
  drawStatBar(
    surface,
    rightX + 20,
    statY + 62,
    rightW - 40,
    "STAB",
    rikishi.stabilityScore,
    COLOR_EMERALD,
  );
  drawStatBar(
    surface,
    rightX + 20,
    statY + 102,
    rightW - 40,
    "AGIL",
    rikishi.agilityScore,
    COLOR_INDIGO,
  );

  // Bottom Challenge CTA Pill
  surface.fillRect(rightX, 498, rightW, 80, COLOR_VERMILION);
  surface.strokeRect(rightX, 498, rightW, 80, 4, COLOR_SUMI);
  surface.drawText("1-TAP BATTLE >>", rightX + rightW / 2, 524, 4, COLOR_CARD_BG, "center");

  return { width: OG_WIDTH, height: OG_HEIGHT, rgb: surface.data };
}

/**
 * Renders the 1200x630 dynamic Match Replay OGP card featuring both fighters' actual hand-drawn
 * strokes facing off on the dohyo, winner ribbon, Kinboshi badge, and bout duration.
 */
export function renderMatchOgRgb(match: MatchDetailDto): OgRgbImage {
  const surface = new RgbSurface(OG_WIDTH, OG_HEIGHT, COLOR_WASHI);
  const topLabel = match.isKinboshi
    ? "KINBOSHI!"
    : match.mode === "sparring"
      ? "SPARRING"
      : "MATCH REPLAY";
  drawCommonFrame(surface, topLabel);

  const stageX = 46;
  const stageY = 136;
  const stageW = 1108;
  const stageH = 382;
  const floorY = drawDohyoStage(surface, stageX, stageY, stageW, stageH);

  const eastWon = match.winnerSide === "east";

  // East & West side banners
  surface.fillRect(stageX + 18, stageY + 16, 200, 40, eastWon ? COLOR_VERMILION : COLOR_SUMI);
  surface.strokeRect(stageX + 18, stageY + 16, 200, 40, 3, COLOR_SUMI);
  surface.drawText(
    eastWon ? "EAST WIN!" : "EAST",
    stageX + 118,
    stageY + 26,
    3,
    COLOR_CARD_BG,
    "center",
  );

  surface.fillRect(
    stageX + stageW - 218,
    stageY + 16,
    200,
    40,
    !eastWon ? COLOR_VERMILION : COLOR_INDIGO,
  );
  surface.strokeRect(stageX + stageW - 218, stageY + 16, 200, 40, 3, COLOR_SUMI);
  surface.drawText(
    !eastWon ? "WEST WIN!" : "WEST",
    stageX + stageW - 118,
    stageY + 26,
    3,
    COLOR_CARD_BG,
    "center",
  );

  // Actual hand-drawn strokes for both fighters facing each other
  drawRikishiStrokesOnStage(surface, match.east.strokes, {
    x: stageX + 64,
    y: stageY + 66,
    width: 360,
    height: floorY - (stageY + 66),
    flipX: false,
    strokeRadius: 7.5,
  });
  drawRikishiStrokesOnStage(surface, match.west.strokes, {
    x: stageX + stageW - 424,
    y: stageY + 66,
    width: 360,
    height: floorY - (stageY + 66),
    flipX: true,
    strokeRadius: 7.5,
  });

  // Center VS / Kinboshi medallion
  const vsCx = stageX + stageW / 2;
  const vsCy = stageY + 172;
  surface.fillCircle(vsCx, vsCy, 56, COLOR_SUMI);
  surface.fillCircle(vsCx, vsCy, 49, match.isKinboshi ? COLOR_GOLD : COLOR_VERMILION);
  if (match.isKinboshi) {
    surface.drawGlyphGrid(STAR_9X9, vsCx - 14, vsCy - 34, 3, COLOR_GOLD_BRIGHT);
    surface.drawText("VS", vsCx, vsCy + 2, 3, COLOR_CARD_BG, "center");
  } else {
    surface.drawText("VS", vsCx, vsCy - 14, 4, COLOR_CARD_BG, "center");
  }

  // Stage bottom clay band: weight class + duration + outcome
  const classSpec = WEIGHT_CLASS_BADGE[match.weightClass];
  const sec = (match.durationMs / 1000).toFixed(1);
  const outcomeCaption = `${classSpec.label}  /  ${sec}S  /  ${eastWon ? "EAST VICTORY" : "WEST VICTORY"}`;
  surface.drawText(outcomeCaption, stageX + stageW / 2, floorY + 34, 3, COLOR_CARD_BG, "center");

  // Bottom bar: Class badge + Replay CTA
  const barY = 532;
  const barH = 56;
  surface.fillRect(stageX, barY, 270, barH, classSpec.color);
  surface.strokeRect(stageX, barY, 270, barH, 3, COLOR_SUMI);
  surface.drawText(classSpec.label, stageX + 135, barY + 18, 3, COLOR_CARD_BG, "center");

  const ctaX = stageX + 288;
  const ctaW = stageW - 288;
  surface.fillRect(ctaX, barY, ctaW, barH, COLOR_VERMILION);
  surface.strokeRect(ctaX, barY, ctaW, barH, 3, COLOR_SUMI);
  surface.drawText(
    "WATCH 60FPS REPLAY & 1-TAP BATTLE >>",
    ctaX + ctaW / 2,
    barY + 18,
    3,
    COLOR_CARD_BG,
    "center",
  );

  return { width: OG_WIDTH, height: OG_HEIGHT, rgb: surface.data };
}
