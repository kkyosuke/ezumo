import { describe, expect, test } from "bun:test";
import { ALL_KIMARITE, analyzeBattleOutcome, isKimarite } from "./battleAnalysis";
import { analyzeStrokes } from "./inkPhysics";
import type { InkStroke, Kimarite, MatchDetailDto, RikishiPublicDto } from "./types";

function makeFighter(id: string, name: string, strokes: readonly InkStroke[]): RikishiPublicDto {
  const analysis = analyzeStrokes(strokes);
  return {
    id,
    name,
    authorName: "親方テスト",
    weightClass: analysis.weightClass ?? "mid",
    inkPercent: analysis.inkPercent,
    strokes,
    massScore: analysis.massScore,
    stabilityScore: analysis.stabilityScore,
    agilityScore: analysis.agilityScore,
    isNpc: false,
    wins: 5,
    losses: 1,
    winRate: 83,
    currentStreak: 3,
    bestStreak: 4,
    defenseWins: 2,
    defenseLosses: 0,
    isYokozuna: false,
    kinboshiCount: 0,
    firstDefeat: null,
  };
}

function makeMatch(options: {
  readonly eastStrokes: readonly InkStroke[];
  readonly westStrokes: readonly InkStroke[];
  readonly winnerSide?: "east" | "west";
  readonly kimarite?: Kimarite;
  readonly durationMs?: number;
  readonly isKinboshi?: boolean;
  readonly peakImpact?: number;
  readonly phase?: 1 | 2 | 3;
}): MatchDetailDto {
  const east = makeFighter("rk_e", "東山", options.eastStrokes);
  const west = makeFighter("rk_w", "西海", options.westStrokes);
  return {
    id: "mt_test_1",
    mode: "streak",
    weightClass: east.weightClass,
    east,
    west,
    winnerSide: options.winnerSide ?? "east",
    kimarite: options.kimarite ?? "押し出し",
    durationMs: options.durationMs ?? 4800,
    seed: 123,
    isKinboshi: options.isKinboshi ?? false,
    createdAtMs: 1_700_000_000_000,
    replay: {
      stageWidth: 480,
      stageHeight: 360,
      dohyoY: 276,
      dohyoHalfWidth: 160,
      eastOffset: [0, 0],
      westOffset: [0, 0],
      frames: [[0, 160, 220, 0, 320, 220, 0, 0, options.phase ?? 1, options.peakImpact ?? 0.3]],
    },
  };
}

const WIDE_BLACK: readonly InkStroke[] = [
  {
    mat: "black",
    pts: [
      [50, 220],
      [190, 220],
      [170, 160],
      [70, 160],
      [50, 220],
    ],
  },
];
const RED_BOUNCE: readonly InkStroke[] = [
  {
    mat: "red",
    pts: [
      [60, 220],
      [180, 220],
      [180, 150],
      [60, 150],
    ],
  },
];
const BLUE_WEDGE: readonly InkStroke[] = [
  {
    mat: "blue",
    pts: [
      [60, 220],
      [190, 220],
      [110, 165],
    ],
  },
];

describe("battleAnalysis", () => {
  test("exports all 12 official kimarite and validates via isKimarite", () => {
    expect(ALL_KIMARITE).toHaveLength(12);
    for (const k of ALL_KIMARITE) {
      expect(isKimarite(k)).toBe(true);
    }
    expect(isKimarite("存在しない技")).toBe(false);
    expect(isKimarite(null)).toBe(false);
  });

  test("generates tailored Japanese battle commentary for rubber rebound, ice scoop, sudden death, self-fall, fast win, and kinboshi", () => {
    const rubberInsight = analyzeBattleOutcome(
      makeMatch({
        eastStrokes: RED_BOUNCE,
        westStrokes: WIDE_BLACK,
        peakImpact: 0.78,
        kimarite: "突き出し",
      }),
    );
    expect(rubberInsight.headline).toContain("赤ゴム");
    expect(rubberInsight.peakImpact).toBe(0.78);

    const iceScoop = analyzeBattleOutcome(
      makeMatch({
        eastStrokes: BLUE_WEDGE,
        westStrokes: WIDE_BLACK,
        kimarite: "すくい投げ",
      }),
    );
    expect(iceScoop.headline).toContain("青氷");

    const suddenDeath = analyzeBattleOutcome(
      makeMatch({
        eastStrokes: WIDE_BLACK,
        westStrokes: WIDE_BLACK,
        kimarite: "うっちゃり",
        phase: 3,
      }),
    );
    expect(suddenDeath.headline).toContain("サドンデス");

    const selfFall = analyzeBattleOutcome(
      makeMatch({
        eastStrokes: WIDE_BLACK,
        westStrokes: WIDE_BLACK,
        kimarite: "勇み足",
      }),
    );
    expect(selfFall.headline).toContain("自滅");

    const kinboshiFast = analyzeBattleOutcome(
      makeMatch({
        eastStrokes: WIDE_BLACK,
        westStrokes: WIDE_BLACK,
        durationMs: 2400,
        isKinboshi: true,
      }),
    );
    expect(kinboshiFast.headline).toContain("歴史的初撃破");
    expect(kinboshiFast.headline).toContain("2.4秒");
    expect(kinboshiFast.nextTip.length).toBeGreaterThan(5);
  });
});
