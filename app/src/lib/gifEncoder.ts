import { interpolateReplayFrame, renderBattleStageFrame } from "./battleStageCanvas";
import type { MatchDetailDto } from "./types";

/**
 * Tailored 32-color (5-bit) global palette matching Paper Sumo's washi, sumi, vermilion,
 * ice-blue, gold, straw-dohyo, and tsuri-yane colors for crisp zero-dependency GIF89a export.
 */
const SUMO_GIF_PALETTE: readonly (readonly [number, number, number])[] = [
  [247, 241, 227], // 0: washi bg (#f7f1e3)
  [255, 253, 247], // 1: paper white (#fffdf7)
  [246, 231, 212], // 2: sudden death washi (#f6e7d4)
  [230, 218, 196], // 3: pit sand (#e6dac4)
  [201, 171, 120], // 4: dohyo clay (#c9ab78)
  [156, 124, 72], // 5: tawara straw (#9c7c48)
  [92, 69, 41], // 6: dohyo wood (#5c4529)
  [31, 25, 22], // 7: sumi ink (#1f1916)
  [84, 74, 66], // 8: sumi mid (#544a42)
  [145, 134, 120], // 9: muted stone
  [198, 40, 40], // 10: vermilion / rubber red (#c62828)
  [158, 26, 26], // 11: dark vermilion
  [235, 110, 95], // 12: coral highlight
  [26, 93, 201], // 13: ice blue (#1a5dc9)
  [16, 62, 145], // 14: deep blue
  [115, 170, 240], // 15: pale ice gleam
  [181, 137, 0], // 16: gold (#b58900)
  [232, 196, 70], // 17: bright gold
  [247, 232, 176], // 18: soft gold
  [81, 45, 168], // 19: tsuri-yane purple (#512da8)
  [130, 90, 205], // 20: light purple
  [215, 195, 168], // 21: warm wall stripe
  [184, 166, 140], // 22: darker wall stripe
  [110, 98, 86], // 23: shadow gray
  [60, 50, 44], // 24: dark shadow
  [245, 205, 195], // 25: pale red tint
  [200, 222, 250], // 26: pale blue tint
  [166, 112, 46], // 27: warm bronze
  [120, 76, 30], // 28: deep bronze
  [255, 255, 255], // 29: pure white
  [0, 0, 0], // 30: pure black
  [218, 165, 32], // 31: goldenrod
];

export interface GifFrameInput {
  readonly rgba: Uint8ClampedArray;
  /** Delay in centiseconds (1/100s). Example: 10 = 100ms. */
  readonly delayCs: number;
}

export interface GifEncodeOptions {
  readonly width: number;
  readonly height: number;
  readonly frames: readonly GifFrameInput[];
}

function quantizePixel(r: number, g: number, b: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < SUMO_GIF_PALETTE.length; i += 1) {
    const c = SUMO_GIF_PALETTE[i]!;
    const dr = r - c[0];
    const dg = g - c[1];
    const db = b - c[2];
    const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist === 0) {
        break;
      }
    }
  }
  return bestIdx;
}

function mapRgbaToIndices(rgba: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const indices = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const base = i * 4;
    indices[i] = quantizePixel(rgba[base] ?? 247, rgba[base + 1] ?? 241, rgba[base + 2] ?? 227);
  }
  return indices;
}

/**
 * Variable-width GIF LZW encoder with minCodeSize = 5 (for 32-color global table) and
 * clean clear-code resets whenever the dictionary fills at 4096 entries.
 */
function encodeLzw(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const maxTableSize = 4096;

  // Prefix+pixel dictionary keyed by (prefix << 8) | pixel, cleared at 4096 entries
  const dict = new Map<number, number>();
  const subBlockBytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;

  const emitCode = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      subBlockBytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  emitCode(clearCode);

  if (indices.length > 0) {
    let prefix = indices[0]!;
    for (let i = 1; i < indices.length; i += 1) {
      const k = indices[i]!;
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emitCode(prefix);
        if (nextCode < maxTableSize) {
          dict.set(key, nextCode);
          nextCode += 1;
          if (nextCode > 1 << codeSize && codeSize < 12) {
            codeSize += 1;
          }
        } else {
          emitCode(clearCode);
          resetDict();
        }
        prefix = k;
      }
    }
    emitCode(prefix);
  }

  emitCode(endCode);
  if (bitCount > 0) {
    subBlockBytes.push(bitBuffer & 0xff);
  }

  // Pack into GIF LZW sub-blocks (max 255 bytes per block) + 0x00 terminator
  const out: number[] = [minCodeSize];
  for (let offset = 0; offset < subBlockBytes.length; offset += 255) {
    const chunkLen = Math.min(255, subBlockBytes.length - offset);
    out.push(chunkLen);
    for (let j = 0; j < chunkLen; j += 1) {
      out.push(subBlockBytes[offset + j]!);
    }
  }
  out.push(0x00);
  return new Uint8Array(out);
}

function writeUint16LE(out: number[], value: number): void {
  out.push(value & 0xff, (value >> 8) & 0xff);
}

/**
 * Encodes one or more RGBA frames into an animated, looping GIF89a binary.
 */
export function encodeGif89a(options: GifEncodeOptions): Uint8Array {
  const width = Math.floor(options.width);
  const height = Math.floor(options.height);
  if (width <= 0 || height <= 0 || width > 2048 || height > 2048 || options.frames.length === 0) {
    throw new Error("Invalid GIF dimensions or empty frames");
  }

  const pixelCount = width * height;
  const out: number[] = [];

  // Header: "GIF89a"
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

  // Logical Screen Descriptor
  writeUint16LE(out, width);
  writeUint16LE(out, height);
  // Global color table flag (1) | color res (4 << 4) | sort (0) | size (4 => 2^(4+1) = 32)
  out.push(0x80 | 0x40 | 0x04);
  out.push(0x00); // Background color index
  out.push(0x00); // Pixel aspect ratio

  // Global Color Table (32 * 3 bytes)
  for (const rgb of SUMO_GIF_PALETTE) {
    out.push(rgb[0], rgb[1], rgb[2]);
  }

  // NETSCAPE2.0 Application Extension (infinite loop)
  out.push(
    0x21,
    0xff,
    0x0b,
    0x4e,
    0x45,
    0x54,
    0x53,
    0x43,
    0x41,
    0x50,
    0x45,
    0x32,
    0x2e,
    0x30,
    0x03,
    0x01,
    0x00,
    0x00,
    0x00,
  );

  for (const frame of options.frames) {
    if (frame.rgba.length < pixelCount * 4) {
      throw new Error("GIF frame RGBA buffer too small");
    }
    const delay = Math.max(2, Math.min(500, Math.round(frame.delayCs)));

    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x04);
    writeUint16LE(out, delay);
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    writeUint16LE(out, 0);
    writeUint16LE(out, 0);
    writeUint16LE(out, width);
    writeUint16LE(out, height);
    out.push(0x00); // No local color table

    const indices = mapRgbaToIndices(frame.rgba, pixelCount);
    const lzw = encodeLzw(indices, 5);
    for (let i = 0; i < lzw.length; i += 1) {
      out.push(lzw[i]!);
    }
  }

  // GIF Trailer
  out.push(0x3b);
  return new Uint8Array(out);
}

/**
 * Renders the decisive final 3 seconds of a match (slow-motion finish + Kimarite stamp)
 * as a lightweight client-side GIF89a Blob (240x180, ~20 frames).
 */
export function renderMatchHighlightGif(match: MatchDetailDto): Blob | null {
  if (typeof document === "undefined") {
    return null;
  }
  const width = 240;
  const height = 180;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  const endMs =
    match.replay.frames.length > 0
      ? match.replay.frames[match.replay.frames.length - 1]![0]
      : match.durationMs;
  const startMs = Math.max(0, endMs - 3000);
  const clipDuration = Math.max(200, endMs - startMs);
  const actionFrameCount = 18;
  const frames: GifFrameInput[] = [];

  for (let i = 0; i < actionFrameCount; i += 1) {
    const ratio = actionFrameCount > 1 ? i / (actionFrameCount - 1) : 1;
    // Slight ease-out slow-motion toward the decisive finish
    const eased = 1 - Math.pow(1 - ratio, 1.35);
    const tMs = startMs + eased * clipDuration;
    const interp = interpolateReplayFrame(match.replay.frames, tMs);

    const finishFocusX = Math.max(
      120,
      Math.min(match.replay.stageWidth - 120, (interp.eastX + interp.westX) / 2),
    );
    const finishFocusY = Math.max(
      110,
      Math.min(match.replay.dohyoY - 25, (interp.eastY + interp.westY) / 2),
    );
    const zoom = 1 + ratio * 0.14;
    const speedLinesAlpha = ratio > 0.65 ? (ratio - 0.65) * 1.1 : 0;

    renderBattleStageFrame(ctx, width, height, {
      match,
      frame: interp,
      reducedMotion: false,
      vfx: {
        cameraZoom: zoom,
        cameraFocusX: finishFocusX,
        cameraFocusY: finishFocusY,
        speedLinesAlpha,
      },
      kimariteStamp: null,
    });
    const imgData = ctx.getImageData(0, 0, width, height);
    frames.push({
      rgba: imgData.data,
      delayCs: i >= actionFrameCount - 4 ? 14 : 9,
    });
  }

  // Final Kimarite calligraphy stamp hold frames
  const finalFrame = interpolateReplayFrame(match.replay.frames, endMs);
  for (const [progress, delayCs] of [
    [0.55, 14],
    [1.0, 140],
  ] as const) {
    renderBattleStageFrame(ctx, width, height, {
      match,
      frame: finalFrame,
      reducedMotion: true,
      kimariteStamp: {
        kimarite: match.kimarite,
        winnerSide: match.winnerSide,
        isKinboshi: match.isKinboshi,
        progress,
      },
    });
    const imgData = ctx.getImageData(0, 0, width, height);
    frames.push({ rgba: imgData.data, delayCs });
  }

  const bytes = encodeGif89a({ width, height, frames });
  return new Blob([bytes.buffer as ArrayBuffer], { type: "image/gif" });
}
