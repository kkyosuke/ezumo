import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { isKimarite } from "@/lib/battleAnalysis";
import { evaluateDailyChallenge, getJstDayStartUtcMs } from "@/lib/dailyChallenge";
import {
  analyzeStrokes,
  getWeightClassMaxInkPercent,
  isWeightClass,
  normalizeAndValidateStrokes,
  parseStoredStrokes,
} from "@/lib/inkPhysics";
import { SEED_RIKISHI_DEFINITIONS } from "@/lib/seedRikishi";
import { normalizeAuthorName, normalizeShikona } from "@/lib/shikona";
import type {
  BanzukeSummaryDto,
  DefenseLogEntryDto,
  Kimarite,
  KinboshiHallEntryDto,
  MatchDetailDto,
  MatchMode,
  MatchReplayData,
  MatchSide,
  MyBeyaDto,
  PlayerBattleLogEntryDto,
  RikishiPublicDto,
  WeightClass,
} from "@/lib/types";
import type { AppDatabase } from "../db";
import { matches, rikishi, yokozunaHistory } from "../db/schema/sumo";
import { randomHexBytes } from "../env";
import { simulateSumoMatch } from "./engine";
import { computeWinRate, evaluateMatchProgression, selectTieredOpponentIndex } from "./rules";

type RikishiRow = typeof rikishi.$inferSelect;

const MATCH_LOG_COLUMNS = {
  id: matches.id,
  mode: matches.mode,
  weightClass: matches.weightClass,
  challengerId: matches.challengerId,
  defenderId: matches.defenderId,
  winnerSide: matches.winnerSide,
  kimarite: matches.kimarite,
  durationMs: matches.durationMs,
  isKinboshi: matches.isKinboshi,
  createdAt: matches.createdAt,
} as const;

interface MatchLogRow {
  readonly id: string;
  readonly mode: string;
  readonly weightClass: string;
  readonly challengerId: string;
  readonly defenderId: string;
  readonly winnerSide: string;
  readonly kimarite: string;
  readonly durationMs: number;
  readonly isKinboshi: boolean;
  readonly createdAt: Date;
}

const JST_DAY_MS = 24 * 60 * 60 * 1000;
const IN_ARRAY_CHUNK_SIZE = 50;

export class SumoServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "SumoServiceError";
    this.status = status;
  }
}

function generateId(prefix: string): string {
  return `${prefix}_${randomHexBytes(8)}`;
}

function randomMatchSeed(): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return (arr[0]! % 2_147_483_000) + 1;
}

function toRikishiDto(row: RikishiRow): RikishiPublicDto {
  const firstDefeat =
    row.firstDefeatedByMatchId &&
    row.firstDefeatedByRikishiId &&
    row.firstDefeatedByName &&
    row.firstDefeatedByAuthor
      ? {
          matchId: row.firstDefeatedByMatchId,
          challengerRikishiId: row.firstDefeatedByRikishiId,
          challengerName: row.firstDefeatedByName,
          challengerAuthor: row.firstDefeatedByAuthor,
          challengerStrokes: parseStoredStrokes(row.firstDefeatedByStrokesJson ?? "[]"),
        }
      : null;

  return {
    id: row.id,
    name: row.name,
    authorName: row.authorName,
    weightClass: isWeightClass(row.weightClass) ? row.weightClass : "mid",
    inkPercent: Math.round(row.inkAmount) / 10,
    strokes: parseStoredStrokes(row.strokesJson),
    massScore: row.massScore,
    stabilityScore: row.stabilityScore,
    agilityScore: row.agilityScore,
    isNpc: row.isNpc,
    wins: row.wins,
    losses: row.losses,
    winRate: computeWinRate(row.wins, row.losses),
    currentStreak: row.currentStreak,
    bestStreak: row.bestStreak,
    defenseWins: row.defenseWins,
    defenseLosses: row.defenseLosses,
    isYokozuna: row.isYokozuna,
    kinboshiCount: row.kinboshiCount,
    firstDefeat,
  };
}

function parseReplayJson(raw: string): MatchReplayData {
  return JSON.parse(raw) as MatchReplayData;
}

export async function ensureNpcSeeded(db: AppDatabase, now: Date = new Date()): Promise<void> {
  const existing = await db
    .select({ id: rikishi.id })
    .from(rikishi)
    .where(eq(rikishi.id, SEED_RIKISHI_DEFINITIONS[0]!.id))
    .limit(1);
  if (existing.length > 0) {
    return;
  }

  const rikishiValues = SEED_RIKISHI_DEFINITIONS.map((def) => {
    const analysis = analyzeStrokes(def.strokes);
    return {
      id: def.id,
      userId: null,
      name: def.name,
      authorName: def.authorName,
      weightClass: def.expectedClass,
      inkAmount: analysis.inkAmountTenths,
      strokesJson: JSON.stringify(def.strokes),
      massScore: analysis.massScore,
      stabilityScore: analysis.stabilityScore,
      agilityScore: analysis.agilityScore,
      isNpc: true,
      wins: def.initialWins,
      losses: def.initialLosses,
      currentStreak: def.initialBestStreak,
      bestStreak: def.initialBestStreak,
      defenseWins: def.initialWins,
      defenseLosses: def.initialLosses,
      unreadDefenses: 0,
      isYokozuna: def.isYokozuna,
      kinboshiCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  });

  const yokozunaHistoryValues = SEED_RIKISHI_DEFINITIONS.filter((def) => def.isYokozuna).map(
    (def) => ({
      id: `yh_seed_${def.expectedClass}`,
      weightClass: def.expectedClass,
      yokozunaRikishiId: def.id,
      yokozunaName: def.name,
      yokozunaAuthor: def.authorName,
      yokozunaStrokesJson: JSON.stringify(def.strokes),
      peakStreak: def.initialBestStreak,
      crownedAt: now,
    }),
  );

  // Single-row statements stay well under Cloudflare D1's 100 bind-variable limit per SQL query
  const batchStatements: BatchItem<"sqlite">[] = [
    ...rikishiValues.map((row) => db.insert(rikishi).values(row).onConflictDoNothing()),
    ...yokozunaHistoryValues.map((row) =>
      db.insert(yokozunaHistory).values(row).onConflictDoNothing(),
    ),
  ];

  await db.batch(batchStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}

function pickYokozuna(list: readonly RikishiPublicDto[]): RikishiPublicDto | null {
  return list.find((r) => r.isYokozuna) ?? list[0] ?? null;
}

function queryClassRankings(db: AppDatabase, weightClass: WeightClass) {
  return db
    .select()
    .from(rikishi)
    .where(eq(rikishi.weightClass, weightClass))
    .orderBy(desc(rikishi.isYokozuna), desc(rikishi.bestStreak), desc(rikishi.wins))
    .limit(15);
}

function queryClassYokozuna(db: AppDatabase, weightClass: WeightClass) {
  return db
    .select()
    .from(rikishi)
    .where(eq(rikishi.weightClass, weightClass))
    .orderBy(desc(rikishi.isYokozuna), desc(rikishi.bestStreak), desc(rikishi.wins))
    .limit(1);
}

function fetchBanzukeBatch(db: AppDatabase) {
  return db.batch([
    queryClassRankings(db, "light"),
    queryClassRankings(db, "mid"),
    queryClassRankings(db, "heavy"),
    db
      .select()
      .from(yokozunaHistory)
      .where(isNotNull(yokozunaHistory.defeatedByMatchId))
      .orderBy(desc(yokozunaHistory.defeatedAt))
      .limit(20),
    db
      .select({ count: sql<number>`count(*)` })
      .from(matches)
      .where(ne(matches.mode, "sparring")),
  ]);
}

function fetchYokozunaSpotlightBatch(db: AppDatabase) {
  return db.batch([
    queryClassYokozuna(db, "light"),
    queryClassYokozuna(db, "mid"),
    queryClassYokozuna(db, "heavy"),
    db
      .select({ count: sql<number>`count(*)` })
      .from(matches)
      .where(ne(matches.mode, "sparring")),
  ]);
}

/**
 * Lightweight 1-round-trip D1 query for TOP (/) and Yokozuna Lobby (/yokozuna):
 * fetches only the 3 current class Yokozuna + total match count (4 rows instead of 65+).
 */
export async function getYokozunaSpotlight(db: AppDatabase): Promise<BanzukeSummaryDto> {
  let [lightRows, midRows, heavyRows, matchCountRows] = await fetchYokozunaSpotlightBatch(db);
  if (!lightRows[0]?.isYokozuna || !midRows[0]?.isYokozuna || !heavyRows[0]?.isYokozuna) {
    await ensureNpcSeeded(db);
    [lightRows, midRows, heavyRows, matchCountRows] = await fetchYokozunaSpotlightBatch(db);
  }

  const light = lightRows.map(toRikishiDto);
  const mid = midRows.map(toRikishiDto);
  const heavy = heavyRows.map(toRikishiDto);

  return {
    byClass: {
      light: { yokozuna: pickYokozuna(light), rankings: light },
      mid: { yokozuna: pickYokozuna(mid), rankings: mid },
      heavy: { yokozuna: pickYokozuna(heavy), rankings: heavy },
    },
    kinboshiHall: [],
    totalMatches: Number(matchCountRows[0]?.count ?? 0),
  };
}

/**
 * Focused 1-row D1 lookup for /draw?mode=yokozuna&class=<cls> without loading full rankings.
 */
export async function getCurrentYokozunaByClass(
  db: AppDatabase,
  weightClass: WeightClass,
): Promise<RikishiPublicDto | null> {
  let rows = await queryClassYokozuna(db, weightClass);
  if (!rows[0]?.isYokozuna) {
    await ensureNpcSeeded(db);
    rows = await queryClassYokozuna(db, weightClass);
  }
  return rows[0] ? toRikishiDto(rows[0]) : null;
}

export async function getBanzukeSummary(db: AppDatabase): Promise<BanzukeSummaryDto> {
  let [lightRows, midRows, heavyRows, hallRows, matchCountRows] = await fetchBanzukeBatch(db);
  if (!lightRows[0]?.isYokozuna || !midRows[0]?.isYokozuna || !heavyRows[0]?.isYokozuna) {
    await ensureNpcSeeded(db);
    [lightRows, midRows, heavyRows, hallRows, matchCountRows] = await fetchBanzukeBatch(db);
  }

  const light = lightRows.map(toRikishiDto);
  const mid = midRows.map(toRikishiDto);
  const heavy = heavyRows.map(toRikishiDto);

  const kinboshiHall: KinboshiHallEntryDto[] = hallRows
    .filter((row) => row.defeatedByMatchId && row.defeatedByName && row.defeatedByAuthor)
    .map((row) => ({
      id: row.id,
      weightClass: isWeightClass(row.weightClass) ? row.weightClass : "mid",
      yokozunaRikishiId: row.yokozunaRikishiId,
      yokozunaName: row.yokozunaName,
      yokozunaAuthor: row.yokozunaAuthor,
      yokozunaStrokes: parseStoredStrokes(row.yokozunaStrokesJson),
      peakStreak: row.peakStreak,
      defeatedByMatchId: row.defeatedByMatchId!,
      defeatedByName: row.defeatedByName!,
      defeatedByAuthor: row.defeatedByAuthor!,
      defeatedByStrokes: parseStoredStrokes(row.defeatedByStrokesJson ?? "[]"),
      kimarite: (row.kimarite ?? "押し出し") as Kimarite,
      defeatedAtMs: row.defeatedAt ? row.defeatedAt.getTime() : row.crownedAt.getTime(),
    }));

  return {
    byClass: {
      light: { yokozuna: pickYokozuna(light), rankings: light },
      mid: { yokozuna: pickYokozuna(mid), rankings: mid },
      heavy: { yokozuna: pickYokozuna(heavy), rankings: heavy },
    },
    kinboshiHall,
    totalMatches: Number(matchCountRows[0]?.count ?? 0),
  };
}

export async function getRikishiById(
  db: AppDatabase,
  id: string,
): Promise<RikishiPublicDto | null> {
  let rows = await db.select().from(rikishi).where(eq(rikishi.id, id)).limit(1);
  if (rows.length === 0 && id.startsWith("npc_")) {
    await ensureNpcSeeded(db);
    rows = await db.select().from(rikishi).where(eq(rikishi.id, id)).limit(1);
  }
  return rows[0] ? toRikishiDto(rows[0]) : null;
}

/**
 * Returns a non-NPC rikishi strictly owned by `userId` for revenge-redraw preloading.
 * Returns `null` for other players' rikishi or NPCs so strokes cannot be cloned across users.
 */
export async function getOwnedRikishiById(
  db: AppDatabase,
  id: string,
  userId: string,
): Promise<RikishiPublicDto | null> {
  if (!userId) {
    return null;
  }
  const rows = await db
    .select()
    .from(rikishi)
    .where(and(eq(rikishi.id, id), eq(rikishi.userId, userId), eq(rikishi.isNpc, false)))
    .limit(1);
  return rows[0] ? toRikishiDto(rows[0]) : null;
}

export async function getMatchViewContext(
  db: AppDatabase,
  matchId: string,
  viewerUserId: string | null,
): Promise<{
  readonly match: MatchDetailDto;
  readonly canContinueStreak: boolean;
  readonly canRedrawEast: boolean;
} | null> {
  const matchRows = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  const row = matchRows[0];
  if (!row) {
    return null;
  }
  const [eastRows, westRows] = await Promise.all([
    db.select().from(rikishi).where(eq(rikishi.id, row.challengerId)).limit(1),
    db.select().from(rikishi).where(eq(rikishi.id, row.defenderId)).limit(1),
  ]);
  const eastRow = eastRows[0];
  const westRow = westRows[0];
  if (!eastRow || !westRow) {
    return null;
  }

  const canRedrawEast = Boolean(viewerUserId && eastRow.userId === viewerUserId && !eastRow.isNpc);

  let canContinueStreak = Boolean(
    viewerUserId &&
    row.mode !== "sparring" &&
    row.winnerSide === "east" &&
    row.challengerUserId === viewerUserId &&
    eastRow.userId === viewerUserId &&
    eastRow.currentStreak > 0,
  );

  if (canContinueStreak) {
    const latestRows = await db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.challengerId, row.challengerId), ne(matches.mode, "sparring")))
      .orderBy(desc(matches.createdAt), desc(matches.id))
      .limit(1);
    canContinueStreak = latestRows[0]?.id === row.id;
  }

  return {
    match: {
      id: row.id,
      mode: row.mode as MatchMode,
      weightClass: isWeightClass(row.weightClass) ? row.weightClass : "mid",
      east: toRikishiDto(eastRow),
      west: toRikishiDto(westRow),
      winnerSide: row.winnerSide as MatchSide,
      kimarite: row.kimarite as Kimarite,
      durationMs: row.durationMs,
      seed: row.seed,
      isKinboshi: row.isKinboshi,
      replay: parseReplayJson(row.replayJson),
      createdAtMs: row.createdAt.getTime(),
    },
    canContinueStreak,
    canRedrawEast,
  };
}

export async function getMatchById(
  db: AppDatabase,
  matchId: string,
): Promise<MatchDetailDto | null> {
  const ctx = await getMatchViewContext(db, matchId, null);
  return ctx ? ctx.match : null;
}

function computeStrengthRank(row: RikishiRow): number {
  return (
    (row.isYokozuna ? 1_000_000 : 0) + row.bestStreak * 100 + computeWinRate(row.wins, row.losses)
  );
}

async function resolveDefender(options: {
  readonly db: AppDatabase;
  readonly mode: MatchMode;
  readonly weightClass: WeightClass;
  readonly challengerId: string;
  readonly challengerUserId: string | null;
  readonly challengerStreak?: number;
  readonly targetRikishiId?: string | null;
  readonly excludeRikishiId?: string | null;
  readonly seed: number;
}): Promise<RikishiRow> {
  const { db, mode, weightClass, challengerId, challengerUserId } = options;

  if (mode === "challenge") {
    if (!options.targetRikishiId) {
      throw new SumoServiceError("対戦相手が指定されていません", 400);
    }
    const target = await db
      .select()
      .from(rikishi)
      .where(eq(rikishi.id, options.targetRikishiId))
      .limit(1);
    if (!target[0]) {
      throw new SumoServiceError("指定された力士が見つかりません", 404);
    }
    return target[0];
  }

  if (mode === "yokozuna") {
    const yoko = await db
      .select()
      .from(rikishi)
      .where(and(eq(rikishi.weightClass, weightClass), eq(rikishi.isYokozuna, true)))
      .orderBy(desc(rikishi.bestStreak))
      .limit(1);
    if (yoko[0] && yoko[0].id !== challengerId) {
      return yoko[0];
    }
  }

  const [yokoCandidates, topCandidates, warmUpCandidates, recentCandidates] = await Promise.all([
    db
      .select()
      .from(rikishi)
      .where(
        and(
          eq(rikishi.weightClass, weightClass),
          eq(rikishi.isYokozuna, true),
          ne(rikishi.id, challengerId),
        ),
      )
      .limit(1),
    db
      .select()
      .from(rikishi)
      .where(and(eq(rikishi.weightClass, weightClass), ne(rikishi.id, challengerId)))
      .orderBy(desc(rikishi.bestStreak), desc(rikishi.updatedAt))
      .limit(15),
    db
      .select()
      .from(rikishi)
      .where(and(eq(rikishi.weightClass, weightClass), ne(rikishi.id, challengerId)))
      .orderBy(asc(rikishi.bestStreak), desc(rikishi.updatedAt))
      .limit(15),
    db
      .select()
      .from(rikishi)
      .where(and(eq(rikishi.weightClass, weightClass), ne(rikishi.id, challengerId)))
      .orderBy(desc(rikishi.updatedAt))
      .limit(15),
  ]);

  const dedupedMap = new Map<string, RikishiRow>();
  for (const row of [
    ...yokoCandidates,
    ...topCandidates,
    ...warmUpCandidates,
    ...recentCandidates,
  ]) {
    dedupedMap.set(row.id, row);
  }
  const candidates = Array.from(dedupedMap.values());

  if (candidates.length === 0) {
    throw new SumoServiceError("対戦可能な力士が見つかりません", 500);
  }

  const preferred = candidates.filter(
    (c) =>
      c.id !== options.excludeRikishiId &&
      (challengerUserId === null || c.userId !== challengerUserId),
  );
  const pool =
    preferred.length > 0 ? preferred : candidates.filter((c) => c.id !== options.excludeRikishiId);
  const finalPool = (pool.length > 0 ? pool : candidates).toSorted((a, b) => {
    const diff = computeStrengthRank(a) - computeStrengthRank(b);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const yokoIdx = finalPool.findIndex((c) => c.isYokozuna);
  const pickedIdx = selectTieredOpponentIndex({
    poolLength: finalPool.length,
    streak: options.challengerStreak ?? 0,
    seed: options.seed,
    yokozunaIndex: yokoIdx >= 0 ? yokoIdx : null,
  });
  return finalPool[pickedIdx]!;
}

async function resolveTargetMaxInkCap(
  db: AppDatabase,
  mode: MatchMode,
  targetWeightClass?: WeightClass | null,
  targetRikishiId?: string | null,
): Promise<{ readonly maxInkPercent?: number; readonly lockedClass?: WeightClass }> {
  if (mode === "challenge" && targetRikishiId) {
    const rows = await db
      .select({ weightClass: rikishi.weightClass })
      .from(rikishi)
      .where(eq(rikishi.id, targetRikishiId))
      .limit(1);
    if (!rows[0]) {
      throw new SumoServiceError("指定された力士が見つかりません", 404);
    }
    const cls = isWeightClass(rows[0].weightClass) ? rows[0].weightClass : "mid";
    return { maxInkPercent: getWeightClassMaxInkPercent(cls), lockedClass: cls };
  }
  if (mode === "yokozuna" && targetWeightClass) {
    return {
      maxInkPercent: getWeightClassMaxInkPercent(targetWeightClass),
      lockedClass: targetWeightClass,
    };
  }
  return {};
}

function buildKinboshiCasStatements(options: {
  readonly db: AppDatabase;
  readonly matchId: string;
  readonly battleClass: WeightClass;
  readonly defenderId: string;
  readonly challengerId: string;
  readonly challengerName: string;
  readonly challengerAuthor: string;
  readonly challengerStrokesJson: string;
  readonly kimarite: Kimarite;
  readonly now: Date;
}): BatchItem<"sqlite">[] {
  const { db, matchId, battleClass, defenderId, challengerId } = options;
  const wonCas = sql`EXISTS (SELECT 1 FROM rikishi WHERE id = ${defenderId} AND first_defeated_by_match_id = ${matchId})`;

  return [
    // Step 1: Atomic first-defeat CAS claim on undefeated Yokozuna
    db
      .update(rikishi)
      .set({
        isYokozuna: false,
        firstDefeatedByMatchId: matchId,
        firstDefeatedByRikishiId: challengerId,
        firstDefeatedByName: options.challengerName,
        firstDefeatedByAuthor: options.challengerAuthor,
        firstDefeatedByStrokesJson: options.challengerStrokesJson,
        updatedAt: options.now,
      })
      .where(
        and(
          eq(rikishi.id, defenderId),
          eq(rikishi.isYokozuna, true),
          isNull(rikishi.firstDefeatedByMatchId),
        ),
      ),
    // Step 2: Only if this match won the CAS, demote any other Yokozuna in the class
    db
      .update(rikishi)
      .set({ isYokozuna: false, updatedAt: options.now })
      .where(
        and(
          eq(rikishi.weightClass, battleClass),
          eq(rikishi.isYokozuna, true),
          ne(rikishi.id, challengerId),
          wonCas,
        ),
      ),
    // Step 3: Only if this match won the CAS, promote challenger & increment kinboshiCount
    db
      .update(rikishi)
      .set({
        isYokozuna: true,
        kinboshiCount: sql`${rikishi.kinboshiCount} + 1`,
        updatedAt: options.now,
      })
      .where(and(eq(rikishi.id, challengerId), wonCas)),
    // Step 4: Only if this match won the CAS, mark match as Kinboshi
    db
      .update(matches)
      .set({ isKinboshi: true })
      .where(and(eq(matches.id, matchId), wonCas)),
    // Step 5: Only if this match won the CAS, close defender's yokozuna_history entry
    db
      .update(yokozunaHistory)
      .set({
        defeatedByMatchId: matchId,
        defeatedByRikishiId: challengerId,
        defeatedByName: options.challengerName,
        defeatedByAuthor: options.challengerAuthor,
        defeatedByStrokesJson: options.challengerStrokesJson,
        kimarite: options.kimarite,
        defeatedAt: options.now,
      })
      .where(
        and(
          eq(yokozunaHistory.yokozunaRikishiId, defenderId),
          isNull(yokozunaHistory.defeatedByMatchId),
          wonCas,
        ),
      ),
  ];
}

export interface EnterAndBattleInput {
  readonly mode: MatchMode;
  readonly rawStrokes: unknown;
  readonly shikona?: unknown;
  readonly authorName?: unknown;
  readonly targetWeightClass?: WeightClass | null;
  readonly targetRikishiId?: string | null;
  readonly userId: string | null;
  readonly seed?: number;
  readonly now?: Date;
}

export async function enterAndBattle(
  db: AppDatabase,
  input: EnterAndBattleInput,
): Promise<MatchDetailDto> {
  if (input.mode === "sparring") {
    throw new SumoServiceError("スパーリングはマイ部屋から開始してください", 400);
  }
  await ensureNpcSeeded(db, input.now);
  const now = input.now ?? new Date();
  const seed = input.seed ?? randomMatchSeed();

  const capInfo = await resolveTargetMaxInkCap(
    db,
    input.mode,
    input.targetWeightClass,
    input.targetRikishiId,
  );
  const validated = normalizeAndValidateStrokes(input.rawStrokes, {
    maxInkPercent: capInfo.maxInkPercent,
  });
  if (!validated.ok) {
    throw new SumoServiceError(validated.reason, 400);
  }

  const challengerClass = validated.analysis.weightClass!;
  const battleClass = capInfo.lockedClass ?? challengerClass;
  const challengerId = generateId("rk");
  const name = normalizeShikona(input.shikona, seed);
  const authorName = normalizeAuthorName(input.authorName);
  const strokesJson = JSON.stringify(validated.strokes);

  const defender = await resolveDefender({
    db,
    mode: input.mode,
    weightClass: battleClass,
    challengerId,
    challengerUserId: input.userId,
    challengerStreak: 0,
    targetRikishiId: input.targetRikishiId,
    seed,
  });

  const sim = simulateSumoMatch({
    eastStrokes: validated.strokes,
    eastInkPercent: validated.analysis.inkPercent,
    westStrokes: parseStoredStrokes(defender.strokesJson),
    westInkPercent: defender.inkAmount / 10,
    seed,
  });

  const challengerWon = sim.winnerSide === "east";
  const progression = evaluateMatchProgression({
    challengerWon,
    challengerCurrentStreak: 0,
    challengerBestStreak: 0,
    challengerIsYokozuna: false,
    defenderIsYokozuna: defender.isYokozuna,
    defenderAlreadyDefeated: defender.firstDefeatedByMatchId !== null,
    currentYokozunaBestStreak: null,
  });

  const matchId = generateId("mt");
  const replayJson = JSON.stringify(sim.replay);
  const shouldNotifyDefender = defender.userId !== null && defender.userId !== input.userId;

  const challengerRow: typeof rikishi.$inferInsert = {
    id: challengerId,
    userId: input.userId,
    name,
    authorName,
    weightClass: battleClass,
    inkAmount: validated.analysis.inkAmountTenths,
    strokesJson,
    massScore: validated.analysis.massScore,
    stabilityScore: validated.analysis.stabilityScore,
    agilityScore: validated.analysis.agilityScore,
    isNpc: false,
    wins: challengerWon ? 1 : 0,
    losses: challengerWon ? 0 : 1,
    currentStreak: progression.nextCurrentStreak,
    bestStreak: progression.nextBestStreak,
    defenseWins: 0,
    defenseLosses: 0,
    unreadDefenses: 0,
    isYokozuna: false,
    kinboshiCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const matchRow: typeof matches.$inferInsert = {
    id: matchId,
    mode: input.mode,
    weightClass: battleClass,
    challengerId,
    defenderId: defender.id,
    challengerUserId: input.userId,
    defenderUserId: defender.userId,
    winnerSide: sim.winnerSide,
    kimarite: sim.kimarite,
    durationMs: sim.durationMs,
    seed,
    isKinboshi: false,
    replayJson,
    createdAt: now,
  };

  const statements: BatchItem<"sqlite">[] = [
    db.insert(rikishi).values(challengerRow),
    db.insert(matches).values(matchRow),
    db
      .update(rikishi)
      .set({
        wins: challengerWon ? rikishi.wins : sql`${rikishi.wins} + 1`,
        losses: challengerWon ? sql`${rikishi.losses} + 1` : rikishi.losses,
        defenseWins: challengerWon ? rikishi.defenseWins : sql`${rikishi.defenseWins} + 1`,
        defenseLosses: challengerWon ? sql`${rikishi.defenseLosses} + 1` : rikishi.defenseLosses,
        unreadDefenses: shouldNotifyDefender
          ? sql`${rikishi.unreadDefenses} + 1`
          : rikishi.unreadDefenses,
        updatedAt: now,
      })
      .where(eq(rikishi.id, defender.id)),
  ];

  if (progression.isKinboshi) {
    statements.push(
      ...buildKinboshiCasStatements({
        db,
        matchId,
        battleClass,
        defenderId: defender.id,
        challengerId,
        challengerName: name,
        challengerAuthor: authorName,
        challengerStrokesJson: strokesJson,
        kimarite: sim.kimarite,
        now,
      }),
    );
  }

  await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

  const saved = await getMatchById(db, matchId);
  if (!saved) {
    throw new SumoServiceError("取組結果の保存確認に失敗しました", 500);
  }

  // Record new Yokozuna crown in history ONLY if the atomic CAS actually promoted this challenger
  if (saved.isKinboshi && saved.east.isYokozuna) {
    await db
      .insert(yokozunaHistory)
      .values({
        id: `yh_${matchId}`,
        weightClass: battleClass,
        yokozunaRikishiId: challengerId,
        yokozunaName: name,
        yokozunaAuthor: authorName,
        yokozunaStrokesJson: strokesJson,
        peakStreak: saved.east.bestStreak,
        crownedAt: now,
      })
      .onConflictDoNothing();
  }

  return saved;
}

export interface NextStreakBattleInput {
  readonly currentMatchId?: string | null;
  readonly rikishiId: string;
  readonly userId: string;
  readonly lastOpponentId?: string | null;
  readonly seed?: number;
  readonly now?: Date;
}

export async function nextStreakBattle(
  db: AppDatabase,
  input: NextStreakBattleInput,
): Promise<MatchDetailDto> {
  await ensureNpcSeeded(db, input.now);
  const now = input.now ?? new Date();
  const seed = input.seed ?? randomMatchSeed();

  const existingRows = await db
    .select()
    .from(rikishi)
    .where(eq(rikishi.id, input.rikishiId))
    .limit(1);
  const challenger = existingRows[0];
  if (!challenger) {
    throw new SumoServiceError("力士が見つかりません", 404);
  }
  if (!challenger.userId || challenger.userId !== input.userId) {
    throw new SumoServiceError("この力士で連戦する権限がありません", 403);
  }
  if (challenger.currentStreak <= 0) {
    throw new SumoServiceError("連勝が終了しています。新しい力士を描いてください", 400);
  }

  if (input.currentMatchId) {
    const prevMatchRows = await db
      .select({ challengerId: matches.challengerId, mode: matches.mode })
      .from(matches)
      .where(eq(matches.id, input.currentMatchId))
      .limit(1);
    if (
      !prevMatchRows[0] ||
      prevMatchRows[0].challengerId !== challenger.id ||
      prevMatchRows[0].mode === "sparring"
    ) {
      throw new SumoServiceError("取組ページと力士が一致しません", 403);
    }
  }

  const battleClass = isWeightClass(challenger.weightClass) ? challenger.weightClass : "mid";
  const defender = await resolveDefender({
    db,
    mode: "streak",
    weightClass: battleClass,
    challengerId: challenger.id,
    challengerUserId: input.userId,
    challengerStreak: challenger.currentStreak,
    excludeRikishiId: input.lastOpponentId,
    seed,
  });

  const sim = simulateSumoMatch({
    eastStrokes: parseStoredStrokes(challenger.strokesJson),
    eastInkPercent: challenger.inkAmount / 10,
    westStrokes: parseStoredStrokes(defender.strokesJson),
    westInkPercent: defender.inkAmount / 10,
    seed,
  });

  const challengerWon = sim.winnerSide === "east";
  const currentYokoRows = await db
    .select()
    .from(rikishi)
    .where(and(eq(rikishi.weightClass, battleClass), eq(rikishi.isYokozuna, true)))
    .limit(1);
  const currentYoko = currentYokoRows[0];

  const progression = evaluateMatchProgression({
    challengerWon,
    challengerCurrentStreak: challenger.currentStreak,
    challengerBestStreak: challenger.bestStreak,
    challengerIsYokozuna: challenger.isYokozuna,
    defenderIsYokozuna: defender.isYokozuna,
    defenderAlreadyDefeated: defender.firstDefeatedByMatchId !== null,
    currentYokozunaBestStreak: currentYoko?.bestStreak ?? null,
  });

  // Optimistic CAS claim: prevents double-tap / concurrent streak resurrection & preserves concurrent defense counters
  const claimResult = await db
    .update(rikishi)
    .set({
      wins: challengerWon ? sql`${rikishi.wins} + 1` : rikishi.wins,
      losses: challengerWon ? rikishi.losses : sql`${rikishi.losses} + 1`,
      currentStreak: progression.nextCurrentStreak,
      bestStreak: sql`MAX(${rikishi.bestStreak}, ${progression.nextBestStreak})`,
      updatedAt: now,
    })
    .where(
      and(
        eq(rikishi.id, challenger.id),
        eq(rikishi.userId, input.userId),
        eq(rikishi.currentStreak, challenger.currentStreak),
        sql`${rikishi.currentStreak} > 0`,
      ),
    );

  if ((claimResult.meta?.changes ?? 0) !== 1) {
    throw new SumoServiceError("連戦が同時実行されました。最新の結果を確認してください", 409);
  }

  const matchId = generateId("mt");
  const replayJson = JSON.stringify(sim.replay);
  const shouldNotifyDefender = defender.userId !== null && defender.userId !== input.userId;

  const statements: BatchItem<"sqlite">[] = [
    db.insert(matches).values({
      id: matchId,
      mode: "streak",
      weightClass: battleClass,
      challengerId: challenger.id,
      defenderId: defender.id,
      challengerUserId: input.userId,
      defenderUserId: defender.userId,
      winnerSide: sim.winnerSide,
      kimarite: sim.kimarite,
      durationMs: sim.durationMs,
      seed,
      isKinboshi: false,
      replayJson,
      createdAt: now,
    }),
    db
      .update(rikishi)
      .set({
        wins: challengerWon ? rikishi.wins : sql`${rikishi.wins} + 1`,
        losses: challengerWon ? sql`${rikishi.losses} + 1` : rikishi.losses,
        defenseWins: challengerWon ? rikishi.defenseWins : sql`${rikishi.defenseWins} + 1`,
        defenseLosses: challengerWon ? sql`${rikishi.defenseLosses} + 1` : rikishi.defenseLosses,
        unreadDefenses: shouldNotifyDefender
          ? sql`${rikishi.unreadDefenses} + 1`
          : rikishi.unreadDefenses,
        updatedAt: now,
      })
      .where(eq(rikishi.id, defender.id)),
  ];

  if (progression.isKinboshi) {
    statements.push(
      ...buildKinboshiCasStatements({
        db,
        matchId,
        battleClass,
        defenderId: defender.id,
        challengerId: challenger.id,
        challengerName: challenger.name,
        challengerAuthor: challenger.authorName,
        challengerStrokesJson: challenger.strokesJson,
        kimarite: sim.kimarite,
        now,
      }),
    );
  } else if (progression.promotesToYokozuna) {
    const surpassedSql = sql`NOT EXISTS (SELECT 1 FROM rikishi WHERE weight_class = ${battleClass} AND is_yokozuna = 1 AND id != ${challenger.id} AND best_streak >= ${progression.nextBestStreak})`;
    statements.push(
      db
        .update(rikishi)
        .set({ isYokozuna: false, updatedAt: now })
        .where(
          and(
            eq(rikishi.weightClass, battleClass),
            eq(rikishi.isYokozuna, true),
            ne(rikishi.id, challenger.id),
            surpassedSql,
          ),
        ),
      db
        .update(rikishi)
        .set({ isYokozuna: true, updatedAt: now })
        .where(and(eq(rikishi.id, challenger.id), surpassedSql)),
    );
  } else if (challenger.isYokozuna && challengerWon) {
    statements.push(
      db
        .update(yokozunaHistory)
        .set({ peakStreak: sql`MAX(${yokozunaHistory.peakStreak}, ${progression.nextBestStreak})` })
        .where(
          and(
            eq(yokozunaHistory.yokozunaRikishiId, challenger.id),
            isNull(yokozunaHistory.defeatedByMatchId),
          ),
        ),
    );
  }

  await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

  const saved = await getMatchById(db, matchId);
  if (!saved) {
    throw new SumoServiceError("連戦結果の保存確認に失敗しました", 500);
  }

  if (!challenger.isYokozuna && saved.east.isYokozuna) {
    await db
      .insert(yokozunaHistory)
      .values({
        id: `yh_${matchId}`,
        weightClass: battleClass,
        yokozunaRikishiId: challenger.id,
        yokozunaName: challenger.name,
        yokozunaAuthor: challenger.authorName,
        yokozunaStrokesJson: challenger.strokesJson,
        peakStreak: saved.east.bestStreak,
        crownedAt: now,
      })
      .onConflictDoNothing();
  }

  return saved;
}

export interface RunSparringBattleInput {
  readonly userId: string;
  readonly eastRikishiId: string;
  readonly westRikishiId: string;
  readonly seed?: number;
  readonly now?: Date;
}

/**
 * Runs a server-authoritative self-sparring bout between two rikishi owned by the same player.
 * Persists a shareable replay under `mode: "sparring"` without altering official records or ranks.
 */
export async function runSparringBattle(
  db: AppDatabase,
  input: RunSparringBattleInput,
): Promise<MatchDetailDto> {
  if (!input.userId) {
    throw new SumoServiceError("部屋内スパーリングには自分の力士が必要です", 403);
  }
  const now = input.now ?? new Date();
  const seed = input.seed ?? randomMatchSeed();

  const idsToFetch =
    input.eastRikishiId === input.westRikishiId
      ? [input.eastRikishiId]
      : [input.eastRikishiId, input.westRikishiId];
  const rows = await db
    .select()
    .from(rikishi)
    .where(
      and(
        inArray(rikishi.id, idsToFetch),
        eq(rikishi.userId, input.userId),
        eq(rikishi.isNpc, false),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const east = byId.get(input.eastRikishiId);
  const west = byId.get(input.westRikishiId);
  if (!east || !west) {
    throw new SumoServiceError("自分が所有する力士のみスパーリングできます", 403);
  }

  const sim = simulateSumoMatch({
    eastStrokes: parseStoredStrokes(east.strokesJson),
    eastInkPercent: east.inkAmount / 10,
    westStrokes: parseStoredStrokes(west.strokesJson),
    westInkPercent: west.inkAmount / 10,
    seed,
  });

  const matchId = generateId("mt");
  const battleClass = isWeightClass(east.weightClass) ? east.weightClass : "mid";

  await db.insert(matches).values({
    id: matchId,
    mode: "sparring",
    weightClass: battleClass,
    challengerId: east.id,
    defenderId: west.id,
    challengerUserId: input.userId,
    defenderUserId: input.userId,
    winnerSide: sim.winnerSide,
    kimarite: sim.kimarite,
    durationMs: sim.durationMs,
    seed,
    isKinboshi: false,
    replayJson: JSON.stringify(sim.replay),
    createdAt: now,
  });

  const saved = await getMatchById(db, matchId);
  if (!saved) {
    throw new SumoServiceError("スパーリング結果の保存確認に失敗しました", 500);
  }
  return saved;
}

function toDefenseLogEntries(
  matchRows: readonly MatchLogRow[],
  rikishiById: ReadonlyMap<string, RikishiRow>,
): DefenseLogEntryDto[] {
  return matchRows.map((m) => {
    const def = rikishiById.get(m.defenderId);
    const ch = rikishiById.get(m.challengerId);
    return {
      matchId: m.id,
      defenderRikishiId: m.defenderId,
      defenderName: def?.name ?? "力士",
      challengerName: ch?.name ?? "挑戦者",
      challengerAuthor: ch?.authorName ?? "名無しの親方",
      defendedWon: m.winnerSide === "west",
      kimarite: m.kimarite as Kimarite,
      isKinboshi: m.isKinboshi,
      createdAtMs: m.createdAt.getTime(),
    };
  });
}

function toPlayerBattleLogEntries(
  matchRows: readonly MatchLogRow[],
  rikishiById: ReadonlyMap<string, RikishiRow>,
): PlayerBattleLogEntryDto[] {
  return matchRows.map((m) => {
    const east = rikishiById.get(m.challengerId);
    const west = rikishiById.get(m.defenderId);
    return {
      matchId: m.id,
      mode: m.mode as MatchMode,
      weightClass: isWeightClass(m.weightClass) ? m.weightClass : "mid",
      eastName: east?.name ?? "東の力士",
      westName: west?.name ?? "西の力士",
      won: m.winnerSide === "east",
      kimarite: m.kimarite as Kimarite,
      isKinboshi: m.isKinboshi,
      durationMs: m.durationMs,
      createdAtMs: m.createdAt.getTime(),
    };
  });
}

export function createEmptyMyBeya(
  googleLinkEnabled: boolean,
  nowMs: number = Date.now(),
): MyBeyaDto {
  return {
    authenticated: false,
    isAnonymous: true,
    googleLinkEnabled,
    unreadDefenses: 0,
    totalDefenseWins: 0,
    totalDefenseLosses: 0,
    myRikishi: [],
    defenseLogs: [],
    earnedKinboshi: [],
    recentBattles: [],
    kimariteDex: [],
    dailyChallenge: evaluateDailyChallenge(nowMs, []),
  };
}

export async function getMyBeya(
  db: AppDatabase,
  options: {
    readonly userId: string | null;
    readonly isAnonymous: boolean;
    readonly googleLinkEnabled: boolean;
    readonly nowMs?: number;
  },
): Promise<MyBeyaDto> {
  const nowMs = options.nowMs ?? Date.now();
  if (!options.userId) {
    return createEmptyMyBeya(options.googleLinkEnabled, nowMs);
  }

  const jstDayStartMs = getJstDayStartUtcMs(nowMs);
  const jstDayStart = new Date(jstDayStartMs);
  const jstNextDayStart = new Date(jstDayStartMs + JST_DAY_MS);

  const [
    myRows,
    aggRows,
    defMatchRows,
    kinboshiMatchRows,
    recentBattleRows,
    wonKimariteRows,
    todayMatchRows,
  ] = await Promise.all([
    db
      .select()
      .from(rikishi)
      .where(eq(rikishi.userId, options.userId))
      .orderBy(desc(rikishi.createdAt))
      .limit(20),
    db
      .select({
        unreadDefenses: sql<number>`coalesce(sum(${rikishi.unreadDefenses}), 0)`,
        totalDefenseWins: sql<number>`coalesce(sum(${rikishi.defenseWins}), 0)`,
        totalDefenseLosses: sql<number>`coalesce(sum(${rikishi.defenseLosses}), 0)`,
      })
      .from(rikishi)
      .where(eq(rikishi.userId, options.userId)),
    db
      .select(MATCH_LOG_COLUMNS)
      .from(matches)
      .where(and(eq(matches.defenderUserId, options.userId), ne(matches.mode, "sparring")))
      .orderBy(desc(matches.createdAt))
      .limit(20),
    db
      .select(MATCH_LOG_COLUMNS)
      .from(matches)
      .where(and(eq(matches.challengerUserId, options.userId), eq(matches.isKinboshi, true)))
      .orderBy(desc(matches.createdAt))
      .limit(20),
    db
      .select(MATCH_LOG_COLUMNS)
      .from(matches)
      .where(eq(matches.challengerUserId, options.userId))
      .orderBy(desc(matches.createdAt))
      .limit(20),
    db
      .selectDistinct({ kimarite: matches.kimarite })
      .from(matches)
      .where(
        and(
          ne(matches.mode, "sparring"),
          or(
            and(eq(matches.challengerUserId, options.userId), eq(matches.winnerSide, "east")),
            and(eq(matches.defenderUserId, options.userId), eq(matches.winnerSide, "west")),
          ),
        ),
      ),
    db
      .select({
        mode: matches.mode,
        weightClass: matches.weightClass,
        winnerSide: matches.winnerSide,
        durationMs: matches.durationMs,
        challengerId: matches.challengerId,
      })
      .from(matches)
      .where(
        and(
          eq(matches.challengerUserId, options.userId),
          ne(matches.mode, "sparring"),
          eq(matches.winnerSide, "east"),
          gte(matches.createdAt, jstDayStart),
          lt(matches.createdAt, jstNextDayStart),
        ),
      )
      .orderBy(desc(matches.createdAt))
      .limit(50),
  ]);

  const relatedIds = new Set<string>();
  for (const m of [...defMatchRows, ...kinboshiMatchRows, ...recentBattleRows]) {
    relatedIds.add(m.challengerId);
    relatedIds.add(m.defenderId);
  }
  for (const m of todayMatchRows) {
    relatedIds.add(m.challengerId);
  }
  const rikishiById = new Map<string, RikishiRow>();
  for (const r of myRows) {
    rikishiById.set(r.id, r);
  }
  const missingIds = Array.from(relatedIds).filter((id) => !rikishiById.has(id));
  for (let i = 0; i < missingIds.length; i += IN_ARRAY_CHUNK_SIZE) {
    const chunk = missingIds.slice(i, i + IN_ARRAY_CHUNK_SIZE);
    const fetched = await db.select().from(rikishi).where(inArray(rikishi.id, chunk));
    for (const r of fetched) {
      rikishiById.set(r.id, r);
    }
  }

  const kimariteDex = wonKimariteRows
    .map((r) => r.kimarite)
    .filter((k): k is Kimarite => isKimarite(k));

  const dailyChallenge = evaluateDailyChallenge(
    nowMs,
    todayMatchRows.map((m) => {
      const fighter = rikishiById.get(m.challengerId);
      return {
        mode: m.mode as MatchMode,
        weightClass: isWeightClass(m.weightClass) ? m.weightClass : "mid",
        won: m.winnerSide === "east",
        durationMs: m.durationMs,
        eastStrokes: fighter ? parseStoredStrokes(fighter.strokesJson) : [],
        eastBestStreak: fighter?.bestStreak ?? 0,
      };
    }),
  );

  const agg = aggRows[0];
  return {
    authenticated: true,
    isAnonymous: options.isAnonymous,
    googleLinkEnabled: options.googleLinkEnabled,
    unreadDefenses: Number(agg?.unreadDefenses ?? 0),
    totalDefenseWins: Number(agg?.totalDefenseWins ?? 0),
    totalDefenseLosses: Number(agg?.totalDefenseLosses ?? 0),
    myRikishi: myRows.map(toRikishiDto),
    defenseLogs: toDefenseLogEntries(defMatchRows, rikishiById),
    earnedKinboshi: toDefenseLogEntries(kinboshiMatchRows, rikishiById),
    recentBattles: toPlayerBattleLogEntries(recentBattleRows, rikishiById),
    kimariteDex,
    dailyChallenge,
  };
}

export async function markMyDefensesRead(db: AppDatabase, userId: string): Promise<void> {
  await db
    .update(rikishi)
    .set({ unreadDefenses: 0 })
    .where(and(eq(rikishi.userId, userId), ne(rikishi.unreadDefenses, 0)));
}
