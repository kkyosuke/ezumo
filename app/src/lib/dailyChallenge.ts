import { analyzeStrokes } from "./inkPhysics";
import type { DailyChallengeStatusDto, InkStroke, MatchMode, WeightClass } from "./types";

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export type DailyChallengeId =
  "blue_win" | "red_win" | "light_win" | "heavy_win" | "streak_2" | "fast_win" | "multi_mat_win";

export interface DailyChallengeDefinition {
  readonly id: DailyChallengeId;
  readonly title: string;
  readonly description: string;
  readonly drawHref: string;
}

const DAILY_CHALLENGES: readonly DailyChallengeDefinition[] = [
  {
    id: "blue_win",
    title: "青・氷インクで1勝",
    description: "青・氷インクを含む力士で公式戦に1勝しよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "red_win",
    title: "赤・ゴムインクで1勝",
    description: "赤・ゴムインクを含む力士で公式戦に1勝しよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "light_win",
    title: "軽量級でスピード勝利",
    description: "軽量級（インク30%以下）の力士で1勝しよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "heavy_win",
    title: "ヘビー級の剛腕勝利",
    description: "ヘビー級（インク66%以上）の力士で1勝しよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "streak_2",
    title: "勝ち抜き2連勝",
    description: "連戦チャレンジで2連勝以上を達成しよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "fast_win",
    title: "5秒以内の電光石火",
    description: "取組時間5.0秒以内に勝利を決めよう",
    drawHref: "/draw?mode=streak",
  },
  {
    id: "multi_mat_win",
    title: "2色ミックス戦術で1勝",
    description: "2種類以上のインク材質を組み合わせた力士で1勝しよう",
    drawHref: "/draw?mode=streak",
  },
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Returns `YYYY-MM-DD` in JST (UTC+9) using pure epoch arithmetic with zero locale/TZ dependencies.
 */
export function getJstDateKey(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + JST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = pad2(shifted.getUTCMonth() + 1);
  const d = pad2(shifted.getUTCDate());
  return `${y}-${m}-${d}`;
}

/**
 * Returns the UTC epoch millisecond timestamp of 00:00:00 JST for the day containing `nowMs`.
 */
export function getJstDayStartUtcMs(nowMs: number = Date.now()): number {
  const shifted = new Date(nowMs + JST_OFFSET_MS);
  const midnightJstAsUtc = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    0,
    0,
    0,
    0,
  );
  return midnightJstAsUtc - JST_OFFSET_MS;
}

export function getDailyChallengeForDate(dateKeyJst: string): DailyChallengeDefinition {
  let hash = 0;
  for (let i = 0; i < dateKeyJst.length; i += 1) {
    hash = (hash * 31 + dateKeyJst.charCodeAt(i)) >>> 0;
  }
  return DAILY_CHALLENGES[hash % DAILY_CHALLENGES.length]!;
}

export interface DailyChallengeMatchSample {
  readonly mode: MatchMode;
  readonly weightClass: WeightClass;
  readonly won: boolean;
  readonly durationMs: number;
  readonly eastStrokes: readonly InkStroke[];
  readonly eastBestStreak: number;
}

export function evaluateDailyChallenge(
  nowMs: number,
  todayMatches: readonly DailyChallengeMatchSample[],
): DailyChallengeStatusDto {
  const dateKeyJst = getJstDateKey(nowMs);
  const def = getDailyChallengeForDate(dateKeyJst);
  const officialWins = todayMatches.filter((m) => m.mode !== "sparring" && m.won);

  let completed = false;
  let progressText = "未達成（0 / 1）";

  switch (def.id) {
    case "blue_win": {
      completed = officialWins.some((m) => analyzeStrokes(m.eastStrokes).materialRatios.blue > 0);
      progressText = completed ? "達成済み！" : "青・氷で1勝しよう";
      break;
    }
    case "red_win": {
      completed = officialWins.some((m) => analyzeStrokes(m.eastStrokes).materialRatios.red > 0);
      progressText = completed ? "達成済み！" : "赤・ゴムで1勝しよう";
      break;
    }
    case "light_win": {
      completed = officialWins.some((m) => m.weightClass === "light");
      progressText = completed ? "達成済み！" : "軽量級で1勝しよう";
      break;
    }
    case "heavy_win": {
      completed = officialWins.some((m) => m.weightClass === "heavy");
      progressText = completed ? "達成済み！" : "ヘビー級で1勝しよう";
      break;
    }
    case "streak_2": {
      const maxStreak = officialWins.reduce((best, m) => Math.max(best, m.eastBestStreak), 0);
      completed = maxStreak >= 2;
      progressText = completed ? "達成済み！" : `現在 ${Math.min(2, maxStreak)} / 2 連勝`;
      break;
    }
    case "fast_win": {
      completed = officialWins.some((m) => m.durationMs <= 5000);
      progressText = completed ? "達成済み！" : "5.0秒以内に勝利しよう";
      break;
    }
    case "multi_mat_win": {
      completed = officialWins.some((m) => {
        const ratios = analyzeStrokes(m.eastStrokes).materialRatios;
        const usedCount =
          (ratios.black > 0 ? 1 : 0) + (ratios.red > 0 ? 1 : 0) + (ratios.blue > 0 ? 1 : 0);
        return usedCount >= 2;
      });
      progressText = completed ? "達成済み！" : "2色以上を使って1勝しよう";
      break;
    }
  }

  return {
    id: def.id,
    dateKeyJst,
    title: def.title,
    description: def.description,
    drawHref: def.drawHref,
    completed,
    progressText,
  };
}
