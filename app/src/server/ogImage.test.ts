import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import { analyzeStrokes } from "@/lib/inkPhysics";
import {
  OG_HEIGHT,
  OG_WIDTH,
  renderHomeOgRgb,
  renderMatchOgRgb,
  renderRikishiOgRgb,
} from "@/lib/ogRaster";
import { SEED_RIKISHI_DEFINITIONS } from "@/lib/seedRikishi";
import type { MatchDetailDto, RikishiPublicDto } from "@/lib/types";
import { encodeRgbToPng, renderHomeOgPng, renderMatchOgPng, renderRikishiOgPng } from "./ogImage";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function computeIndependentCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUint32Be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function parseAndVerifyPng(png: Uint8Array): {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly rgb: Uint8Array;
} {
  expect(Array.from(png.subarray(0, 8))).toEqual(PNG_MAGIC);

  let cursor = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Uint8Array[] = [];
  const chunkTypes: string[] = [];

  while (cursor < png.length) {
    const length = readUint32Be(png, cursor);
    const typeBytes = png.subarray(cursor + 4, cursor + 8);
    const type = String.fromCharCode(...typeBytes);
    const data = png.subarray(cursor + 8, cursor + 8 + length);
    const expectedCrc = readUint32Be(png, cursor + 8 + length);
    const actualCrc = computeIndependentCrc32(png.subarray(cursor + 4, cursor + 8 + length));
    expect(actualCrc).toBe(expectedCrc);

    chunkTypes.push(type);
    if (type === "IHDR") {
      expect(length).toBe(13);
      width = readUint32Be(data, 0);
      height = readUint32Be(data, 4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      expect(data[10]).toBe(0);
      expect(data[11]).toBe(0);
      expect(data[12]).toBe(0);
    } else if (type === "IDAT") {
      idatParts.push(data);
    }
    cursor += 12 + length;
  }

  expect(cursor).toBe(png.length);
  expect(chunkTypes[0]).toBe("IHDR");
  expect(chunkTypes[chunkTypes.length - 1]).toBe("IEND");
  expect(idatParts.length).toBeGreaterThanOrEqual(1);

  const compressed = Buffer.concat(idatParts);
  const inflated = new Uint8Array(inflateSync(compressed));
  const rowStride = width * 3;
  expect(inflated.length).toBe((rowStride + 1) * height);

  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (rowStride + 1);
    expect(inflated[rowStart]).toBe(0); // Filter None
    rgb.set(inflated.subarray(rowStart + 1, rowStart + 1 + rowStride), y * rowStride);
  }

  return { width, height, bitDepth, colorType, rgb };
}

function makeSeedRikishiDto(
  seed: (typeof SEED_RIKISHI_DEFINITIONS)[number],
  analysis: ReturnType<typeof analyzeStrokes>,
): RikishiPublicDto {
  return {
    id: seed.id,
    name: seed.name,
    authorName: seed.authorName,
    weightClass: seed.expectedClass,
    inkPercent: analysis.inkPercent,
    strokes: seed.strokes,
    massScore: analysis.massScore,
    stabilityScore: analysis.stabilityScore,
    agilityScore: analysis.agilityScore,
    isNpc: true,
    wins: 5,
    losses: 2,
    winRate: 71,
    currentStreak: 2,
    bestStreak: 4,
    defenseWins: 3,
    defenseLosses: 1,
    isYokozuna: false,
    kinboshiCount: 0,
    firstDefeat: null,
  };
}

describe("server/ogImage PNG encoder", () => {
  test("round-trips renderHomeOgPng with valid RFC 2083 chunks, CRCs, and exact pixel parity", () => {
    const expectedRgb = renderHomeOgRgb().rgb;
    const png = renderHomeOgPng();
    const decoded = parseAndVerifyPng(png);

    expect(decoded.width).toBe(OG_WIDTH);
    expect(decoded.height).toBe(OG_HEIGHT);
    expect(decoded.bitDepth).toBe(8);
    expect(decoded.colorType).toBe(2);
    expect(Buffer.compare(decoded.rgb, expectedRgb)).toBe(0);

    // Verify committed static public/og-home.png via decoded RGB pixel parity (independent of zlib implementation differences)
    const staticAssetPath = resolve(import.meta.dir, "../../public/og-home.png");
    const committedBytes = new Uint8Array(readFileSync(staticAssetPath));
    const committedDecoded = parseAndVerifyPng(committedBytes);
    expect(committedDecoded.width).toBe(OG_WIDTH);
    expect(committedDecoded.height).toBe(OG_HEIGHT);
    expect(committedDecoded.bitDepth).toBe(8);
    expect(committedDecoded.colorType).toBe(2);
    expect(Buffer.compare(committedDecoded.rgb, expectedRgb)).toBe(0);
  });

  test("encodes dynamic rikishi OGP PNG accurately and rejects malformed RGB buffers", () => {
    const seed = SEED_RIKISHI_DEFINITIONS[0]!;
    const analysis = analyzeStrokes(seed.strokes);
    const dto: RikishiPublicDto = {
      id: seed.id,
      name: seed.name,
      authorName: seed.authorName,
      weightClass: seed.expectedClass,
      inkPercent: analysis.inkPercent,
      strokes: seed.strokes,
      massScore: analysis.massScore,
      stabilityScore: analysis.stabilityScore,
      agilityScore: analysis.agilityScore,
      isNpc: true,
      wins: 18,
      losses: 0,
      winRate: 100,
      currentStreak: 18,
      bestStreak: 18,
      defenseWins: 18,
      defenseLosses: 0,
      isYokozuna: true,
      kinboshiCount: 1,
      firstDefeat: null,
    };

    const expectedRgb = renderRikishiOgRgb(dto).rgb;
    const png = renderRikishiOgPng(dto);
    const decoded = parseAndVerifyPng(png);
    expect(decoded.width).toBe(OG_WIDTH);
    expect(decoded.height).toBe(OG_HEIGHT);
    expect(Buffer.compare(decoded.rgb, expectedRgb)).toBe(0);

    expect(() => encodeRgbToPng({ width: 0, height: 10, rgb: new Uint8Array(0) })).toThrow(
      "Invalid PNG dimensions",
    );
    expect(() => encodeRgbToPng({ width: 4, height: 4, rgb: new Uint8Array(10) })).toThrow(
      "RGB buffer size mismatch",
    );
  });

  test("encodes dynamic match OGP PNG with exact pixel parity", () => {
    const eastSeed = SEED_RIKISHI_DEFINITIONS[1]!;
    const westSeed = SEED_RIKISHI_DEFINITIONS[4]!;
    const eastAnalysis = analyzeStrokes(eastSeed.strokes);
    const westAnalysis = analyzeStrokes(westSeed.strokes);

    const matchDto: MatchDetailDto = {
      id: "mt_og_roundtrip",
      mode: "streak",
      weightClass: "mid",
      east: makeSeedRikishiDto(eastSeed, eastAnalysis),
      west: makeSeedRikishiDto(westSeed, westAnalysis),
      winnerSide: "east",
      kimarite: "すくい投げ",
      isKinboshi: false,
      durationMs: 4120,
      seed: 5678,
      createdAtMs: Date.UTC(2026, 11, 24, 12, 0, 0),
      replay: {
        stageWidth: 480,
        stageHeight: 360,
        dohyoY: 276,
        dohyoHalfWidth: 160,
        eastOffset: [0, 0],
        westOffset: [0, 0],
        frames: [[0, 176, 220, 0, 304, 220, 0, 0, 1, 0]],
      },
    };

    const expectedRgb = renderMatchOgRgb(matchDto).rgb;
    const png = renderMatchOgPng(matchDto);
    const decoded = parseAndVerifyPng(png);
    expect(decoded.width).toBe(OG_WIDTH);
    expect(decoded.height).toBe(OG_HEIGHT);
    expect(decoded.bitDepth).toBe(8);
    expect(decoded.colorType).toBe(2);
    expect(Buffer.compare(decoded.rgb, expectedRgb)).toBe(0);
  });
});
