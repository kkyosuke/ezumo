import { describe, expect, test } from "bun:test";
import {
  evaluateDailyChallenge,
  getDailyChallengeForDate,
  getJstDateKey,
  getJstDayStartUtcMs,
} from "./dailyChallenge";
import type { InkStroke } from "./types";

const BLUE_STROKE: readonly InkStroke[] = [
  {
    mat: "blue",
    pts: [
      [60, 220],
      [180, 220],
    ],
  },
];
const RED_STROKE: readonly InkStroke[] = [
  {
    mat: "red",
    pts: [
      [60, 220],
      [180, 220],
    ],
  },
];
const MULTI_STROKE: readonly InkStroke[] = [...BLUE_STROKE, ...RED_STROKE];

describe("dailyChallenge (JST deterministic rotation & evaluator)", () => {
  test("computes JST date key and UTC midnight boundary accurately across UTC day rollover", () => {
    // 2026-12-24 15:00:00Z === 2026-12-25 00:00:00 JST
    const jstMidnightUtc = Date.UTC(2026, 11, 24, 15, 0, 0);
    expect(getJstDateKey(jstMidnightUtc - 1)).toBe("2026-12-24");
    expect(getJstDateKey(jstMidnightUtc)).toBe("2026-12-25");
    expect(getJstDayStartUtcMs(jstMidnightUtc + 3_600_000)).toBe(jstMidnightUtc);
  });

  test("rotates deterministically and ignores sparring or losing bouts", () => {
    const dayMs = Date.UTC(2026, 11, 25, 3, 0, 0);
    const key = getJstDateKey(dayMs);
    const def = getDailyChallengeForDate(key);
    expect(def.title.length).toBeGreaterThan(0);

    // Sparring win must NOT complete daily challenge
    const sparringOnly = evaluateDailyChallenge(dayMs, [
      {
        mode: "sparring",
        weightClass: "light",
        won: true,
        durationMs: 1800,
        eastStrokes: MULTI_STROKE,
        eastBestStreak: 5,
      },
    ]);
    expect(sparringOnly.completed).toBe(false);

    // Official qualifying win completes whichever challenge is active across 14 consecutive dates
    let seenIds = new Set<string>();
    for (let offset = 0; offset < 14; offset += 1) {
      const ts = dayMs + offset * 86_400_000;
      const done = evaluateDailyChallenge(ts, [
        {
          mode: "streak",
          weightClass: "light",
          won: true,
          durationMs: 2200,
          eastStrokes: MULTI_STROKE,
          eastBestStreak: 3,
        },
        {
          mode: "streak",
          weightClass: "heavy",
          won: true,
          durationMs: 2200,
          eastStrokes: MULTI_STROKE,
          eastBestStreak: 3,
        },
      ]);
      seenIds.add(done.id);
      expect(done.completed).toBe(true);
      expect(done.progressText).toContain("達成済み");
    }
    expect(seenIds.size).toBe(7);
  });
});
