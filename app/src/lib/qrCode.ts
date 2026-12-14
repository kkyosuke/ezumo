/**
 * Pure TypeScript ISO/IEC 18004 QR Code Model 2 encoder (Byte mode, ECC Level M, Versions 1..10).
 * Zero external dependencies and zero Node.js builtins so it runs identically in browser and Workers.
 */

export interface QrMatrix {
  readonly version: number;
  readonly size: number;
  readonly modules: readonly boolean[];
}

interface VersionSpecM {
  readonly version: number;
  readonly totalCodewords: number;
  readonly ecCodewordsPerBlock: number;
  readonly group1Blocks: number;
  readonly group1DataCodewords: number;
  readonly group2Blocks: number;
  readonly group2DataCodewords: number;
  readonly alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 9 (Error Correction Level M) + Annex E alignment pattern coordinates
const VERSION_SPECS_M: readonly VersionSpecM[] = [
  {
    version: 1,
    totalCodewords: 26,
    ecCodewordsPerBlock: 10,
    group1Blocks: 1,
    group1DataCodewords: 16,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [],
  },
  {
    version: 2,
    totalCodewords: 44,
    ecCodewordsPerBlock: 16,
    group1Blocks: 1,
    group1DataCodewords: 28,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 18],
  },
  {
    version: 3,
    totalCodewords: 70,
    ecCodewordsPerBlock: 26,
    group1Blocks: 1,
    group1DataCodewords: 44,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22],
  },
  {
    version: 4,
    totalCodewords: 100,
    ecCodewordsPerBlock: 18,
    group1Blocks: 2,
    group1DataCodewords: 32,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 26],
  },
  {
    version: 5,
    totalCodewords: 134,
    ecCodewordsPerBlock: 24,
    group1Blocks: 2,
    group1DataCodewords: 43,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 30],
  },
  {
    version: 6,
    totalCodewords: 172,
    ecCodewordsPerBlock: 16,
    group1Blocks: 4,
    group1DataCodewords: 27,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 34],
  },
  {
    version: 7,
    totalCodewords: 196,
    ecCodewordsPerBlock: 18,
    group1Blocks: 4,
    group1DataCodewords: 31,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22, 38],
  },
  {
    version: 8,
    totalCodewords: 242,
    ecCodewordsPerBlock: 22,
    group1Blocks: 2,
    group1DataCodewords: 38,
    group2Blocks: 2,
    group2DataCodewords: 39,
    alignmentCenters: [6, 24, 42],
  },
  {
    version: 9,
    totalCodewords: 292,
    ecCodewordsPerBlock: 22,
    group1Blocks: 3,
    group1DataCodewords: 36,
    group2Blocks: 2,
    group2DataCodewords: 37,
    alignmentCenters: [6, 26, 46],
  },
  {
    version: 10,
    totalCodewords: 346,
    ecCodewordsPerBlock: 26,
    group1Blocks: 4,
    group1DataCodewords: 43,
    group2Blocks: 1,
    group2DataCodewords: 44,
    alignmentCenters: [6, 28, 50],
  },
];

// ECC Level M indicator is 00 (binary) -> 0
const ECC_M_FORMAT_BITS = 0b00;
const FORMAT_MASK = 0x5412;
const FORMAT_GENERATOR = 0x537;
const VERSION_GENERATOR = 0x1f25;

// GF(256) lookup tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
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
  if (a === 0 || b === 0) {
    return 0;
  }
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = buildRsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) {
        rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function selectVersionM(byteLen: number): VersionSpecM {
  for (const spec of VERSION_SPECS_M) {
    const totalDataBytes =
      spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords;
    // Byte mode header: 4-bit mode (0100) + char count indicator (8 bits for V1-9, 16 bits for V10)
    const countBits = spec.version <= 9 ? 8 : 16;
    const requiredBits = 4 + countBits + byteLen * 8;
    if (requiredBits <= totalDataBytes * 8) {
      return spec;
    }
  }
  throw new Error(`QR payload length (${byteLen} bytes) exceeds Version 10 ECC-M capacity`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpecM): Uint8Array {
  const totalDataBytes =
    spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords;
  const totalDataBits = totalDataBytes * 8;
  const bits: number[] = [];

  const pushBits = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  // Payload bytes
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i]!, 8);
  }
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) {
    bits.push(0);
  }
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  // Pad codewords alternating 0xEC and 0x11
  const out = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | bits[i + b]!;
    }
    out[byteIdx] = val;
    byteIdx += 1;
  }
  let padToggle = 0;
  while (byteIdx < totalDataBytes) {
    out[byteIdx] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
    byteIdx += 1;
  }
  return out;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: VersionSpecM): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.group1Blocks; i += 1) {
    const block = dataCodewords.subarray(offset, offset + spec.group1DataCodewords);
    offset += spec.group1DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock));
  }
  for (let i = 0; i < spec.group2Blocks; i += 1) {
    const block = dataCodewords.subarray(offset, offset + spec.group2DataCodewords);
    offset += spec.group2DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock));
  }

  const out = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords);
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) {
        out[outIdx] = block[col]!;
        outIdx += 1;
      }
    }
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col += 1) {
    for (const block of ecBlocks) {
      out[outIdx] = block[col]!;
      outIdx += 1;
    }
  }
  return out;
}

function computeFormatBits(maskPattern: number): number {
  const data = (ECC_M_FORMAT_BITS << 3) | (maskPattern & 0x7);
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= FORMAT_GENERATOR << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ FORMAT_MASK;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let bit = 17; bit >= 12; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= VERSION_GENERATOR << (bit - 12);
    }
  }
  return (version << 12) | rem;
}

function evaluateMaskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function buildBaseTemplate(spec: VersionSpecM): {
  readonly size: number;
  readonly modules: Uint8Array;
  readonly isFunction: Uint8Array;
} {
  const size = spec.version * 4 + 17;
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const setFunc = (row: number, col: number, dark: boolean) => {
    if (row < 0 || col < 0 || row >= size || col >= size) {
      return;
    }
    const idx = row * size + col;
    modules[idx] = dark ? 1 : 0;
    isFunction[idx] = 1;
  };

  // Finder patterns + 1-module light separator
  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || c < 0 || r >= size || c >= size) {
          continue;
        }
        const dist = Math.max(Math.abs(dy - 3), Math.abs(dx - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // Alignment patterns (skip corners occupied by finder patterns)
  const centers = spec.alignmentCenters;
  for (let iy = 0; iy < centers.length; iy += 1) {
    for (let ix = 0; ix < centers.length; ix += 1) {
      const cy = centers[iy]!;
      const cx = centers[ix]!;
      if (
        (iy === 0 && ix === 0) ||
        (iy === 0 && ix === centers.length - 1) ||
        (iy === centers.length - 1 && ix === 0)
      ) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFunc(cy + dy, cx + dx, dist !== 1);
        }
      }
    }
  }

  // Reserve format info modules (populated per mask later)
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(size - 1 - i, 8, false);
  }
  // Always-dark module at (4*version + 9, 8)
  setFunc(size - 8, 8, true);

  // Version information (Versions 7+)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunction };
}

function writeFormatBits(modules: Uint8Array, size: number, maskPattern: number): void {
  const bits = computeFormatBits(maskPattern);
  const set = (row: number, col: number, bitIndex: number) => {
    modules[row * size + col] = (bits >>> bitIndex) & 1;
  };

  // Top-left copy (MSB = bit 14 -> LSB = bit 0)
  for (let i = 0; i <= 5; i += 1) {
    set(8, i, 14 - i);
  }
  set(8, 7, 8);
  set(8, 8, 7);
  set(7, 8, 6);
  for (let i = 0; i <= 5; i += 1) {
    set(5 - i, 8, 5 - i);
  }

  // Bottom-left (bits 14..8) and top-right (bits 7..0) copies
  for (let i = 0; i < 7; i += 1) {
    set(size - 1 - i, 8, 14 - i);
  }
  for (let i = 0; i < 8; i += 1) {
    set(8, size - 8 + i, 7 - i);
  }
}

function placeCodewords(
  modules: Uint8Array,
  isFunction: Uint8Array,
  size: number,
  codewords: Uint8Array,
): void {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const col = rightCol - dx;
        const idx = row * size + col;
        if (isFunction[idx]) {
          continue;
        }
        let bit = 0;
        if (bitIndex < totalBits) {
          bit = (codewords[bitIndex >>> 3]! >>> (7 - (bitIndex & 7))) & 1;
          bitIndex += 1;
        }
        modules[idx] = bit;
      }
    }
    upward = !upward;
  }
}

function scoreLineFinderPattern(line: Uint8Array): number {
  let score = 0;
  const len = line.length;
  for (let i = 0; i <= len - 11; i += 1) {
    // 10111010000 or 00001011101
    const a =
      line[i] === 1 &&
      line[i + 1] === 0 &&
      line[i + 2] === 1 &&
      line[i + 3] === 1 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 0 &&
      line[i + 8] === 0 &&
      line[i + 9] === 0 &&
      line[i + 10] === 0;
    const b =
      line[i] === 0 &&
      line[i + 1] === 0 &&
      line[i + 2] === 0 &&
      line[i + 3] === 0 &&
      line[i + 4] === 1 &&
      line[i + 5] === 0 &&
      line[i + 6] === 1 &&
      line[i + 7] === 1 &&
      line[i + 8] === 1 &&
      line[i + 9] === 0 &&
      line[i + 10] === 1;
    if (a || b) {
      score += 40;
    }
  }
  return score;
}

function evaluatePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0;
  const line = new Uint8Array(size);

  // N1 (horizontal runs) + N3 (horizontal finder-like pattern)
  for (let r = 0; r < size; r += 1) {
    let runVal = modules[r * size]!;
    let runLen = 1;
    line[0] = runVal;
    for (let c = 1; c < size; c += 1) {
      const val = modules[r * size + c]!;
      line[c] = val;
      if (val === runVal) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runVal = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
    penalty += scoreLineFinderPattern(line);
  }

  // N1 (vertical runs) + N3 (vertical finder-like pattern)
  for (let c = 0; c < size; c += 1) {
    let runVal = modules[c]!;
    let runLen = 1;
    line[0] = runVal;
    for (let r = 1; r < size; r += 1) {
      const val = modules[r * size + c]!;
      line[r] = val;
      if (val === runVal) {
        runLen += 1;
      } else {
        if (runLen >= 5) {
          penalty += 3 + (runLen - 5);
        }
        runVal = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) {
      penalty += 3 + (runLen - 5);
    }
    penalty += scoreLineFinderPattern(line);
  }

  // N2 (2x2 homogeneous blocks)
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r * size + c]!;
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // N4 (dark/light ratio deviation from 50%)
  let darkCount = 0;
  for (let i = 0; i < modules.length; i += 1) {
    darkCount += modules[i]!;
  }
  const percent = (darkCount * 100) / modules.length;
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Encodes a UTF-8 string into an ISO/IEC 18004 QR Code Model 2 boolean matrix (ECC Level M).
 */
export function encodeQrCode(text: string): QrMatrix {
  if (text.length === 0) {
    throw new Error("QR payload must not be empty");
  }
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersionM(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const allCodewords = interleaveBlocks(dataCodewords, spec);
  const { size, modules: baseModules, isFunction } = buildBaseTemplate(spec);

  placeCodewords(baseModules, isFunction, size, allCodewords);

  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules: Uint8Array | null = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new Uint8Array(baseModules);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const idx = r * size + c;
        if (!isFunction[idx] && evaluateMaskCondition(mask, r, c)) {
          candidate[idx] = candidate[idx]! ^ 1;
        }
      }
    }
    writeFormatBits(candidate, size, mask);
    const penalty = evaluatePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  const finalModules = Array.from(bestModules!, (v) => v === 1);
  return {
    version: spec.version,
    size,
    modules: finalModules,
  };
}

/**
 * Builds a single horizontal run-length encoded SVG `<path>` for crisp, lightweight QR rendering.
 */
export function buildQrSvgPath(
  matrix: QrMatrix,
  quietZoneModules: number = 4,
): { readonly viewBoxSize: number; readonly pathData: string } {
  const qz = Math.max(0, Math.floor(quietZoneModules));
  const viewBoxSize = matrix.size + qz * 2;
  const parts: string[] = [];

  for (let r = 0; r < matrix.size; r += 1) {
    let c = 0;
    while (c < matrix.size) {
      if (!matrix.modules[r * matrix.size + c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < matrix.size && matrix.modules[r * matrix.size + c]) {
        c += 1;
      }
      const runLen = c - start;
      parts.push(`M${start + qz} ${r + qz}h${runLen}v1h-${runLen}z`);
    }
  }

  return { viewBoxSize, pathData: parts.join("") };
}

/**
 * Renders a QR matrix onto a Canvas 2D context using uniform integer module pixel widths
 * (centered inside the light quiet zone) so dark/light modules stay strictly 1:1 with zero gap collapse.
 * Defaults to an ISO/IEC 18004 Section 6.3.3 compliant 4-module quiet zone.
 */
export function renderQrToCanvas(
  ctx: CanvasRenderingContext2D,
  matrix: QrMatrix,
  x: number,
  y: number,
  sizePx: number,
  options?: {
    readonly darkColor?: string;
    readonly lightColor?: string;
    readonly quietZoneModules?: number;
  },
): void {
  const qz = Math.max(0, Math.floor(options?.quietZoneModules ?? 4));
  const totalModules = matrix.size + qz * 2;
  const darkColor = options?.darkColor ?? "#1f1916";
  const lightColor = options?.lightColor ?? "#ffffff";

  ctx.save();
  ctx.fillStyle = lightColor;
  ctx.fillRect(x, y, sizePx, sizePx);
  ctx.fillStyle = darkColor;

  if (sizePx >= totalModules) {
    const modulePx = Math.floor(sizePx / totalModules);
    const drawnSpan = modulePx * totalModules;
    const offsetX = x + Math.floor((sizePx - drawnSpan) / 2);
    const offsetY = y + Math.floor((sizePx - drawnSpan) / 2);
    for (let r = 0; r < matrix.size; r += 1) {
      let c = 0;
      while (c < matrix.size) {
        if (!matrix.modules[r * matrix.size + c]) {
          c += 1;
          continue;
        }
        const start = c;
        while (c < matrix.size && matrix.modules[r * matrix.size + c]) {
          c += 1;
        }
        ctx.fillRect(
          offsetX + (start + qz) * modulePx,
          offsetY + (r + qz) * modulePx,
          (c - start) * modulePx,
          modulePx,
        );
      }
    }
  } else {
    // Sub-pixel fallback only when target box is smaller than total module count
    const cell = sizePx / totalModules;
    for (let r = 0; r < matrix.size; r += 1) {
      let c = 0;
      while (c < matrix.size) {
        if (!matrix.modules[r * matrix.size + c]) {
          c += 1;
          continue;
        }
        const start = c;
        while (c < matrix.size && matrix.modules[r * matrix.size + c]) {
          c += 1;
        }
        const rx = Math.round(x + (start + qz) * cell);
        const ry = Math.round(y + (r + qz) * cell);
        const rx2 = Math.round(x + (c + qz) * cell);
        const ry2 = Math.round(y + (r + 1 + qz) * cell);
        if (rx2 > rx && ry2 > ry) {
          ctx.fillRect(rx, ry, rx2 - rx, ry2 - ry);
        }
      }
    }
  }
  ctx.restore();
}
