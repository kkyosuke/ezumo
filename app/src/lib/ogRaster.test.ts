import { describe, expect, test } from "bun:test";
import { analyzeStrokes } from "./inkPhysics";
import {
  OG_HEIGHT,
  OG_WIDTH,
  renderHomeOgRgb,
  renderMatchOgRgb,
  renderRikishiOgRgb,
} from "./ogRaster";
import { SEED_RIKISHI_DEFINITIONS } from "./seedRikishi";
import type { InkStroke, MatchDetailDto, RikishiPublicDto, WeightClass } from "./types";

function hasPixelColor(
  rgb: Uint8Array,
  target: readonly [number, number, number],
  tolerance = 0,
): boolean {
  for (let i = 0; i < rgb.length; i += 3) {
    if (
      Math.abs(rgb[i]! - target[0]) <= tolerance &&
      Math.abs(rgb[i + 1]! - target[1]) <= tolerance &&
      Math.abs(rgb[i + 2]! - target[2]) <= tolerance
    ) {
      return true;
    }
  }
  return false;
}

function makeSampleRikishi(options: {
  readonly weightClass: WeightClass;
  readonly strokes: readonly InkStroke[];
  readonly isYokozuna?: boolean;
  readonly kinboshiCount?: number;
}): RikishiPublicDto {
  const analysis = analyzeStrokes(options.strokes);
  return {
    id: `rk_test_${options.weightClass}`,
    name: "テスト丸",
    authorName: "親方テスト",
    weightClass: options.weightClass,
    inkPercent: analysis.inkPercent,
    strokes: options.strokes,
    massScore: analysis.massScore || 42,
    stabilityScore: analysis.stabilityScore || 68,
    agilityScore: analysis.agilityScore || 75,
    isNpc: false,
    wins: 12,
    losses: 3,
    winRate: 80,
    currentStreak: 4,
    bestStreak: 9,
    defenseWins: 6,
    defenseLosses: 1,
    isYokozuna: options.isYokozuna ?? false,
    kinboshiCount: options.kinboshiCount ?? 0,
    firstDefeat: null,
  };
}

describe("ogRaster (zero-dep 1200x630 OGP RGB rasterizer)", () => {
  test("renderHomeOgRgb renders exact 1200x630 RGB buffer with Washi, Sumi, Vermilion, and Indigo ink pixels", () => {
    const img = renderHomeOgRgb();
    expect(img.width).toBe(OG_WIDTH);
    expect(img.height).toBe(OG_HEIGHT);
    expect(img.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);

    // Outer top-left corner is Washi paper (#f7f1e3)
    expect([img.rgb[0], img.rgb[1], img.rgb[2]]).toEqual([247, 241, 227]);
    // Sumi ink (#1f1916), Vermilion (#c62828), Indigo (#1565c0) all present on stage & legend
    expect(hasPixelColor(img.rgb, [31, 25, 22])).toBe(true);
    expect(hasPixelColor(img.rgb, [198, 40, 40])).toBe(true);
    expect(hasPixelColor(img.rgb, [21, 101, 192])).toBe(true);
  });

  test("renderRikishiOgRgb renders distinct weight classes, Yokozuna/Kinboshi badges, actual stroke colors, and handles empty strokes safely", () => {
    const seed = SEED_RIKISHI_DEFINITIONS[3]!;
    const yokozuna = makeSampleRikishi({
      weightClass: "mid",
      strokes: seed.strokes,
      isYokozuna: true,
      kinboshiCount: 3,
    });
    const yokoImg = renderRikishiOgRgb(yokozuna);
    expect(yokoImg.width).toBe(OG_WIDTH);
    expect(yokoImg.height).toBe(OG_HEIGHT);
    expect(yokoImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);
    // Gold Yokozuna (#9e6608) & bright star pixels must appear
    expect(hasPixelColor(yokoImg.rgb, [158, 102, 8])).toBe(true);
    expect(hasPixelColor(yokoImg.rgb, [247, 208, 96])).toBe(true);

    const blueLight = makeSampleRikishi({
      weightClass: "light",
      strokes: [
        {
          mat: "blue",
          pts: [
            [40, 120],
            [200, 120],
          ],
        },
      ],
    });
    const blueImg = renderRikishiOgRgb(blueLight);
    expect(hasPixelColor(blueImg.rgb, [21, 101, 192])).toBe(true);
    expect(hasPixelColor(blueImg.rgb, [46, 125, 50])).toBe(true); // Light class emerald badge
    expect(Buffer.compare(yokoImg.rgb, blueImg.rgb)).not.toBe(0);

    // Horizontal single-line rikishi must ground directly above the dohyo floor (y = 474, stroke center ~461)
    let blueMinY = OG_HEIGHT;
    let blueMaxY = 0;
    for (let y = 136; y < 474; y += 1) {
      for (let x = 46; x < 656; x += 1) {
        const idx = (y * OG_WIDTH + x) * 3;
        if (
          blueImg.rgb[idx] === 21 &&
          blueImg.rgb[idx + 1] === 101 &&
          blueImg.rgb[idx + 2] === 192
        ) {
          if (y < blueMinY) blueMinY = y;
          if (y > blueMaxY) blueMaxY = y;
        }
      }
    }
    expect(blueMaxY).toBeGreaterThanOrEqual(462);
    expect(blueMaxY).toBeLessThanOrEqual(474);
    expect(blueMinY).toBeGreaterThanOrEqual(448);

    // Vertical thin stick rikishi must be centered horizontally in the stage (stage center x = 351)
    const verticalRed = makeSampleRikishi({
      weightClass: "light",
      strokes: [
        {
          mat: "red",
          pts: [
            [40, 60],
            [40, 200],
          ],
        },
      ],
    });
    const vertImg = renderRikishiOgRgb(verticalRed);
    let redMinX = OG_WIDTH;
    let redMaxX = 0;
    for (let y = 198; y < 474; y += 1) {
      for (let x = 46; x < 656; x += 1) {
        const idx = (y * OG_WIDTH + x) * 3;
        if (
          vertImg.rgb[idx] === 198 &&
          vertImg.rgb[idx + 1] === 40 &&
          vertImg.rgb[idx + 2] === 40
        ) {
          if (x < redMinX) redMinX = x;
          if (x > redMaxX) redMaxX = x;
        }
      }
    }
    const redCenterX = (redMinX + redMaxX) / 2;
    expect(Math.abs(redCenterX - 351)).toBeLessThanOrEqual(2);

    // Defensive cap: oversized legacy stroke payload (40 strokes x 120 pts) must complete swiftly
    const oversized = makeSampleRikishi({
      weightClass: "heavy",
      strokes: Array.from({ length: 40 }, () => ({
        mat: "black" as const,
        pts: Array.from(
          { length: 120 },
          (_, i) => [20 + (i * 200) / 119, 20 + (i % 2) * 200] as const,
        ),
      })),
    });
    const startMs = performance.now();
    const oversizedImg = renderRikishiOgRgb(oversized);
    expect(performance.now() - startMs).toBeLessThan(250);
    expect(oversizedImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);

    const heavyEmpty = makeSampleRikishi({
      weightClass: "heavy",
      strokes: [],
    });
    const emptyImg = renderRikishiOgRgb(heavyEmpty);
    expect(emptyImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);
  });

  test("renderMatchOgRgb renders 1200x630 match replay cards with Kinboshi gold medallion, sparring badge, and empty strokes safety", () => {
    const eastSeed = SEED_RIKISHI_DEFINITIONS[0]!;
    const westSeed = SEED_RIKISHI_DEFINITIONS[3]!;
    const east = makeSampleRikishi({
      weightClass: "mid",
      strokes: eastSeed.strokes,
      isYokozuna: false,
    });
    const west = makeSampleRikishi({
      weightClass: "mid",
      strokes: westSeed.strokes,
      isYokozuna: true,
    });

    const baseMatch: MatchDetailDto = {
      id: "mt_test_match",
      mode: "yokozuna",
      weightClass: "mid",
      east,
      west,
      winnerSide: "east",
      kimarite: "押し出し",
      isKinboshi: true,
      durationMs: 3420,
      seed: 1234,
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

    const kinboshiImg = renderMatchOgRgb(baseMatch);
    expect(kinboshiImg.width).toBe(OG_WIDTH);
    expect(kinboshiImg.height).toBe(OG_HEIGHT);
    expect(kinboshiImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);
    // Gold Kinboshi medallion + star must appear
    expect(hasPixelColor(kinboshiImg.rgb, [158, 102, 8])).toBe(true);
    expect(hasPixelColor(kinboshiImg.rgb, [247, 208, 96])).toBe(true);

    const sparringWestWinImg = renderMatchOgRgb({
      ...baseMatch,
      mode: "sparring",
      winnerSide: "west",
      isKinboshi: false,
      east: makeSampleRikishi({ weightClass: "light", strokes: [] }),
      west: makeSampleRikishi({ weightClass: "light", strokes: [] }),
      weightClass: "light",
    });
    expect(sparringWestWinImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);
    expect(hasPixelColor(sparringWestWinImg.rgb, [46, 125, 50])).toBe(true); // Light class badge
    expect(Buffer.compare(kinboshiImg.rgb, sparringWestWinImg.rgb)).not.toBe(0);
  });
});
