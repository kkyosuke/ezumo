import { describe, expect, test } from "bun:test";
import { interpolateReplayFrame } from "./battleStageCanvas";
import { encodeGif89a } from "./gifEncoder";
import type { ReplayFrame } from "./types";

/**
 * Lightweight standard GIF89a LZW decoder used purely in unit tests to verify
 * exact round-trip pixel fidelity and multiple 4096-entry dictionary clear resets.
 */
function decodeFirstGifFrame(bytes: Uint8Array): {
  readonly width: number;
  readonly height: number;
  readonly palette: readonly (readonly [number, number, number])[];
  readonly pixels: readonly number[];
  readonly clearCount: number;
} {
  let pos = 6; // Skip "GIF89a"
  const width = bytes[pos]! | (bytes[pos + 1]! << 8);
  const height = bytes[pos + 2]! | (bytes[pos + 3]! << 8);
  const packed = bytes[pos + 4]!;
  pos += 7; // Skip LSD

  const gctSize = packed & 0x80 ? 1 << ((packed & 0x07) + 1) : 0;
  const palette: Array<readonly [number, number, number]> = [];
  for (let i = 0; i < gctSize; i += 1) {
    palette.push([bytes[pos]!, bytes[pos + 1]!, bytes[pos + 2]!]);
    pos += 3;
  }

  // Skip extensions until Image Descriptor (0x2c)
  while (pos < bytes.length && bytes[pos] !== 0x2c) {
    if (bytes[pos] === 0x21) {
      pos += 2; // introducer + label
      while (pos < bytes.length && bytes[pos] !== 0) {
        pos += 1 + bytes[pos]!;
      }
      pos += 1; // block terminator
    } else {
      throw new Error(`Unexpected GIF block byte: 0x${bytes[pos]!.toString(16)}`);
    }
  }
  pos += 10; // Skip Image Descriptor (no LCT)

  const minCodeSize = bytes[pos++]!;
  const compressed: number[] = [];
  while (pos < bytes.length && bytes[pos] !== 0) {
    const len = bytes[pos++]!;
    for (let i = 0; i < len; i += 1) {
      compressed.push(bytes[pos++]!);
    }
  }

  // Standard GIF LSB-first variable-width LZW decode
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let bitPos = 0;

  const readCode = (): number => {
    let val = 0;
    for (let b = 0; b < codeSize; b += 1) {
      const byteIdx = (bitPos + b) >> 3;
      const bitIdx = (bitPos + b) & 7;
      val |= (((compressed[byteIdx] ?? 0) >> bitIdx) & 1) << b;
    }
    bitPos += codeSize;
    return val;
  };

  let table: number[][] = [];
  const resetTable = () => {
    table = [];
    for (let i = 0; i < clearCode; i += 1) {
      table.push([i]);
    }
    table.push([], []); // clearCode, endCode placeholders
    codeSize = minCodeSize + 1;
  };
  resetTable();

  const pixels: number[] = [];
  let prevEntry: number[] | null = null;
  let clearCount = 0;

  while (bitPos < compressed.length * 8) {
    const code = readCode();
    if (code === clearCode) {
      clearCount += 1;
      resetTable();
      prevEntry = null;
      continue;
    }
    if (code === endCode) {
      break;
    }

    let entry: number[];
    if (code < table.length) {
      entry = table[code]!;
    } else if (code === table.length && prevEntry) {
      entry = [...prevEntry, prevEntry[0]!];
    } else {
      throw new Error(`Corrupt LZW code ${code} (table size ${table.length})`);
    }

    for (const px of entry) {
      pixels.push(px);
    }

    if (prevEntry && table.length < 4096) {
      table.push([...prevEntry, entry[0]!]);
      if (table.length === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
      }
    }
    prevEntry = entry;
  }

  return { width, height, palette, pixels, clearCount };
}

describe("gifEncoder & battleStageCanvas interpolation", () => {
  test("encodes a valid multi-frame looping GIF89a binary with header, NETSCAPE2.0, and trailer", () => {
    const width = 24;
    const height = 18;
    const rgba1 = new Uint8ClampedArray(width * height * 4);
    const rgba2 = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba1[i * 4] = 247;
      rgba1[i * 4 + 1] = 241;
      rgba1[i * 4 + 2] = 227;
      rgba1[i * 4 + 3] = 255;

      rgba2[i * 4] = i % 2 === 0 ? 198 : 31;
      rgba2[i * 4 + 1] = i % 2 === 0 ? 40 : 25;
      rgba2[i * 4 + 2] = i % 2 === 0 ? 40 : 22;
      rgba2[i * 4 + 3] = 255;
    }

    const bytes = encodeGif89a({
      width,
      height,
      frames: [
        { rgba: rgba1, delayCs: 10 },
        { rgba: rgba2, delayCs: 12 },
      ],
    });

    const magic = new TextDecoder().decode(bytes.slice(0, 6));
    expect(magic).toBe("GIF89a");
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    const fullLatin1 = new TextDecoder("latin1").decode(bytes);
    expect(fullLatin1).toContain("NETSCAPE2.0");

    const decoded = decodeFirstGifFrame(bytes);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.pixels.length).toBe(width * height);
    expect(decoded.pixels.every((idx) => idx === 0)).toBe(true);
  });

  test("triggers multiple 4096-entry LZW clear-code resets on 240x180 high-entropy frame and round-trips every pixel exactly", () => {
    const width = 240;
    const height = 180;
    const totalPixels = width * height;
    const noisy = new Uint8ClampedArray(totalPixels * 4);
    const paletteProbe = decodeFirstGifFrame(
      encodeGif89a({
        width: 1,
        height: 1,
        frames: [{ rgba: new Uint8ClampedArray([247, 241, 227, 255]), delayCs: 10 }],
      }),
    ).palette;

    // Use upper bits of LCG (full 2^32 period) so LZW dictionary genuinely overflows 4096 entries multiple times
    const expectedIndices = new Uint8Array(totalPixels);
    let seed = 1337;
    for (let i = 0; i < totalPixels; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const idx = (seed >>> 20) % paletteProbe.length;
      expectedIndices[i] = idx;
      const rgb = paletteProbe[idx]!;
      noisy[i * 4] = rgb[0];
      noisy[i * 4 + 1] = rgb[1];
      noisy[i * 4 + 2] = rgb[2];
      noisy[i * 4 + 3] = 255;
    }

    const bytes = encodeGif89a({
      width,
      height,
      frames: [{ rgba: noisy, delayCs: 8 }],
    });
    expect(bytes[0]).toBe(0x47);
    expect(bytes[bytes.length - 1]).toBe(0x3b);

    const decoded = decodeFirstGifFrame(bytes);
    // 43,200 high-entropy pixels must overflow 4096 entries multiple times (initial clear + >= 4 resets)
    expect(decoded.clearCount).toBeGreaterThanOrEqual(5);
    expect(decoded.pixels.length).toBe(totalPixels);
    for (let i = 0; i < totalPixels; i += 1) {
      if (decoded.pixels[i] !== expectedIndices[i]) {
        throw new Error(
          `Pixel mismatch at ${i}: got ${decoded.pixels[i]}, expected ${expectedIndices[i]}`,
        );
      }
    }
  });

  test("rejects invalid GIF dimensions or empty frames", () => {
    expect(() => encodeGif89a({ width: 0, height: 10, frames: [] })).toThrow();
    expect(() =>
      encodeGif89a({
        width: 10,
        height: 10,
        frames: [{ rgba: new Uint8ClampedArray(4), delayCs: 10 }],
      }),
    ).toThrow();
  });

  test("interpolates replay keyframes smoothly including shortest-path angle wrap-around", () => {
    const frames: ReplayFrame[] = [
      [0, 100, 200, Math.PI - 0.1, 300, 200, 0, 0, 1, 0],
      [100, 200, 180, -Math.PI + 0.1, 260, 210, 0.4, 0.08, 2, 0.8],
    ];
    const mid = interpolateReplayFrame(frames, 50);
    expect(mid.eastX).toBeCloseTo(150, 3);
    expect(mid.eastY).toBeCloseTo(190, 3);
    expect(Math.abs(mid.eastAngle)).toBeCloseTo(Math.PI, 2);
    expect(mid.westX).toBeCloseTo(280, 3);
    expect(mid.dohyoTilt).toBeCloseTo(0.04, 3);

    const before = interpolateReplayFrame(frames, -10);
    expect(before.eastX).toBe(100);
    const after = interpolateReplayFrame(frames, 999);
    expect(after.eastX).toBe(200);
    const empty = interpolateReplayFrame([], 50);
    expect(empty.tMs).toBe(0);
  });
});
