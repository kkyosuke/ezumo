import { describe, expect, test } from "bun:test";
import { analyzeStrokes } from "./inkPhysics";
import { OG_HEIGHT, OG_WIDTH, renderHomeOgRgb, renderRikishiOgRgb } from "./ogRaster";
import { SEED_RIKISHI_DEFINITIONS } from "./seedRikishi";
import type { InkStroke, RikishiPublicDto, WeightClass } from "./types";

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
    // Gold Yokozuna & bright star pixels must appear
    expect(hasPixelColor(yokoImg.rgb, [201, 138, 28])).toBe(true);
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

    const heavyEmpty = makeSampleRikishi({
      weightClass: "heavy",
      strokes: [],
    });
    const emptyImg = renderRikishiOgRgb(heavyEmpty);
    expect(emptyImg.rgb.length).toBe(OG_WIDTH * OG_HEIGHT * 3);
  });
});
