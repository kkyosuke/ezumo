import type { BattlePhase, Kimarite, MatchSide } from "@/lib/types";

export const STAGE_WIDTH = 480;
export const STAGE_HEIGHT = 360;
export const DOHYO_CENTER_X = STAGE_WIDTH / 2;
export const DOHYO_Y = 276;
export const DOHYO_HALF_WIDTH = 160;
export const DOHYO_HEIGHT = 22;

export const PHASE1_END_STEP = 300;
export const PHASE2_END_STEP = 600;
export const RING_OUT_Y = DOHYO_Y + 72;
export const RING_OUT_MARGIN_X = DOHYO_HALF_WIDTH + 38;
export const FAST_KNOCKOUT_SPEED = 4.2;

export function getBattlePhase(step: number): BattlePhase {
  if (step < PHASE1_END_STEP) {
    return 1;
  }
  if (step < PHASE2_END_STEP) {
    return 2;
  }
  return 3;
}

export function isRingOutPosition(x: number, y: number): boolean {
  return y > RING_OUT_Y || Math.abs(x - DOHYO_CENTER_X) > RING_OUT_MARGIN_X;
}

export function classifyRingOutKimarite(options: {
  readonly hadContact: boolean;
  readonly phase: BattlePhase;
  readonly loserSpeed: number;
}): Kimarite {
  if (!options.hadContact) {
    return "勇み足";
  }
  if (options.phase === 3) {
    return "うっちゃり";
  }
  if (options.loserSpeed >= FAST_KNOCKOUT_SPEED) {
    return "突き出し";
  }
  return "押し出し";
}

export function classifyToppleKimarite(options: {
  readonly hadContact: boolean;
  readonly winnerAbove: boolean;
}): Kimarite {
  if (!options.hadContact) {
    return "つきひざ";
  }
  return options.winnerAbove ? "浴びせ倒し" : "上手投げ";
}

export function resolveTimeoutWinner(options: {
  readonly eastX: number;
  readonly eastAngle: number;
  readonly westX: number;
  readonly westAngle: number;
}): MatchSide {
  const eastPenalty = Math.abs(options.eastX - DOHYO_CENTER_X) + Math.abs(options.eastAngle) * 60;
  const westPenalty = Math.abs(options.westX - DOHYO_CENTER_X) + Math.abs(options.westAngle) * 60;
  return eastPenalty <= westPenalty ? "east" : "west";
}

export function computeTargetMass(inkPercent: number): number {
  const clamped = Math.max(5, Math.min(100, inkPercent));
  return 1.0 + (clamped / 100) * 6.5;
}

export function computeAgilityScale(mass: number): number {
  return 1 / Math.pow(mass, 0.55);
}

export function computeWinRate(wins: number, losses: number): number {
  const total = wins + losses;
  if (total <= 0) {
    return 0;
  }
  return Math.round((wins / total) * 100);
}

export interface ProgressionInput {
  readonly challengerWon: boolean;
  readonly challengerCurrentStreak: number;
  readonly challengerBestStreak: number;
  readonly challengerIsYokozuna: boolean;
  readonly defenderIsYokozuna: boolean;
  readonly defenderAlreadyDefeated: boolean;
  readonly currentYokozunaBestStreak: number | null;
}

export interface ProgressionResult {
  readonly nextCurrentStreak: number;
  readonly nextBestStreak: number;
  readonly isKinboshi: boolean;
  readonly promotesToYokozuna: boolean;
}

export function evaluateMatchProgression(input: ProgressionInput): ProgressionResult {
  const nextCurrentStreak = input.challengerWon ? input.challengerCurrentStreak + 1 : 0;
  const nextBestStreak = Math.max(input.challengerBestStreak, nextCurrentStreak);
  const isKinboshi =
    input.challengerWon && input.defenderIsYokozuna && !input.defenderAlreadyDefeated;
  const surpassesYokozuna =
    input.currentYokozunaBestStreak !== null && nextBestStreak > input.currentYokozunaBestStreak;
  const promotesToYokozuna =
    input.challengerWon && !input.challengerIsYokozuna && (isKinboshi || surpassesYokozuna);

  return {
    nextCurrentStreak,
    nextBestStreak,
    isKinboshi,
    promotesToYokozuna,
  };
}
