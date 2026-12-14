import { describe, expect, test } from "bun:test";
import { buildQrSvgPath, encodeQrCode, type QrMatrix, renderQrToCanvas } from "./qrCode";

/**
 * Independent ISO/IEC 18004 verifier & decoder used in unit tests to mathematically prove
 * that every QR matrix produced by `encodeQrCode` has valid finder/separator/timing/alignment/
 * format/version bits, zero Reed-Solomon error syndromes across all blocks, and decodes back
 * to the exact input string.
 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

const ALIGNMENT_CENTERS: Record<number, readonly number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const BLOCK_SPECS_M: Record<
  number,
  { ec: number; g1: number; g1Data: number; g2: number; g2Data: number }
> = {
  1: { ec: 10, g1: 1, g1Data: 16, g2: 0, g2Data: 0 },
  2: { ec: 16, g1: 1, g1Data: 28, g2: 0, g2Data: 0 },
  3: { ec: 26, g1: 1, g1Data: 44, g2: 0, g2Data: 0 },
  4: { ec: 18, g1: 2, g1Data: 32, g2: 0, g2Data: 0 },
  5: { ec: 24, g1: 2, g1Data: 43, g2: 0, g2Data: 0 },
  6: { ec: 16, g1: 4, g1Data: 27, g2: 0, g2Data: 0 },
  7: { ec: 18, g1: 4, g1Data: 31, g2: 0, g2Data: 0 },
  8: { ec: 22, g1: 2, g1Data: 38, g2: 2, g2Data: 39 },
  9: { ec: 22, g1: 3, g1Data: 36, g2: 2, g2Data: 37 },
  10: { ec: 26, g1: 4, g1Data: 43, g2: 1, g2Data: 44 },
};

function isMaskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function verifyAndDecodeQr(qr: QrMatrix): string {
  const { version, size, modules } = qr;
  expect(size).toBe(version * 4 + 17);
  expect(modules).toHaveLength(size * size);

  const get = (r: number, c: number): number => (modules[r * size + c] ? 1 : 0);

  // Verify 3 finder patterns (7x7) + 1-module white separator
  for (const [top, left] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ] as const) {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const dist = Math.max(Math.abs(dy - 3), Math.abs(dx - 3));
        expect(get(r, c)).toBe(dist !== 2 && dist !== 4 ? 1 : 0);
      }
    }
  }

  // Verify timing patterns (row 6 and col 6 between separators)
  for (let i = 8; i < size - 8; i += 1) {
    const expected = i % 2 === 0 ? 1 : 0;
    expect(get(6, i)).toBe(expected);
    expect(get(i, 6)).toBe(expected);
  }

  // Verify dark module
  expect(get(size - 8, 8)).toBe(1);

  // Verify alignment patterns (5x5)
  const centers = ALIGNMENT_CENTERS[version] ?? [];
  for (let iy = 0; iy < centers.length; iy += 1) {
    for (let ix = 0; ix < centers.length; ix += 1) {
      if (
        (iy === 0 && ix === 0) ||
        (iy === 0 && ix === centers.length - 1) ||
        (iy === centers.length - 1 && ix === 0)
      ) {
        continue;
      }
      const cy = centers[iy]!;
      const cx = centers[ix]!;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          expect(get(cy + dy, cx + dx)).toBe(dist !== 1 ? 1 : 0);
        }
      }
    }
  }

  // Verify both copies of 15-bit format information match and satisfy BCH(15,5)
  let fmtA = 0;
  for (let i = 0; i <= 5; i += 1) fmtA = (fmtA << 1) | get(8, i);
  fmtA = (fmtA << 1) | get(8, 7);
  fmtA = (fmtA << 1) | get(8, 8);
  fmtA = (fmtA << 1) | get(7, 8);
  for (let i = 5; i >= 0; i -= 1) fmtA = (fmtA << 1) | get(i, 8);

  let fmtB = 0;
  for (let i = 0; i < 7; i += 1) fmtB = (fmtB << 1) | get(size - 1 - i, 8);
  for (let i = 0; i < 8; i += 1) fmtB = (fmtB << 1) | get(8, size - 8 + i);

  expect(fmtA).toBe(fmtB);
  const unmaskedFmt = fmtA ^ 0x5412;
  let fmtRem = unmaskedFmt;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((fmtRem >>> bit) & 1) fmtRem ^= 0x537 << (bit - 10);
  }
  expect(fmtRem).toBe(0);

  const eccBits = (unmaskedFmt >>> 13) & 0x3;
  const maskPattern = (unmaskedFmt >>> 10) & 0x7;
  expect(eccBits).toBe(0b00); // Level M

  // Verify version information for V7+
  if (version >= 7) {
    let vA = 0;
    let vB = 0;
    for (let i = 17; i >= 0; i -= 1) {
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      vA = (vA << 1) | get(a, b);
      vB = (vB << 1) | get(b, a);
    }
    expect(vA).toBe(vB);
    expect(vA >>> 12).toBe(version);
    let vRem = vA;
    for (let bit = 17; bit >= 12; bit -= 1) {
      if ((vRem >>> bit) & 1) vRem ^= 0x1f25 << (bit - 12);
    }
    expect(vRem).toBe(0);
  }

  // Mark function modules to extract data bits
  const isFunc = new Uint8Array(size * size);
  const markRect = (r0: number, c0: number, r1: number, c1: number) => {
    for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r += 1) {
      for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c += 1) {
        isFunc[r * size + c] = 1;
      }
    }
  };
  markRect(0, 0, 8, 8);
  markRect(0, size - 8, 8, size - 1);
  markRect(size - 8, 0, size - 1, 8);
  for (let i = 0; i < size; i += 1) {
    isFunc[6 * size + i] = 1;
    isFunc[i * size + 6] = 1;
  }
  for (let iy = 0; iy < centers.length; iy += 1) {
    for (let ix = 0; ix < centers.length; ix += 1) {
      if (
        (iy === 0 && ix === 0) ||
        (iy === 0 && ix === centers.length - 1) ||
        (iy === centers.length - 1 && ix === 0)
      ) {
        continue;
      }
      markRect(centers[iy]! - 2, centers[ix]! - 2, centers[iy]! + 2, centers[ix]! + 2);
    }
  }
  if (version >= 7) {
    markRect(0, size - 11, 5, size - 9);
    markRect(size - 11, 0, size - 9, 5);
  }

  // Extract unmasked codewords in zig-zag order
  const rawBits: number[] = [];
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = rightCol - dx;
        if (isFunc[r * size + c]) continue;
        const bit = get(r, c) ^ (isMaskBit(maskPattern, r, c) ? 1 : 0);
        rawBits.push(bit);
      }
    }
    upward = !upward;
  }

  const spec = BLOCK_SPECS_M[version]!;
  const totalCodewords = spec.g1 * (spec.g1Data + spec.ec) + spec.g2 * (spec.g2Data + spec.ec);
  const codewords = new Uint8Array(totalCodewords);
  for (let i = 0; i < totalCodewords; i += 1) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | rawBits[i * 8 + b]!;
    }
    codewords[i] = val;
  }

  // De-interleave blocks and verify Reed-Solomon syndromes == 0 for every block
  const blockCount = spec.g1 + spec.g2;
  const dataBlocks: number[][] = Array.from({ length: blockCount }, () => []);
  const ecBlocks: number[][] = Array.from({ length: blockCount }, () => []);
  let cursor = 0;
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let col = 0; col < maxDataLen; col += 1) {
    for (let b = 0; b < blockCount; b += 1) {
      const limit = b < spec.g1 ? spec.g1Data : spec.g2Data;
      if (col < limit) {
        dataBlocks[b]!.push(codewords[cursor]!);
        cursor += 1;
      }
    }
  }
  for (let col = 0; col < spec.ec; col += 1) {
    for (let b = 0; b < blockCount; b += 1) {
      ecBlocks[b]!.push(codewords[cursor]!);
      cursor += 1;
    }
  }

  for (let b = 0; b < blockCount; b += 1) {
    const fullBlock = [...dataBlocks[b]!, ...ecBlocks[b]!];
    for (let s = 0; s < spec.ec; s += 1) {
      let acc = 0;
      const root = GF_EXP[s]!;
      for (const cw of fullBlock) {
        acc = gfMul(acc, root) ^ cw;
      }
      expect(acc).toBe(0);
    }
  }

  // Decode Byte mode stream
  const dataBytes = dataBlocks.flat();
  const dataBits: number[] = [];
  for (const byte of dataBytes) {
    for (let i = 7; i >= 0; i -= 1) {
      dataBits.push((byte >>> i) & 1);
    }
  }
  const readBits = (offset: number, width: number): number => {
    let val = 0;
    for (let i = 0; i < width; i += 1) {
      val = (val << 1) | dataBits[offset + i]!;
    }
    return val;
  };

  expect(readBits(0, 4)).toBe(0b0100); // Byte mode
  const countWidth = version <= 9 ? 8 : 16;
  const byteLen = readBits(4, countWidth);
  const payload = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i += 1) {
    payload[i] = readBits(4 + countWidth + i * 8, 8);
  }
  return new TextDecoder().decode(payload);
}

function rasterizeRenderQrToCanvas(
  qr: QrMatrix,
  sizePx: number,
  quietZoneModules?: number,
): Uint8Array {
  const pixels = new Uint8Array(sizePx * sizePx);
  let fillStyle = "#ffffff";
  const mockCtx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(val: string) {
      fillStyle = val;
    },
    save() {},
    restore() {},
    fillRect(rx: number, ry: number, rw: number, rh: number) {
      const bit = fillStyle === "#ffffff" ? 0 : 1;
      for (let py = Math.max(0, ry); py < Math.min(sizePx, ry + rh); py += 1) {
        for (let px = Math.max(0, rx); px < Math.min(sizePx, rx + rw); px += 1) {
          pixels[py * sizePx + px] = bit;
        }
      }
    },
  } as unknown as CanvasRenderingContext2D;

  renderQrToCanvas(
    mockCtx,
    qr,
    0,
    0,
    sizePx,
    quietZoneModules !== undefined ? { quietZoneModules } : undefined,
  );
  return pixels;
}

describe("ISO/IEC 18004 QR Code encoder (qrCode.ts)", () => {
  test("round-trip decodes with valid function patterns and zero RS syndromes across ALL Versions 1..10 and byte boundaries", () => {
    const payloads = [
      { text: "a".repeat(14), expectedVersion: 1 }, // V1 max capacity (14 bytes)
      { text: "a".repeat(15), expectedVersion: 2 }, // V2 min (15 bytes)
      { text: "https://a.example.jp/12", expectedVersion: 2 },
      { text: "https://paper-sumo.kyosuke.dev", expectedVersion: 3 },
      { text: "https://paper-sumo.kyosuke.dev/c/rk_abc1234567890", expectedVersion: 4 },
      { text: "https://dev.paper-sumo.kyosuke.dev/c/rk_0123456789abcdef", expectedVersion: 4 },
      { text: "a".repeat(84), expectedVersion: 5 }, // V5 max (84 bytes)
      { text: "a".repeat(85), expectedVersion: 6 }, // V6 min (85 bytes)
      { text: "a".repeat(122), expectedVersion: 7 }, // V7 max (122 bytes)
      { text: "a".repeat(152), expectedVersion: 8 }, // V8 max (152 bytes)
      { text: "a".repeat(180), expectedVersion: 9 }, // V9 max (180 bytes, 8-bit count)
      { text: "a".repeat(181), expectedVersion: 10 }, // V10 min (181 bytes, 16-bit count)
      { text: "a".repeat(213), expectedVersion: 10 }, // V10 max capacity (213 bytes)
      { text: "イラスト相撲・横綱挑戦状！", expectedVersion: 3 },
    ];

    for (const item of payloads) {
      const qr = encodeQrCode(item.text);
      expect(qr.version).toBe(item.expectedVersion);
      expect(verifyAndDecodeQr(qr)).toBe(item.text);
    }
  });

  test("rejects empty or over-capacity (214+ bytes) payloads cleanly", () => {
    expect(() => encodeQrCode("")).toThrow("must not be empty");
    expect(() => encodeQrCode("x".repeat(214))).toThrow("exceeds Version 10");
  });

  test("renderQrToCanvas preserves exact 1:1 integer module parity and >= 4-module quiet zone across Versions 1..10", () => {
    const versionSamples = [10, 20, 35, 55, 75, 95, 115, 140, 170, 205];
    for (const byteLen of versionSamples) {
      const qr = encodeQrCode("u".repeat(byteLen));
      const sizePx = 124; // Matches 1280x720 result card footer QR size
      const pixels = rasterizeRenderQrToCanvas(qr, sizePx);
      const qz = 4;
      const totalModules = qr.size + qz * 2;
      const modulePx = Math.floor(sizePx / totalModules);
      expect(modulePx).toBeGreaterThanOrEqual(1);

      const drawnSpan = modulePx * totalModules;
      const offset = Math.floor((sizePx - drawnSpan) / 2);

      // Every pixel inside the 4-module outer quiet zone MUST remain light (0)
      for (let py = 0; py < sizePx; py += 1) {
        for (let px = 0; px < sizePx; px += 1) {
          const inQrBox =
            px >= offset + qz * modulePx &&
            px < offset + (qz + qr.size) * modulePx &&
            py >= offset + qz * modulePx &&
            py < offset + (qz + qr.size) * modulePx;
          if (!inQrBox) {
            expect(pixels[py * sizePx + px]).toBe(0);
          }
        }
      }

      // Every module square inside the QR matrix MUST have exact uniform dark/light pixels (zero gap collapse)
      for (let r = 0; r < qr.size; r += 1) {
        for (let c = 0; c < qr.size; c += 1) {
          const expectedBit = qr.modules[r * qr.size + c] ? 1 : 0;
          const baseY = offset + (r + qz) * modulePx;
          const baseX = offset + (c + qz) * modulePx;
          for (let dy = 0; dy < modulePx; dy += 1) {
            for (let dx = 0; dx < modulePx; dx += 1) {
              expect(pixels[(baseY + dy) * sizePx + (baseX + dx)]).toBe(expectedBit);
            }
          }
        }
      }
    }
  });

  test("builds RLE SVG path with quiet zone and exact viewBox", () => {
    const qr = encodeQrCode("https://paper-sumo.kyosuke.dev/c/rk_test");
    const { viewBoxSize, pathData } = buildQrSvgPath(qr, 4);
    expect(viewBoxSize).toBe(qr.size + 8);
    expect(pathData.startsWith("M")).toBe(true);
    expect(pathData).toContain("h");
    expect(pathData).toContain("v1");
  });
});
