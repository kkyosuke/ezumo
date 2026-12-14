import { describe, expect, test } from "bun:test";
import { BRAND_HASHTAGS } from "./brand";
import { buildSumoShareText } from "./resultCard";
import { buildChallengeUrl, buildXShareIntentUrl, computeXWeightedLength } from "./siteUrl";
import type { MatchDetailDto } from "./types";

function makeMatch(overrides: Partial<MatchDetailDto> = {}): MatchDetailDto {
  return {
    id: "mt_test123",
    mode: "streak",
    weightClass: "mid",
    east: {
      id: "rk_east_1",
      name: "超絶無敵どすこい雷電丸太郎山",
      authorName: "親方さんテスト",
      weightClass: "mid",
      inkPercent: 45,
      strokes: [
        {
          mat: "black",
          pts: [
            [40, 200],
            [200, 200],
          ],
        },
      ],
      massScore: 50,
      stabilityScore: 80,
      agilityScore: 60,
      isNpc: false,
      wins: 3,
      losses: 0,
      winRate: 100,
      currentStreak: 3,
      bestStreak: 3,
      defenseWins: 0,
      defenseLosses: 0,
      isYokozuna: false,
      kinboshiCount: 0,
      firstDefeat: null,
    },
    west: {
      id: "npc_mid_yokozuna",
      name: "どすこい猫山大横綱スペシャル",
      authorName: "公式師範",
      weightClass: "mid",
      inkPercent: 52,
      strokes: [
        {
          mat: "black",
          pts: [
            [40, 200],
            [200, 200],
          ],
        },
      ],
      massScore: 55,
      stabilityScore: 80,
      agilityScore: 55,
      isNpc: true,
      wins: 10,
      losses: 0,
      winRate: 100,
      currentStreak: 10,
      bestStreak: 10,
      defenseWins: 10,
      defenseLosses: 0,
      isYokozuna: true,
      kinboshiCount: 0,
      firstDefeat: null,
    },
    winnerSide: "east",
    kimarite: "押し出し",
    durationMs: 6400,
    seed: 12345,
    isKinboshi: false,
    replay: {
      stageWidth: 480,
      stageHeight: 360,
      dohyoY: 276,
      dohyoHalfWidth: 160,
      eastOffset: [-60, -90],
      westOffset: [-60, -90],
      frames: [[0, 168, 220, 0, 312, 220, 0, 0, 1, 0]],
    },
    createdAtMs: Date.now(),
    ...overrides,
  };
}

describe("resultCard share copy", () => {
  test("stays strictly within X weighted limit even with maximum-length multibyte shikona", () => {
    const winText = buildSumoShareText(makeMatch({ winnerSide: "east", isKinboshi: false }));
    expect(computeXWeightedLength(winText)).toBeLessThanOrEqual(236);
    expect(winText).toContain("押し出し");

    const kinboshiText = buildSumoShareText(makeMatch({ winnerSide: "east", isKinboshi: true }));
    expect(computeXWeightedLength(kinboshiText)).toBeLessThanOrEqual(236);
    expect(kinboshiText).toContain("金星獲得");

    const loseText = buildSumoShareText(makeMatch({ winnerSide: "west", isKinboshi: false }));
    expect(computeXWeightedLength(loseText)).toBeLessThanOrEqual(236);
    expect(loseText).toContain("リベンジ");
  });

  test("builds sanitized X intent URL pointing to clean challenge URL without PII or query params", () => {
    const match = makeMatch({ isKinboshi: true });
    const challengeUrl = buildChallengeUrl(match.east.id, "https://sumo.example.com");
    expect(challengeUrl).toBe("https://sumo.example.com/c/rk_east_1");

    const intentUrl = buildXShareIntentUrl({
      text: buildSumoShareText(match),
      url: `${challengeUrl}?session=secret_token`,
      hashtags: BRAND_HASHTAGS,
    });
    const parsed = new URL(intentUrl);
    expect(parsed.origin).toBe("https://x.com");
    expect(parsed.pathname).toBe("/intent/post");
    expect(parsed.searchParams.get("url")).toBe("https://sumo.example.com/c/rk_east_1");
    expect(parsed.searchParams.get("hashtags")).toBe("ezumo");
    expect(intentUrl).not.toContain("secret_token");
  });
});
