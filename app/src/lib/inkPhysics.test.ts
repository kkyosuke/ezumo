import { describe, expect, test } from "bun:test";
import {
  analyzeStrokes,
  classifyInkPercent,
  getInkMaterialSpec,
  getWeightClassMaxInkPercent,
  normalizeAndValidateStrokes,
  parseStoredStrokes,
  simplifyPolylineRdp,
} from "./inkPhysics";
import { SEED_RIKISHI_DEFINITIONS } from "./seedRikishi";
import type { InkStroke } from "./types";

describe("inkPhysics", () => {
  test("classifies ink percentage boundaries cleanly across 3 weight classes", () => {
    expect(classifyInkPercent(0)).toBeNull();
    expect(classifyInkPercent(4.9)).toBeNull();
    expect(classifyInkPercent(5)).toBe("light");
    expect(classifyInkPercent(30)).toBe("light");
    expect(classifyInkPercent(30.1)).toBe("mid");
    expect(classifyInkPercent(65)).toBe("mid");
    expect(classifyInkPercent(65.1)).toBe("heavy");
    expect(classifyInkPercent(100)).toBe("heavy");
    expect(getWeightClassMaxInkPercent("light")).toBe(30);
    expect(getWeightClassMaxInkPercent("mid")).toBe(65);
    expect(getWeightClassMaxInkPercent("heavy")).toBe(100);
  });

  test("differentiates rubber (high restitution) and ice (low friction) ink materials", () => {
    const black = getInkMaterialSpec("black");
    const red = getInkMaterialSpec("red");
    const blue = getInkMaterialSpec("blue");
    expect(red.restitution).toBeGreaterThan(black.restitution);
    expect(blue.friction).toBeLessThan(black.friction);
  });

  test("simplifies collinear points with RDP while preserving corners", () => {
    const line: readonly (readonly [number, number])[] = [
      [10, 10],
      [50, 10],
      [90, 10],
      [90, 90],
    ];
    const simplified = simplifyPolylineRdp(line, 2);
    expect(simplified).toEqual([
      [10, 10],
      [90, 10],
      [90, 90],
    ]);
  });

  test("computes lower stability for tall narrow shape than wide low base", () => {
    const wideBase: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [40, 220],
          [200, 220],
          [160, 170],
          [80, 170],
          [40, 220],
        ],
      },
    ];
    const tallStick: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [120, 40],
          [120, 220],
          [128, 40],
        ],
      },
    ];
    const aWide = analyzeStrokes(wideBase);
    const aTall = analyzeStrokes(tallStick);
    expect(aWide.stabilityScore).toBeGreaterThan(aTall.stabilityScore);
    expect(aWide.footSpan).toBeGreaterThan(aTall.footSpan);
    expect(aWide.footMinX).toBeLessThan(aWide.cogX);
    expect(aWide.footMaxX).toBeGreaterThan(aWide.cogX);
    expect(aWide.cogBalanced).toBe(true);
    expect(aWide.materialRatios).toEqual({ black: 100, red: 0, blue: 0 });

    // Overhanging shape has CoG outside its narrow foot base -> cogBalanced = false
    const overhang: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [40, 220],
          [55, 220],
        ],
      },
      {
        mat: "red",
        pts: [
          [50, 200],
          [200, 80],
          [220, 80],
        ],
      },
      {
        mat: "blue",
        pts: [
          [140, 120],
          [210, 120],
        ],
      },
    ];
    const aOverhang = analyzeStrokes(overhang);
    expect(aOverhang.cogBalanced).toBe(false);
    expect(
      aOverhang.materialRatios.black + aOverhang.materialRatios.red + aOverhang.materialRatios.blue,
    ).toBe(100);
    expect(aOverhang.materialRatios.red).toBeGreaterThan(0);
    expect(aOverhang.materialRatios.blue).toBeGreaterThan(0);
  });

  test("rejects malformed, under-min, and over-cap strokes", () => {
    expect(normalizeAndValidateStrokes([]).ok).toBe(false);
    expect(
      normalizeAndValidateStrokes([
        {
          mat: "gold",
          pts: [
            [0, 0],
            [100, 100],
          ],
        },
      ]).ok,
    ).toBe(false);
    expect(
      normalizeAndValidateStrokes([
        {
          mat: "black",
          pts: [
            [10, 10],
            [20, 10],
          ],
        },
      ]).ok,
    ).toBe(false);

    const heavyStrokes: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [20, 200],
          [220, 200],
          [220, 40],
          [20, 40],
          [20, 200],
        ],
      },
    ];
    expect(normalizeAndValidateStrokes(heavyStrokes, { maxInkPercent: 30 }).ok).toBe(false);
    const okHeavy = normalizeAndValidateStrokes(heavyStrokes);
    expect(okHeavy.ok).toBe(true);
    if (okHeavy.ok) {
      expect(okHeavy.analysis.weightClass).toBe("heavy");
      expect(parseStoredStrokes(JSON.stringify(okHeavy.strokes)).length).toBe(1);
    }

    // Over-100% raw ink length (~150% = 1350px) must be rejected instead of silently clamped
    const overMaxStrokes: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [10, 20],
          [230, 20],
          [230, 60],
          [10, 60],
          [10, 100],
          [230, 100],
          [230, 140],
          [10, 140],
          [10, 180],
          [230, 180],
        ],
      },
    ];
    expect(normalizeAndValidateStrokes(overMaxStrokes).ok).toBe(false);

    // 31.4% stroke must be rejected for lightweight cap (30%)
    const slightlyOverLight: InkStroke[] = [
      {
        mat: "black",
        pts: [
          [20, 200],
          [220, 200],
          [220, 117],
        ],
      },
    ];
    expect(normalizeAndValidateStrokes(slightlyOverLight, { maxInkPercent: 30 }).ok).toBe(false);
  });

  test("all built-in NPC seed rikishi match their declared weightClass", () => {
    for (const def of SEED_RIKISHI_DEFINITIONS) {
      const analysis = analyzeStrokes(def.strokes);
      expect(analysis.weightClass).toBe(def.expectedClass);
    }
  });
});
