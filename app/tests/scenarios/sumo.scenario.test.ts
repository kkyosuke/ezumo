import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { SEED_RIKISHI_DEFINITIONS } from "@/lib/seedRikishi";
import type { InkStroke, Kimarite } from "@/lib/types";
import { createAppDatabase } from "@/server/db";
import { rikishi } from "@/server/db/schema/sumo";
import {
  DOHYO_HALF_WIDTH,
  DOHYO_Y,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  simulateSumoMatch,
} from "@/server/sumo/engine";
import {
  classifyRingOutKimarite,
  classifyToppleKimarite,
  computeAgilityScale,
  computeTargetMass,
  computeWinRate,
  DOHYO_CENTER_X,
  evaluateMatchProgression,
  FAST_KNOCKOUT_SPEED,
  getBattlePhase,
  isRingOutPosition,
  PHASE1_END_STEP,
  PHASE2_END_STEP,
  resolveTimeoutWinner,
  RING_OUT_MARGIN_X,
  RING_OUT_Y,
  selectTieredOpponentIndex,
} from "@/server/sumo/rules";
import {
  ensureNpcSeeded,
  enterAndBattle,
  getBanzukeSummary,
  getCurrentYokozunaByClass,
  getMatchById,
  getMatchViewContext,
  getMyBeya,
  getOwnedRikishiById,
  getRikishiById,
  getYokozunaSpotlight,
  markMyDefensesRead,
  nextStreakBattle,
  runSparringBattle,
  SumoServiceError,
} from "@/server/sumo/service";
import { createTestSqliteD1 } from "../helpers/sqliteD1";

const VALID_KIMARITE = new Set<Kimarite>([
  "押し出し",
  "突き出し",
  "送り出し",
  "上手投げ",
  "浴びせ倒し",
  "すくい投げ",
  "叩き込み",
  "押し倒し",
  "うっちゃり",
  "勇み足",
  "つきひざ",
  "寄り切り",
]);

const LIGHT_WEDGE: readonly InkStroke[] = [
  {
    mat: "blue",
    pts: [
      [80, 220],
      [170, 220],
      [130, 170],
    ],
  },
];

const MID_FORTRESS: readonly InkStroke[] = [
  {
    mat: "black",
    pts: [
      [55, 220],
      [185, 220],
      [175, 160],
      [65, 160],
      [55, 220],
    ],
  },
  {
    mat: "red",
    pts: [
      [165, 175],
      [205, 155],
    ],
  },
];

const MID_TALL_UNSTABLE: readonly InkStroke[] = [
  {
    mat: "black",
    pts: [
      [115, 220],
      [125, 220],
      [125, 45],
      [115, 45],
      [115, 220],
    ],
  },
];

const HEAVY_PYRAMID: readonly InkStroke[] = [
  {
    mat: "black",
    pts: [
      [30, 220],
      [210, 220],
      [170, 110],
      [70, 110],
      [30, 220],
    ],
  },
  {
    mat: "black",
    pts: [
      [50, 190],
      [190, 190],
      [160, 140],
      [80, 140],
      [50, 190],
    ],
  },
];

function makeBoxShape(mat: "black" | "red" | "blue"): readonly InkStroke[] {
  return [
    {
      mat,
      pts: [
        [75, 220],
        [165, 220],
        [165, 150],
        [75, 150],
        [75, 220],
      ],
    },
  ];
}

async function insertPartialNonYokozunaRow(targetDb: ReturnType<typeof createAppDatabase>) {
  const now = new Date();
  await targetDb.insert(rikishi).values({
    id: "rk_partial_user",
    userId: "user_partial",
    name: "部分テスト丸",
    authorName: "部分親方",
    weightClass: "mid",
    inkAmount: 450,
    strokesJson: JSON.stringify(MID_FORTRESS),
    massScore: 45,
    stabilityScore: 70,
    agilityScore: 60,
    isNpc: false,
    isYokozuna: false,
    wins: 1,
    losses: 0,
    currentStreak: 1,
    bestStreak: 1,
    createdAt: now,
    updatedAt: now,
  });
}

describe("Paper Sumo player scenarios (engine + async D1 service)", () => {
  test("battle phase, ring-out boundary, all 12 Kimarite classifications, tiered matchmaking, timeout tie-breaker, mass/agility, and progression rules", () => {
    // Phase boundaries
    expect(getBattlePhase(0)).toBe(1);
    expect(getBattlePhase(PHASE1_END_STEP - 1)).toBe(1);
    expect(getBattlePhase(PHASE1_END_STEP)).toBe(2);
    expect(getBattlePhase(PHASE2_END_STEP - 1)).toBe(2);
    expect(getBattlePhase(PHASE2_END_STEP)).toBe(3);

    // Ring-out boundaries (exact equality stays in-bounds; > goes out)
    expect(isRingOutPosition(DOHYO_CENTER_X, RING_OUT_Y)).toBe(false);
    expect(isRingOutPosition(DOHYO_CENTER_X, RING_OUT_Y + 0.1)).toBe(true);
    expect(isRingOutPosition(DOHYO_CENTER_X + RING_OUT_MARGIN_X, DOHYO_Y)).toBe(false);
    expect(isRingOutPosition(DOHYO_CENTER_X + RING_OUT_MARGIN_X + 0.1, DOHYO_Y)).toBe(true);
    expect(isRingOutPosition(DOHYO_CENTER_X - RING_OUT_MARGIN_X, DOHYO_Y)).toBe(false);
    expect(isRingOutPosition(DOHYO_CENTER_X - RING_OUT_MARGIN_X - 0.1, DOHYO_Y)).toBe(true);

    // Ring-out Kimarite (5 branches & precedence)
    expect(
      classifyRingOutKimarite({ hadContact: false, phase: 3, loserSpeed: 10, fromBehind: true }),
    ).toBe("勇み足");
    expect(
      classifyRingOutKimarite({ hadContact: true, phase: 3, loserSpeed: 10, fromBehind: true }),
    ).toBe("うっちゃり");
    expect(
      classifyRingOutKimarite({ hadContact: true, phase: 2, loserSpeed: 10, fromBehind: true }),
    ).toBe("送り出し");
    expect(
      classifyRingOutKimarite({
        hadContact: true,
        phase: 1,
        loserSpeed: FAST_KNOCKOUT_SPEED,
        fromBehind: false,
      }),
    ).toBe("突き出し");
    expect(
      classifyRingOutKimarite({
        hadContact: true,
        phase: 2,
        loserSpeed: FAST_KNOCKOUT_SPEED - 0.1,
        fromBehind: false,
      }),
    ).toBe("押し出し");

    // Topple Kimarite (6 branches & precedence)
    expect(
      classifyToppleKimarite({
        hadContact: false,
        winnerAbove: true,
        winnerBelow: true,
        loserFallingFast: true,
        nearEdge: true,
      }),
    ).toBe("つきひざ");
    expect(
      classifyToppleKimarite({
        hadContact: true,
        winnerAbove: true,
        winnerBelow: true,
        loserFallingFast: true,
        nearEdge: true,
      }),
    ).toBe("浴びせ倒し");
    expect(
      classifyToppleKimarite({
        hadContact: true,
        winnerAbove: false,
        winnerBelow: true,
        loserFallingFast: true,
        nearEdge: true,
      }),
    ).toBe("すくい投げ");
    expect(
      classifyToppleKimarite({
        hadContact: true,
        winnerAbove: false,
        winnerBelow: false,
        loserFallingFast: true,
        nearEdge: true,
      }),
    ).toBe("叩き込み");
    expect(
      classifyToppleKimarite({
        hadContact: true,
        winnerAbove: false,
        winnerBelow: false,
        loserFallingFast: false,
        nearEdge: true,
      }),
    ).toBe("押し倒し");
    expect(
      classifyToppleKimarite({
        hadContact: true,
        winnerAbove: false,
        winnerBelow: false,
        loserFallingFast: false,
        nearEdge: false,
      }),
    ).toBe("上手投げ");

    // Tiered opponent ladder matchmaking (all bands, Yokozuna title bout every 5th fight, and boundaries)
    expect(
      selectTieredOpponentIndex({ poolLength: 0, streak: 0, seed: 5, yokozunaIndex: null }),
    ).toBe(0);
    expect(selectTieredOpponentIndex({ poolLength: 1, streak: 4, seed: 5, yokozunaIndex: 0 })).toBe(
      0,
    );
    expect(
      selectTieredOpponentIndex({ poolLength: 2, streak: 3, seed: 0, yokozunaIndex: null }),
    ).toBe(1);
    // Yokozuna bout triggers at streak 4, 9, ... when yokozunaIndex is valid [0, poolLength)
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 4, seed: 0, yokozunaIndex: 0 }),
    ).toBe(0);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 4, seed: 0, yokozunaIndex: 9 }),
    ).toBe(9);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 9, seed: 0, yokozunaIndex: 9 }),
    ).toBe(9);
    // Out-of-range or null yokozunaIndex falls back to upper contender band [5..9]
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 4, seed: 0, yokozunaIndex: null }),
    ).toBe(5);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 4, seed: 0, yokozunaIndex: -1 }),
    ).toBe(5);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 4, seed: 0, yokozunaIndex: 10 }),
    ).toBe(5);
    // Non-5th bouts do not force Yokozuna even if present
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 3, seed: 0, yokozunaIndex: 9 }),
    ).toBe(5);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 5, seed: 0, yokozunaIndex: 9 }),
    ).toBe(5);
    // Warm-up band (streak <= 0): [0, ceil(pool*0.5))
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: -1, seed: 0, yokozunaIndex: 9 }),
    ).toBe(0);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 0, seed: 0, yokozunaIndex: null }),
    ).toBe(0);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 0, seed: 4, yokozunaIndex: null }),
    ).toBe(4);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 0, seed: 5, yokozunaIndex: null }),
    ).toBe(0);
    expect(
      selectTieredOpponentIndex({ poolLength: 9, streak: 0, seed: 4, yokozunaIndex: null }),
    ).toBe(4);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 0, seed: -3, yokozunaIndex: null }),
    ).toBe(3);
    // Middle band (1 <= streak <= 2): [floor(pool*0.25), ceil(pool*0.8))
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 1, seed: 0, yokozunaIndex: null }),
    ).toBe(2);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 1, seed: 5, yokozunaIndex: null }),
    ).toBe(7);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 1, seed: 6, yokozunaIndex: null }),
    ).toBe(2);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 2, seed: 5, yokozunaIndex: null }),
    ).toBe(7);
    expect(
      selectTieredOpponentIndex({ poolLength: 9, streak: 1, seed: 5, yokozunaIndex: null }),
    ).toBe(7);
    // Upper band (streak >= 3): [floor(pool*0.5), poolLength)
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 3, seed: 4, yokozunaIndex: null }),
    ).toBe(9);
    expect(
      selectTieredOpponentIndex({ poolLength: 10, streak: 3, seed: 5, yokozunaIndex: null }),
    ).toBe(5);
    expect(
      selectTieredOpponentIndex({ poolLength: 9, streak: 3, seed: 0, yokozunaIndex: null }),
    ).toBe(4);

    // Timeout tie-breaker: center distance + angle*60 penalty, east wins exact ties
    expect(
      resolveTimeoutWinner({
        eastX: DOHYO_CENTER_X,
        eastAngle: 0,
        westX: DOHYO_CENTER_X,
        westAngle: 0,
      }),
    ).toBe("east");
    expect(
      resolveTimeoutWinner({
        eastX: DOHYO_CENTER_X + 50,
        eastAngle: 0,
        westX: DOHYO_CENTER_X + 10,
        westAngle: 0,
      }),
    ).toBe("west");
    expect(
      resolveTimeoutWinner({
        eastX: DOHYO_CENTER_X,
        eastAngle: 0.5,
        westX: DOHYO_CENTER_X + 20,
        westAngle: 0,
      }),
    ).toBe("west");
    expect(
      resolveTimeoutWinner({
        eastX: DOHYO_CENTER_X - 10,
        eastAngle: -0.1,
        westX: DOHYO_CENTER_X + 10,
        westAngle: -0.4,
      }),
    ).toBe("east");

    // Mass & Agility physics curves
    expect(computeTargetMass(1)).toBeCloseTo(1.325, 5);
    expect(computeTargetMass(5)).toBeCloseTo(1.325, 5);
    expect(computeTargetMass(100)).toBeCloseTo(7.5, 5);
    expect(computeTargetMass(150)).toBeCloseTo(7.5, 5);
    expect(computeAgilityScale(1)).toBeCloseTo(1, 5);
    expect(computeAgilityScale(4)).toBeCloseTo(1 / Math.pow(4, 0.55), 5);
    expect(computeAgilityScale(7.5)).toBeLessThan(computeAgilityScale(1.325));

    // Win rate
    expect(computeWinRate(0, 0)).toBe(0);
    expect(computeWinRate(3, 1)).toBe(75);
    expect(computeWinRate(2, 1)).toBe(67);

    // Progression: Kinboshi upset, streak surpass promotion, loss reset, already Yokozuna
    expect(
      evaluateMatchProgression({
        challengerWon: true,
        challengerCurrentStreak: 0,
        challengerBestStreak: 0,
        challengerIsYokozuna: false,
        defenderIsYokozuna: true,
        defenderAlreadyDefeated: false,
        currentYokozunaBestStreak: 24,
      }),
    ).toEqual({
      nextCurrentStreak: 1,
      nextBestStreak: 1,
      isKinboshi: true,
      promotesToYokozuna: true,
    });
    expect(
      evaluateMatchProgression({
        challengerWon: true,
        challengerCurrentStreak: 5,
        challengerBestStreak: 5,
        challengerIsYokozuna: false,
        defenderIsYokozuna: false,
        defenderAlreadyDefeated: false,
        currentYokozunaBestStreak: 5,
      }),
    ).toEqual({
      nextCurrentStreak: 6,
      nextBestStreak: 6,
      isKinboshi: false,
      promotesToYokozuna: true,
    });
    expect(
      evaluateMatchProgression({
        challengerWon: true,
        challengerCurrentStreak: 4,
        challengerBestStreak: 4,
        challengerIsYokozuna: false,
        defenderIsYokozuna: true,
        defenderAlreadyDefeated: true,
        currentYokozunaBestStreak: 5,
      }),
    ).toEqual({
      nextCurrentStreak: 5,
      nextBestStreak: 5,
      isKinboshi: false,
      promotesToYokozuna: false,
    });
    expect(
      evaluateMatchProgression({
        challengerWon: true,
        challengerCurrentStreak: 10,
        challengerBestStreak: 10,
        challengerIsYokozuna: true,
        defenderIsYokozuna: false,
        defenderAlreadyDefeated: false,
        currentYokozunaBestStreak: 5,
      }),
    ).toEqual({
      nextCurrentStreak: 11,
      nextBestStreak: 11,
      isKinboshi: false,
      promotesToYokozuna: false,
    });
    expect(
      evaluateMatchProgression({
        challengerWon: false,
        challengerCurrentStreak: 3,
        challengerBestStreak: 5,
        challengerIsYokozuna: false,
        defenderIsYokozuna: true,
        defenderAlreadyDefeated: false,
        currentYokozunaBestStreak: 1,
      }),
    ).toEqual({
      nextCurrentStreak: 0,
      nextBestStreak: 5,
      isKinboshi: false,
      promotesToYokozuna: false,
    });
    expect(
      evaluateMatchProgression({
        challengerWon: true,
        challengerCurrentStreak: 2,
        challengerBestStreak: 2,
        challengerIsYokozuna: false,
        defenderIsYokozuna: false,
        defenderAlreadyDefeated: false,
        currentYokozunaBestStreak: null,
      }),
    ).toEqual({
      nextCurrentStreak: 3,
      nextBestStreak: 3,
      isKinboshi: false,
      promotesToYokozuna: false,
    });
  });

  test("Matter.js engine is 100% deterministic for identical seed and completes within 15s with valid replay keyframes", () => {
    const run1 = simulateSumoMatch({
      eastStrokes: MID_FORTRESS,
      eastInkPercent: 45,
      westStrokes: MID_TALL_UNSTABLE,
      westInkPercent: 45,
      seed: 1001,
    });
    const run2 = simulateSumoMatch({
      eastStrokes: MID_FORTRESS,
      eastInkPercent: 45,
      westStrokes: MID_TALL_UNSTABLE,
      westInkPercent: 45,
      seed: 1001,
    });

    expect(run1.winnerSide).toBe(run2.winnerSide);
    expect(run1.kimarite).toBe(run2.kimarite);
    expect(run1.durationMs).toBe(run2.durationMs);
    expect(run1.replay.frames).toEqual(run2.replay.frames);
    expect(run1.durationMs).toBeGreaterThanOrEqual(100);
    expect(run1.durationMs).toBeLessThanOrEqual(15_000);
    expect(VALID_KIMARITE.has(run1.kimarite)).toBe(true);
    expect(run1.replay.stageWidth).toBe(STAGE_WIDTH);
    expect(run1.replay.stageHeight).toBe(STAGE_HEIGHT);
    expect(run1.replay.dohyoY).toBe(DOHYO_Y);
    expect(run1.replay.dohyoHalfWidth).toBe(DOHYO_HALF_WIDTH);
    expect(run1.replay.frames.length).toBeGreaterThan(2);
    expect(run1.replay.frames[0]?.[0]).toBe(0);
    expect(run1.replay.frames[0]?.[8]).toBe(1);
  });

  test("ink materials (black/red rubber/blue ice) and shapes alter physical motion trajectories", () => {
    const simBlack = simulateSumoMatch({
      eastStrokes: makeBoxShape("black"),
      eastInkPercent: 40,
      westStrokes: makeBoxShape("black"),
      westInkPercent: 40,
      seed: 2026,
    });
    const simRed = simulateSumoMatch({
      eastStrokes: makeBoxShape("red"),
      eastInkPercent: 40,
      westStrokes: makeBoxShape("black"),
      westInkPercent: 40,
      seed: 2026,
    });
    const simBlue = simulateSumoMatch({
      eastStrokes: makeBoxShape("blue"),
      eastInkPercent: 40,
      westStrokes: makeBoxShape("black"),
      westInkPercent: 40,
      seed: 2026,
    });

    expect(simRed.replay.frames).not.toEqual(simBlack.replay.frames);
    expect(simBlue.replay.frames).not.toEqual(simBlack.replay.frames);
  });

  test("wide low-CoG shape consistently outperforms ultra-tall unstable shape across seeds", () => {
    let fortressWins = 0;
    for (let seed = 10; seed < 20; seed += 1) {
      const res = simulateSumoMatch({
        eastStrokes: MID_FORTRESS,
        eastInkPercent: 48,
        westStrokes: MID_TALL_UNSTABLE,
        westInkPercent: 44,
        seed,
      });
      expect(VALID_KIMARITE.has(res.kimarite)).toBe(true);
      if (res.winnerSide === "east") {
        fortressWins += 1;
      }
    }
    expect(fortressWins).toBeGreaterThanOrEqual(7);
  });

  test("engine handles fallback empty strokes and exercises sudden death phase safely", () => {
    const fallbackSim = simulateSumoMatch({
      eastStrokes: [],
      eastInkPercent: 10,
      westStrokes: HEAVY_PYRAMID,
      westInkPercent: 85,
      seed: 777,
    });
    expect(fallbackSim.winnerSide === "east" || fallbackSim.winnerSide === "west").toBe(true);
    expect(fallbackSim.durationMs).toBeLessThanOrEqual(15_000);

    // Heavy symmetric clash lasts into phase 2/3 or finishes decisively
    const heavyClash = simulateSumoMatch({
      eastStrokes: HEAVY_PYRAMID,
      eastInkPercent: 88,
      westStrokes: HEAVY_PYRAMID,
      westInkPercent: 88,
      seed: 4242,
    });
    expect(heavyClash.winnerSide === "east" || heavyClash.winnerSide === "west").toBe(true);
    expect(heavyClash.durationMs).toBeLessThanOrEqual(15_000);
    const maxPhase = Math.max(...heavyClash.replay.frames.map((f) => f[8]));
    expect(maxPhase).toBeGreaterThanOrEqual(1);
  });

  test("seeds 9 NPC rikishi idempotently and exposes all 3 weight classes in Banzuke", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      // Lightweight spotlight auto-seeds an empty DB cleanly in a single fallback
      const spotlight = await getYokozunaSpotlight(db);
      expect(spotlight.totalMatches).toBe(0);
      expect(spotlight.byClass.light.yokozuna?.id).toBe("npc_light_yokozuna");
      expect(spotlight.byClass.mid.yokozuna?.id).toBe("npc_mid_yokozuna");
      expect(spotlight.byClass.heavy.yokozuna?.id).toBe("npc_heavy_yokozuna");
      expect(spotlight.byClass.mid.rankings.length).toBe(1);

      const midYoko = await getCurrentYokozunaByClass(db, "mid");
      expect(midYoko?.id).toBe("npc_mid_yokozuna");

      await ensureNpcSeeded(db); // idempotent call

      const summary = await getBanzukeSummary(db);
      expect(summary.totalMatches).toBe(0);
      expect(summary.byClass.light.yokozuna?.id).toBe("npc_light_yokozuna");
      expect(summary.byClass.mid.yokozuna?.id).toBe("npc_mid_yokozuna");
      expect(summary.byClass.heavy.yokozuna?.id).toBe("npc_heavy_yokozuna");
      expect(summary.byClass.light.rankings.length).toBe(3);
      expect(summary.byClass.mid.rankings.length).toBe(3);
      expect(summary.byClass.heavy.rankings.length).toBe(3);

      const single = await getRikishiById(db, "npc_mid_yokozuna");
      expect(single?.name).toBe("どすこい猫山");
      expect(single?.winRate).toBe(100);
      expect(await getRikishiById(db, "missing_id")).toBeNull();
    } finally {
      close();
    }

    // Partial DB states (non-Yokozuna user row without NPC seed) must auto-seed independently in all 3 read paths
    const partialSingle = createTestSqliteD1();
    try {
      const partialDb = createAppDatabase(partialSingle.d1);
      await insertPartialNonYokozunaRow(partialDb);
      const midYoko = await getCurrentYokozunaByClass(partialDb, "mid");
      expect(midYoko?.id).toBe("npc_mid_yokozuna");
      expect(midYoko?.isYokozuna).toBe(true);
    } finally {
      partialSingle.close();
    }

    const partialSpotlight = createTestSqliteD1();
    try {
      const partialDb = createAppDatabase(partialSpotlight.d1);
      await insertPartialNonYokozunaRow(partialDb);
      const spotlight = await getYokozunaSpotlight(partialDb);
      expect(spotlight.byClass.light.yokozuna?.id).toBe("npc_light_yokozuna");
      expect(spotlight.byClass.mid.yokozuna?.id).toBe("npc_mid_yokozuna");
      expect(spotlight.byClass.heavy.yokozuna?.id).toBe("npc_heavy_yokozuna");
    } finally {
      partialSpotlight.close();
    }

    const partialBanzuke = createTestSqliteD1();
    try {
      const partialDb = createAppDatabase(partialBanzuke.d1);
      await insertPartialNonYokozunaRow(partialDb);
      const summary = await getBanzukeSummary(partialDb);
      expect(summary.byClass.light.rankings.length).toBe(3);
      expect(summary.byClass.mid.rankings.length).toBe(4);
      expect(summary.byClass.heavy.rankings.length).toBe(3);
    } finally {
      partialBanzuke.close();
    }
  });

  test("勝ち抜き場所 streak mode: enter -> win -> nextStreakMatch -> ownership enforcement", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      await ensureNpcSeeded(db);

      // Find a deterministic seed where MID_FORTRESS beats a mid NPC in streak mode
      let winningMatch = null;
      for (let seed = 1; seed <= 30; seed += 1) {
        const match = await enterAndBattle(db, {
          mode: "streak",
          rawStrokes: MID_FORTRESS,
          shikona: "てつ壁山",
          authorName: "プレイヤーA",
          userId: "user_a",
          seed,
        });
        if (match.winnerSide === "east") {
          winningMatch = match;
          break;
        }
      }
      expect(winningMatch).not.toBeNull();
      expect(winningMatch!.east.currentStreak).toBe(1);
      expect(winningMatch!.east.wins).toBe(1);
      expect(winningMatch!.weightClass).toBe("mid");

      // Match retrieval via getMatchById matches saved details
      const fetched = await getMatchById(db, winningMatch!.id);
      expect(fetched?.id).toBe(winningMatch!.id);
      expect(fetched?.east.name).toBe("てつ壁山");
      expect(await getMatchById(db, "mt_unknown")).toBeNull();

      // Another user cannot steal user_a's rikishi to continue streak
      await expect(
        nextStreakBattle(db, {
          rikishiId: winningMatch!.east.id,
          userId: "user_b",
          seed: 99,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Owner continues winning streak
      const match2 = await nextStreakBattle(db, {
        rikishiId: winningMatch!.east.id,
        userId: "user_a",
        lastOpponentId: winningMatch!.west.id,
        seed: 105,
      });
      expect(match2.east.id).toBe(winningMatch!.east.id);
      expect(match2.west.id).not.toBe(winningMatch!.west.id);
      if (match2.winnerSide === "east") {
        expect(match2.east.currentStreak).toBe(2);
        expect(match2.east.bestStreak).toBe(2);
      } else {
        expect(match2.east.currentStreak).toBe(0);
        expect(match2.east.bestStreak).toBe(1);
        // Once streak ends, nextStreakBattle must reject
        await expect(
          nextStreakBattle(db, {
            rikishiId: winningMatch!.east.id,
            userId: "user_a",
            seed: 106,
          }),
        ).rejects.toThrow(SumoServiceError);
      }
    } finally {
      close();
    }
  });

  test("横綱チャレンジ: enforces class ink cap, stamps first-defeat 金星 once, and crowns new Yokozuna", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      await ensureNpcSeeded(db);

      // Heavy drawing must be rejected when challenging lightweight Yokozuna
      await expect(
        enterAndBattle(db, {
          mode: "yokozuna",
          rawStrokes: HEAVY_PYRAMID,
          targetWeightClass: "light",
          userId: "user_cheater",
          seed: 1,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Replace npc_mid_yokozuna with an unstable tall shape so our fortress reliably claims Kinboshi
      await db
        .update(rikishi)
        .set({ strokesJson: JSON.stringify(MID_TALL_UNSTABLE) })
        .where(eq(rikishi.id, "npc_mid_yokozuna"));

      let kinboshiMatch = null;
      for (let seed = 10; seed <= 30; seed += 1) {
        const res = await enterAndBattle(db, {
          mode: "yokozuna",
          rawStrokes: MID_FORTRESS,
          shikona: "金星特攻丸",
          authorName: "ハンター",
          targetWeightClass: "mid",
          userId: "user_hunter",
          seed,
        });
        if (res.winnerSide === "east") {
          kinboshiMatch = res;
          break;
        }
      }

      expect(kinboshiMatch).not.toBeNull();
      expect(kinboshiMatch!.isKinboshi).toBe(true);
      expect(kinboshiMatch!.east.isYokozuna).toBe(true);
      expect(kinboshiMatch!.east.kinboshiCount).toBe(1);

      // Defeated Yokozuna permanently carries firstDefeat stamp
      const formerYoko = await getRikishiById(db, "npc_mid_yokozuna");
      expect(formerYoko?.isYokozuna).toBe(false);
      expect(formerYoko?.firstDefeat?.challengerName).toBe("金星特攻丸");
      expect(formerYoko?.firstDefeat?.challengerAuthor).toBe("ハンター");
      expect(formerYoko?.firstDefeat?.matchId).toBe(kinboshiMatch!.id);

      // Kinboshi Hall of Fame records the historic upset
      const summary = await getBanzukeSummary(db);
      expect(summary.byClass.mid.yokozuna?.id).toBe(kinboshiMatch!.east.id);
      expect(summary.kinboshiHall.length).toBeGreaterThanOrEqual(1);
      expect(summary.kinboshiHall[0]?.defeatedByName).toBe("金星特攻丸");

      // A second direct challenge defeating the already-defeated former Yokozuna must NOT overwrite firstDefeat
      const secondBeat = await enterAndBattle(db, {
        mode: "challenge",
        rawStrokes: MID_FORTRESS,
        shikona: "二番煎じ関",
        authorName: "後発",
        targetRikishiId: "npc_mid_yokozuna",
        userId: "user_second",
        seed: 12,
      });
      expect(secondBeat.isKinboshi).toBe(false);
      const stillOriginal = await getRikishiById(db, "npc_mid_yokozuna");
      expect(stillOriginal?.firstDefeat?.challengerName).toBe("金星特攻丸");
    } finally {
      close();
    }
  });

  test("非同期防衛戦 & マイ部屋: Player B challenging Player A updates unread defense logs and resets on read", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      await ensureNpcSeeded(db);

      // Guest My Beya returns empty safe payload
      const guestBeya = await getMyBeya(db, {
        userId: null,
        isAnonymous: true,
        googleLinkEnabled: false,
      });
      expect(guestBeya.authenticated).toBe(false);
      expect(guestBeya.myRikishi.length).toBe(0);

      // Player A enters a lightweight rikishi
      const matchA = await enterAndBattle(db, {
        mode: "streak",
        rawStrokes: LIGHT_WEDGE,
        shikona: "留守番富士",
        authorName: "親方A",
        userId: "user_alpha",
        seed: 55,
      });

      // Player B challenges Player A's rikishi via /c/[id] challenge mode
      const defenseMatch = await enterAndBattle(db, {
        mode: "challenge",
        rawStrokes: LIGHT_WEDGE,
        shikona: "挑戦丸",
        authorName: "親方B",
        targetRikishiId: matchA.east.id,
        userId: "user_beta",
        seed: 56,
      });
      expect(defenseMatch.west.id).toBe(matchA.east.id);

      // Player A opens My Beya and sees unread defense notification + log
      const beyaBefore = await getMyBeya(db, {
        userId: "user_alpha",
        isAnonymous: true,
        googleLinkEnabled: false,
      });
      expect(beyaBefore.authenticated).toBe(true);
      expect(beyaBefore.unreadDefenses).toBe(1);
      expect(beyaBefore.totalDefenseWins + beyaBefore.totalDefenseLosses).toBe(1);
      expect(beyaBefore.defenseLogs.length).toBe(1);
      expect(beyaBefore.defenseLogs[0]?.challengerName).toBe("挑戦丸");
      expect(beyaBefore.defenseLogs[0]?.matchId).toBe(defenseMatch.id);

      // Mark read clears unreadDefenses counter
      await markMyDefensesRead(db, "user_alpha");
      const beyaAfter = await getMyBeya(db, {
        userId: "user_alpha",
        isAnonymous: true,
        googleLinkEnabled: false,
      });
      expect(beyaAfter.unreadDefenses).toBe(0);

      // Challenge mode rejects non-existent target
      await expect(
        enterAndBattle(db, {
          mode: "challenge",
          rawStrokes: LIGHT_WEDGE,
          targetRikishiId: "rk_missing",
          userId: "user_beta",
          seed: 57,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Keep seed definition sanity check referenced
      expect(SEED_RIKISHI_DEFINITIONS.length).toBe(9);
    } finally {
      close();
    }
  });

  test("concurrency & scale: simultaneous Kinboshi race awards only 1 Kinboshi/Yokozuna, double nextStreak returns 409, and 95 mid rikishi never starve other classes", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      await ensureNpcSeeded(db);

      // Make npc_mid_yokozuna unstable so both concurrent challengers defeat it
      await db
        .update(rikishi)
        .set({ strokesJson: JSON.stringify(MID_TALL_UNSTABLE) })
        .where(eq(rikishi.id, "npc_mid_yokozuna"));

      // Find a winning seed deterministically on engine
      let winningSeed = 10;
      for (let s = 10; s <= 40; s += 1) {
        const probe = simulateSumoMatch({
          eastStrokes: MID_FORTRESS,
          eastInkPercent: 45,
          westStrokes: MID_TALL_UNSTABLE,
          westInkPercent: 45,
          seed: s,
        });
        if (probe.winnerSide === "east") {
          winningSeed = s;
          break;
        }
      }

      // Launch 2 simultaneous Yokozuna challenges before either writes back
      const [m1, m2] = await Promise.all([
        enterAndBattle(db, {
          mode: "yokozuna",
          rawStrokes: MID_FORTRESS,
          shikona: "先着丸",
          authorName: "先着",
          targetWeightClass: "mid",
          userId: "user_race_1",
          seed: winningSeed,
        }),
        enterAndBattle(db, {
          mode: "yokozuna",
          rawStrokes: MID_FORTRESS,
          shikona: "後着丸",
          authorName: "後着",
          targetWeightClass: "mid",
          userId: "user_race_2",
          seed: winningSeed,
        }),
      ]);

      // Exactly one challenger claims Kinboshi and Yokozuna crown
      const kinboshiWinners = [m1, m2].filter((m) => m.isKinboshi);
      expect(kinboshiWinners.length).toBe(1);
      const runnerUpMatch = [m1, m2].find((m) => !m.isKinboshi)!;
      const winnerMatch = kinboshiWinners[0]!;
      expect(runnerUpMatch.winnerSide).toBe("east");
      expect(runnerUpMatch.isKinboshi).toBe(false);
      expect(runnerUpMatch.west.firstDefeat?.challengerName).toBe(winnerMatch.east.name);
      const midYokozunas = await db.select().from(rikishi).where(eq(rikishi.weightClass, "mid"));
      const activeYokoCount = midYokozunas.filter((r) => r.isYokozuna).length;
      expect(activeYokoCount).toBe(1);

      // Simultaneous double nextStreakBattle on the winning rikishi must reject one with 409
      const winnerUserId = winnerMatch.east.name === "先着丸" ? "user_race_1" : "user_race_2";
      const raceResults = await Promise.allSettled([
        nextStreakBattle(db, {
          currentMatchId: winnerMatch.id,
          rikishiId: winnerMatch.east.id,
          userId: winnerUserId,
          seed: winningSeed,
        }),
        nextStreakBattle(db, {
          currentMatchId: winnerMatch.id,
          rikishiId: winnerMatch.east.id,
          userId: winnerUserId,
          seed: winningSeed,
        }),
      ]);
      const fulfilled = raceResults.filter((r) => r.status === "fulfilled");
      const rejected = raceResults.filter((r) => r.status === "rejected");
      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
      const err = (rejected[0] as PromiseRejectedResult).reason;
      expect(err instanceof SumoServiceError && err.status === 409).toBe(true);

      // Insert 95 high-streak mid rikishi and verify light & heavy rankings still return full rosters
      const now = new Date();
      for (let i = 0; i < 95; i += 1) {
        await db.insert(rikishi).values({
          id: `rk_flood_${i}`,
          userId: "user_flood",
          name: `中量量産${i}`,
          authorName: "量産",
          weightClass: "mid",
          inkAmount: 450,
          strokesJson: JSON.stringify(MID_FORTRESS),
          massScore: 45,
          stabilityScore: 70,
          agilityScore: 60,
          wins: 50,
          losses: 0,
          currentStreak: 50,
          bestStreak: 50,
          createdAt: now,
          updatedAt: now,
        });
      }
      const summary = await getBanzukeSummary(db);
      expect(summary.byClass.light.rankings.length).toBe(3);
      expect(summary.byClass.heavy.rankings.length).toBe(3);
      expect(summary.byClass.mid.rankings.length).toBe(15);
    } finally {
      close();
    }
  });

  test("revenge redraw ownership guard: getOwnedRikishiById and canRedrawEast allow only the owning non-NPC user", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      const match = await enterAndBattle(db, {
        mode: "streak",
        rawStrokes: MID_FORTRESS,
        shikona: "改良ベース丸",
        authorName: "オーナーA",
        userId: "user_owner_a",
        seed: 555,
      });

      // Owner can preload their own strokes for revenge redraw
      const owned = await getOwnedRikishiById(db, match.east.id, "user_owner_a");
      expect(owned).not.toBeNull();
      expect(owned?.id).toBe(match.east.id);
      expect(owned?.strokes.length).toBeGreaterThan(0);

      // Other users, empty userId, and NPC rikishi are strictly denied
      expect(await getOwnedRikishiById(db, match.east.id, "user_other_b")).toBeNull();
      expect(await getOwnedRikishiById(db, match.east.id, "")).toBeNull();
      expect(await getOwnedRikishiById(db, "npc_mid_yokozuna", "user_owner_a")).toBeNull();

      // Match view context exposes canRedrawEast ONLY to the east owner
      const ownerView = await getMatchViewContext(db, match.id, "user_owner_a");
      const otherView = await getMatchViewContext(db, match.id, "user_other_b");
      const guestView = await getMatchViewContext(db, match.id, null);
      expect(ownerView?.canRedrawEast).toBe(true);
      expect(otherView?.canRedrawEast).toBe(false);
      expect(guestView?.canRedrawEast).toBe(false);
    } finally {
      close();
    }
  });

  test("部屋内スパーリング, tiered 5th-fight Yokozuna ladder, and My Beya dex / daily challenge / recent battles", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      await ensureNpcSeeded(db);

      // enterAndBattle must reject mode: "sparring" directly
      await expect(
        enterAndBattle(db, {
          mode: "sparring",
          rawStrokes: MID_FORTRESS,
          userId: "user_spar",
          seed: 1,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Fixed JST daytime timestamp (2026-12-25 12:00 JST = 03:00 UTC)
      const fixedNow = new Date(Date.UTC(2026, 11, 25, 3, 0, 0));

      // Register two owned rikishi for user_spar (one winning streak match + one second rikishi)
      let match1 = null;
      for (let seed = 1; seed <= 30; seed += 1) {
        const res = await enterAndBattle(db, {
          mode: "streak",
          rawStrokes: MID_FORTRESS,
          shikona: "稽古一番星",
          authorName: "稽古親方",
          userId: "user_spar",
          seed,
          now: fixedNow,
        });
        if (res.winnerSide === "east") {
          match1 = res;
          break;
        }
      }
      expect(match1).not.toBeNull();

      const match2 = await enterAndBattle(db, {
        mode: "streak",
        rawStrokes: LIGHT_WEDGE,
        shikona: "稽古二番星",
        authorName: "稽古親方",
        userId: "user_spar",
        seed: 202,
        now: fixedNow,
      });

      const beforeEast = await getRikishiById(db, match1!.east.id);
      const beforeWest = await getRikishiById(db, match2.east.id);
      expect(beforeEast).not.toBeNull();
      expect(beforeWest).not.toBeNull();

      // Sparring rejects empty user, non-owner, and NPC rikishi with 403
      await expect(
        runSparringBattle(db, {
          userId: "",
          eastRikishiId: match1!.east.id,
          westRikishiId: match2.east.id,
          seed: 700,
          now: fixedNow,
        }),
      ).rejects.toThrow(SumoServiceError);
      await expect(
        runSparringBattle(db, {
          userId: "user_intruder",
          eastRikishiId: match1!.east.id,
          westRikishiId: match2.east.id,
          seed: 700,
          now: fixedNow,
        }),
      ).rejects.toThrow(SumoServiceError);
      await expect(
        runSparringBattle(db, {
          userId: "user_spar",
          eastRikishiId: match1!.east.id,
          westRikishiId: "npc_mid_yokozuna",
          seed: 700,
          now: fixedNow,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Official totalMatches on Spotlight & Banzuke must NOT be inflated by sparring bouts
      const spotlightBeforeSpar = await getYokozunaSpotlight(db);
      const banzukeBeforeSpar = await getBanzukeSummary(db);

      // Valid sparring match between two owned rikishi (and mirror match)
      const spar = await runSparringBattle(db, {
        userId: "user_spar",
        eastRikishiId: match1!.east.id,
        westRikishiId: match2.east.id,
        seed: 701,
        now: fixedNow,
      });
      expect(spar.mode).toBe("sparring");
      expect(spar.isKinboshi).toBe(false);
      expect(VALID_KIMARITE.has(spar.kimarite)).toBe(true);

      const mirrorSpar = await runSparringBattle(db, {
        userId: "user_spar",
        eastRikishiId: match1!.east.id,
        westRikishiId: match1!.east.id,
        seed: 702,
        now: fixedNow,
      });
      expect(mirrorSpar.mode).toBe("sparring");
      expect(mirrorSpar.east.id).toBe(mirrorSpar.west.id);

      const spotlightAfterSpar = await getYokozunaSpotlight(db);
      const banzukeAfterSpar = await getBanzukeSummary(db);
      expect(spotlightAfterSpar.totalMatches).toBe(spotlightBeforeSpar.totalMatches);
      expect(banzukeAfterSpar.totalMatches).toBe(banzukeBeforeSpar.totalMatches);

      // Official stats, streaks, and defense counters must be 100% untouched by sparring
      const afterEast = await getRikishiById(db, match1!.east.id);
      const afterWest = await getRikishiById(db, match2.east.id);
      expect(afterEast?.wins).toBe(beforeEast?.wins);
      expect(afterEast?.losses).toBe(beforeEast?.losses);
      expect(afterEast?.currentStreak).toBe(beforeEast?.currentStreak);
      expect(afterEast?.defenseWins).toBe(beforeEast?.defenseWins);
      expect(afterEast?.defenseLosses).toBe(beforeEast?.defenseLosses);
      expect(afterWest?.wins).toBe(beforeWest?.wins);
      expect(afterWest?.losses).toBe(beforeWest?.losses);

      // Sparring view never exposes canContinueStreak, and official match1 still can continue streak
      const sparView = await getMatchViewContext(db, spar.id, "user_spar");
      expect(sparView?.canContinueStreak).toBe(false);
      expect(sparView?.canRedrawEast).toBe(true);
      const officialView = await getMatchViewContext(db, match1!.id, "user_spar");
      expect(officialView?.canContinueStreak).toBe(true);

      // nextStreakBattle rejects using a sparring matchId as currentMatchId
      await expect(
        nextStreakBattle(db, {
          currentMatchId: spar.id,
          rikishiId: match1!.east.id,
          userId: "user_spar",
          seed: 703,
          now: fixedNow,
        }),
      ).rejects.toThrow(SumoServiceError);

      // Tiered matchmaking: at streak 4, 5th fight pairs against the class Yokozuna
      await db
        .update(rikishi)
        .set({ currentStreak: 4, bestStreak: 4 })
        .where(eq(rikishi.id, match1!.east.id));
      const fifthBout = await nextStreakBattle(db, {
        rikishiId: match1!.east.id,
        userId: "user_spar",
        seed: 704,
        now: fixedNow,
      });
      expect(fifthBout.west.id).toBe("npc_mid_yokozuna");

      // Stratified candidate pool: even with 50 high-streak elites in mid class, streak=0 newcomer still faces warm-up low-streak opponents
      for (let i = 0; i < 50; i += 1) {
        await db.insert(rikishi).values({
          id: `rk_elite_${i}`,
          userId: "user_elite",
          name: `強豪関${i}`,
          authorName: "強豪親方",
          weightClass: "mid",
          inkAmount: 450,
          strokesJson: JSON.stringify(MID_FORTRESS),
          massScore: 45,
          stabilityScore: 70,
          agilityScore: 60,
          wins: 50,
          losses: 0,
          currentStreak: 50,
          bestStreak: 50,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        });
      }
      const warmUpBout = await enterAndBattle(db, {
        mode: "streak",
        rawStrokes: MID_FORTRESS,
        shikona: "入門テスト丸",
        authorName: "新人親方",
        userId: "user_rookie",
        seed: 1,
        now: fixedNow,
      });
      expect(warmUpBout.west.bestStreak).toBeLessThan(50);

      // My Beya reflects recentBattles (official + sparring), excludes sparring from defenseLogs,
      // populates kimariteDex from official wins, and evaluates JST dailyChallenge
      const beya = await getMyBeya(db, {
        userId: "user_spar",
        isAnonymous: true,
        googleLinkEnabled: false,
        nowMs: fixedNow.getTime(),
      });
      expect(beya.authenticated).toBe(true);
      expect(beya.defenseLogs.length).toBe(0);
      expect(beya.unreadDefenses).toBe(0);
      expect(beya.recentBattles.some((b) => b.matchId === spar.id && b.mode === "sparring")).toBe(
        true,
      );
      expect(beya.recentBattles.some((b) => b.matchId === match1!.id && b.mode === "streak")).toBe(
        true,
      );
      expect(beya.kimariteDex).toContain(match1!.kimarite);
      expect(beya.dailyChallenge.dateKeyJst).toBe("2026-12-25");
      expect(beya.dailyChallenge.progressText.length).toBeGreaterThan(0);
    } finally {
      close();
    }
  });
});
