export type WeightClass = "light" | "mid" | "heavy";

export type InkMaterial = "black" | "red" | "blue";

export type MatchMode = "streak" | "yokozuna" | "challenge" | "sparring";

export type MatchSide = "east" | "west";

export type BattlePhase = 1 | 2 | 3;

export type Kimarite =
  | "押し出し"
  | "突き出し"
  | "送り出し"
  | "上手投げ"
  | "浴びせ倒し"
  | "すくい投げ"
  | "叩き込み"
  | "押し倒し"
  | "うっちゃり"
  | "勇み足"
  | "つきひざ"
  | "寄り切り";

export type StrokePoint = readonly [number, number];

export interface InkStroke {
  readonly mat: InkMaterial;
  readonly pts: readonly StrokePoint[];
}

export interface StrokeBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface InkMaterialRatios {
  readonly black: number;
  readonly red: number;
  readonly blue: number;
}

export interface InkAnalysis {
  readonly totalLengthPx: number;
  readonly inkPercent: number;
  readonly inkAmountTenths: number;
  readonly weightClass: WeightClass | null;
  readonly canEnter: boolean;
  readonly cogX: number;
  readonly cogY: number;
  readonly footMinX: number;
  readonly footMaxX: number;
  readonly footSpan: number;
  readonly cogBalanced: boolean;
  readonly materialRatios: InkMaterialRatios;
  readonly massScore: number;
  readonly stabilityScore: number;
  readonly agilityScore: number;
  readonly bounds: StrokeBounds;
}

/**
 * Compact 30fps replay keyframe tuple:
 * [tMs, eastX, eastY, eastAngleRad, westX, westY, westAngleRad, dohyoTiltRad, phase, impactIntensity]
 */
export type ReplayFrame = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  BattlePhase,
  number,
];

export interface MatchReplayData {
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly dohyoY: number;
  readonly dohyoHalfWidth: number;
  readonly eastOffset: readonly [number, number];
  readonly westOffset: readonly [number, number];
  readonly frames: readonly ReplayFrame[];
}

export interface KinboshiStampDto {
  readonly matchId: string;
  readonly challengerRikishiId: string;
  readonly challengerName: string;
  readonly challengerAuthor: string;
  readonly challengerStrokes: readonly InkStroke[];
}

export interface RikishiPublicDto {
  readonly id: string;
  readonly name: string;
  readonly authorName: string;
  readonly weightClass: WeightClass;
  readonly inkPercent: number;
  readonly strokes: readonly InkStroke[];
  readonly massScore: number;
  readonly stabilityScore: number;
  readonly agilityScore: number;
  readonly isNpc: boolean;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number;
  readonly currentStreak: number;
  readonly bestStreak: number;
  readonly defenseWins: number;
  readonly defenseLosses: number;
  readonly isYokozuna: boolean;
  readonly kinboshiCount: number;
  readonly firstDefeat: KinboshiStampDto | null;
}

export interface KinboshiHallEntryDto {
  readonly id: string;
  readonly weightClass: WeightClass;
  readonly yokozunaRikishiId: string;
  readonly yokozunaName: string;
  readonly yokozunaAuthor: string;
  readonly yokozunaStrokes: readonly InkStroke[];
  readonly peakStreak: number;
  readonly defeatedByMatchId: string;
  readonly defeatedByName: string;
  readonly defeatedByAuthor: string;
  readonly defeatedByStrokes: readonly InkStroke[];
  readonly kimarite: Kimarite;
  readonly defeatedAtMs: number;
}

export interface BanzukeSummaryDto {
  readonly byClass: Readonly<
    Record<
      WeightClass,
      {
        readonly yokozuna: RikishiPublicDto | null;
        readonly rankings: readonly RikishiPublicDto[];
      }
    >
  >;
  readonly kinboshiHall: readonly KinboshiHallEntryDto[];
  readonly totalMatches: number;
}

export interface MatchDetailDto {
  readonly id: string;
  readonly mode: MatchMode;
  readonly weightClass: WeightClass;
  readonly east: RikishiPublicDto;
  readonly west: RikishiPublicDto;
  readonly winnerSide: MatchSide;
  readonly kimarite: Kimarite;
  readonly durationMs: number;
  readonly seed: number;
  readonly isKinboshi: boolean;
  readonly replay: MatchReplayData;
  readonly createdAtMs: number;
}

export interface DefenseLogEntryDto {
  readonly matchId: string;
  readonly defenderRikishiId: string;
  readonly defenderName: string;
  readonly challengerName: string;
  readonly challengerAuthor: string;
  readonly defendedWon: boolean;
  readonly kimarite: Kimarite;
  readonly isKinboshi: boolean;
  readonly createdAtMs: number;
}

export interface PlayerBattleLogEntryDto {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly weightClass: WeightClass;
  readonly eastName: string;
  readonly westName: string;
  readonly won: boolean;
  readonly kimarite: Kimarite;
  readonly isKinboshi: boolean;
  readonly durationMs: number;
  readonly createdAtMs: number;
}

export interface DailyChallengeStatusDto {
  readonly id: string;
  readonly dateKeyJst: string;
  readonly title: string;
  readonly description: string;
  readonly drawHref: string;
  readonly completed: boolean;
  readonly progressText: string;
}

export interface MyBeyaDto {
  readonly authenticated: boolean;
  readonly isAnonymous: boolean;
  readonly googleLinkEnabled: boolean;
  readonly unreadDefenses: number;
  readonly totalDefenseWins: number;
  readonly totalDefenseLosses: number;
  readonly myRikishi: readonly RikishiPublicDto[];
  readonly defenseLogs: readonly DefenseLogEntryDto[];
  readonly earnedKinboshi: readonly DefenseLogEntryDto[];
  readonly recentBattles: readonly PlayerBattleLogEntryDto[];
  readonly kimariteDex: readonly Kimarite[];
  readonly dailyChallenge: DailyChallengeStatusDto;
}

export type ActionResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: string };
