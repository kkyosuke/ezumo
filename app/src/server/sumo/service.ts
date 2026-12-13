import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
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
  RikishiPublicDto,
  WeightClass,
} from "@/lib/types";
import type { AppDatabase } from "../db";
import { matches, rikishi, yokozunaHistory } from "../db/schema/sumo";
import { randomHexBytes } from "../env";
import { simulateSumoMatch } from "./engine";
import { computeWinRate, evaluateMatchProgression } from "./rules";

type RikishiRow = typeof rikishi.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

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
  const parsed = JSON.parse(raw) as MatchReplayData;
  return parsed;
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

export async function getBanzukeSummary(db: AppDatabase): Promise<BanzukeSummaryDto> {
  await ensureNpcSeeded(db);

  const [allRikishi, hallRows, matchCountRows] = await Promise.all([
    db
      .select()
      .from(rikishi)
      .orderBy(desc(rikishi.isYokozuna), desc(rikishi.bestStreak), desc(rikishi.wins))
      .limit(90),
    db
      .select()
      .from(yokozunaHistory)
      .where(isNotNull(yokozunaHistory.defeatedByMatchId))
      .orderBy(desc(yokozunaHistory.defeatedAt))
      .limit(20),
    db.select({ count: sql<number>`count(*)` }).from(matches),
  ]);

  const grouped: Record<WeightClass, RikishiPublicDto[]> = {
    light: [],
    mid: [],
    heavy: [],
  };
  for (const row of allRikishi) {
    const dto = toRikishiDto(row);
    if (grouped[dto.weightClass].length < 15) {
      grouped[dto.weightClass].push(dto);
    }
  }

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
      light: { yokozuna: pickYokozuna(grouped.light), rankings: grouped.light },
      mid: { yokozuna: pickYokozuna(grouped.mid), rankings: grouped.mid },
      heavy: { yokozuna: pickYokozuna(grouped.heavy), rankings: grouped.heavy },
    },
    kinboshiHall,
    totalMatches: Number(matchCountRows[0]?.count ?? 0),
  };
}

export async function getRikishiById(
  db: AppDatabase,
  id: string,
): Promise<RikishiPublicDto | null> {
  await ensureNpcSeeded(db);
  const rows = await db.select().from(rikishi).where(eq(rikishi.id, id)).limit(1);
  return rows[0] ? toRikishiDto(rows[0]) : null;
}

export async function getMatchById(
  db: AppDatabase,
  matchId: string,
): Promise<MatchDetailDto | null> {
  await ensureNpcSeeded(db);
  const matchRows = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  const row = matchRows[0];
  if (!row) {
    return null;
  }
  const [eastRows, westRows] = await Promise.all([
    db.select().from(rikishi).where(eq(rikishi.id, row.challengerId)).limit(1),
    db.select().from(rikishi).where(eq(rikishi.id, row.defenderId)).limit(1),
  ]);
  if (!eastRows[0] || !westRows[0]) {
    return null;
  }
  return {
    id: row.id,
    mode: row.mode as MatchMode,
    weightClass: isWeightClass(row.weightClass) ? row.weightClass : "mid",
    east: toRikishiDto(eastRows[0]),
    west: toRikishiDto(westRows[0]),
    winnerSide: row.winnerSide as MatchSide,
    kimarite: row.kimarite as Kimarite,
    durationMs: row.durationMs,
    seed: row.seed,
    isKinboshi: row.isKinboshi,
    replay: parseReplayJson(row.replayJson),
    createdAtMs: row.createdAt.getTime(),
  };
}

async function resolveDefender(options: {
  readonly db: AppDatabase;
  readonly mode: MatchMode;
  readonly weightClass: WeightClass;
  readonly challengerId: string;
  readonly challengerUserId: string | null;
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

  const candidates = await db
    .select()
    .from(rikishi)
    .where(and(eq(rikishi.weightClass, weightClass), ne(rikishi.id, challengerId)))
    .orderBy(desc(rikishi.updatedAt))
    .limit(30);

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
  const finalPool = pool.length > 0 ? pool : candidates;
  return finalPool[Math.abs(options.seed) % finalPool.length]!;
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
  const wasUndefeatedYokozuna = defender.isYokozuna && defender.firstDefeatedByMatchId === null;
  const isKinboshi = challengerWon && wasUndefeatedYokozuna;
  const matchId = generateId("mt");
  const replayJson = JSON.stringify(sim.replay);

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
    currentStreak: challengerWon ? 1 : 0,
    bestStreak: challengerWon ? 1 : 0,
    defenseWins: 0,
    defenseLosses: 0,
    unreadDefenses: 0,
    isYokozuna: isKinboshi,
    kinboshiCount: isKinboshi ? 1 : 0,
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
    isKinboshi,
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
        unreadDefenses: defender.userId
          ? sql`${rikishi.unreadDefenses} + 1`
          : rikishi.unreadDefenses,
        isYokozuna: isKinboshi ? false : defender.isYokozuna,
        updatedAt: now,
      })
      .where(eq(rikishi.id, defender.id)),
  ];

  if (isKinboshi) {
    // First-come CAS: only stamps firstDefeatedBy* when still undefeated
    statements.push(
      db
        .update(rikishi)
        .set({
          firstDefeatedByMatchId: matchId,
          firstDefeatedByRikishiId: challengerId,
          firstDefeatedByName: name,
          firstDefeatedByAuthor: authorName,
          firstDefeatedByStrokesJson: strokesJson,
        })
        .where(and(eq(rikishi.id, defender.id), isNull(rikishi.firstDefeatedByMatchId))),
      db
        .update(yokozunaHistory)
        .set({
          defeatedByMatchId: matchId,
          defeatedByRikishiId: challengerId,
          defeatedByName: name,
          defeatedByAuthor: authorName,
          defeatedByStrokesJson: strokesJson,
          kimarite: sim.kimarite,
          defeatedAt: now,
        })
        .where(
          and(
            eq(yokozunaHistory.yokozunaRikishiId, defender.id),
            isNull(yokozunaHistory.defeatedByMatchId),
          ),
        ),
      db.insert(yokozunaHistory).values({
        id: generateId("yh"),
        weightClass: battleClass,
        yokozunaRikishiId: challengerId,
        yokozunaName: name,
        yokozunaAuthor: authorName,
        yokozunaStrokesJson: strokesJson,
        peakStreak: 1,
        crownedAt: now,
      }),
    );
  }

  await db.batch(statements as [(typeof statements)[0], ...typeof statements]);

  const saved = await getMatchById(db, matchId);
  if (!saved) {
    throw new SumoServiceError("取組結果の保存確認に失敗しました", 500);
  }
  return saved;
}

export interface NextStreakBattleInput {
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

  const battleClass = isWeightClass(challenger.weightClass) ? challenger.weightClass : "mid";
  const defender = await resolveDefender({
    db,
    mode: "streak",
    weightClass: battleClass,
    challengerId: challenger.id,
    challengerUserId: input.userId,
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
  const newCurrentStreak = progression.nextCurrentStreak;
  const newBestStreak = progression.nextBestStreak;
  const isKinboshi = progression.isKinboshi;
  const promotesToYokozuna = progression.promotesToYokozuna;

  const matchId = generateId("mt");
  const replayJson = JSON.stringify(sim.replay);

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
      isKinboshi,
      replayJson,
      createdAt: now,
    }),
    db
      .update(rikishi)
      .set({
        wins: challengerWon ? challenger.wins + 1 : challenger.wins,
        losses: challengerWon ? challenger.losses : challenger.losses + 1,
        currentStreak: newCurrentStreak,
        bestStreak: newBestStreak,
        isYokozuna: promotesToYokozuna ? true : challenger.isYokozuna,
        kinboshiCount: isKinboshi ? challenger.kinboshiCount + 1 : challenger.kinboshiCount,
        updatedAt: now,
      })
      .where(eq(rikishi.id, challenger.id)),
    db
      .update(rikishi)
      .set({
        wins: challengerWon ? rikishi.wins : sql`${rikishi.wins} + 1`,
        losses: challengerWon ? sql`${rikishi.losses} + 1` : rikishi.losses,
        defenseWins: challengerWon ? rikishi.defenseWins : sql`${rikishi.defenseWins} + 1`,
        defenseLosses: challengerWon ? sql`${rikishi.defenseLosses} + 1` : rikishi.defenseLosses,
        unreadDefenses: defender.userId
          ? sql`${rikishi.unreadDefenses} + 1`
          : rikishi.unreadDefenses,
        isYokozuna:
          promotesToYokozuna && defender.id === currentYoko?.id ? false : defender.isYokozuna,
        updatedAt: now,
      })
      .where(eq(rikishi.id, defender.id)),
  ];

  if (promotesToYokozuna && currentYoko && currentYoko.id !== defender.id) {
    statements.push(
      db
        .update(rikishi)
        .set({ isYokozuna: false, updatedAt: now })
        .where(eq(rikishi.id, currentYoko.id)),
    );
  }

  if (isKinboshi) {
    statements.push(
      db
        .update(rikishi)
        .set({
          firstDefeatedByMatchId: matchId,
          firstDefeatedByRikishiId: challenger.id,
          firstDefeatedByName: challenger.name,
          firstDefeatedByAuthor: challenger.authorName,
          firstDefeatedByStrokesJson: challenger.strokesJson,
        })
        .where(and(eq(rikishi.id, defender.id), isNull(rikishi.firstDefeatedByMatchId))),
      db
        .update(yokozunaHistory)
        .set({
          defeatedByMatchId: matchId,
          defeatedByRikishiId: challenger.id,
          defeatedByName: challenger.name,
          defeatedByAuthor: challenger.authorName,
          defeatedByStrokesJson: challenger.strokesJson,
          kimarite: sim.kimarite,
          defeatedAt: now,
        })
        .where(
          and(
            eq(yokozunaHistory.yokozunaRikishiId, defender.id),
            isNull(yokozunaHistory.defeatedByMatchId),
          ),
        ),
    );
  }

  if (promotesToYokozuna) {
    statements.push(
      db.insert(yokozunaHistory).values({
        id: generateId("yh"),
        weightClass: battleClass,
        yokozunaRikishiId: challenger.id,
        yokozunaName: challenger.name,
        yokozunaAuthor: challenger.authorName,
        yokozunaStrokesJson: challenger.strokesJson,
        peakStreak: newBestStreak,
        crownedAt: now,
      }),
    );
  } else if (challenger.isYokozuna && challengerWon) {
    statements.push(
      db
        .update(yokozunaHistory)
        .set({ peakStreak: newBestStreak })
        .where(
          and(
            eq(yokozunaHistory.yokozunaRikishiId, challenger.id),
            isNull(yokozunaHistory.defeatedByMatchId),
          ),
        ),
    );
  }

  await db.batch(statements as [(typeof statements)[0], ...typeof statements]);

  const saved = await getMatchById(db, matchId);
  if (!saved) {
    throw new SumoServiceError("連戦結果の保存確認に失敗しました", 500);
  }
  return saved;
}

function toDefenseLogEntries(
  matchRows: readonly MatchRow[],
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

export async function getMyBeya(
  db: AppDatabase,
  options: {
    readonly userId: string | null;
    readonly isAnonymous: boolean;
    readonly googleLinkEnabled: boolean;
  },
): Promise<MyBeyaDto> {
  if (!options.userId) {
    return {
      authenticated: false,
      isAnonymous: true,
      googleLinkEnabled: options.googleLinkEnabled,
      unreadDefenses: 0,
      totalDefenseWins: 0,
      totalDefenseLosses: 0,
      myRikishi: [],
      defenseLogs: [],
      earnedKinboshi: [],
    };
  }

  const [myRows, defMatchRows, kinboshiMatchRows] = await Promise.all([
    db
      .select()
      .from(rikishi)
      .where(eq(rikishi.userId, options.userId))
      .orderBy(desc(rikishi.createdAt))
      .limit(20),
    db
      .select()
      .from(matches)
      .where(eq(matches.defenderUserId, options.userId))
      .orderBy(desc(matches.createdAt))
      .limit(20),
    db
      .select()
      .from(matches)
      .where(and(eq(matches.challengerUserId, options.userId), eq(matches.isKinboshi, true)))
      .orderBy(desc(matches.createdAt))
      .limit(20),
  ]);

  const relatedIds = new Set<string>();
  for (const m of [...defMatchRows, ...kinboshiMatchRows]) {
    relatedIds.add(m.challengerId);
    relatedIds.add(m.defenderId);
  }
  const rikishiById = new Map<string, RikishiRow>();
  for (const r of myRows) {
    rikishiById.set(r.id, r);
  }
  const missingIds = Array.from(relatedIds).filter((id) => !rikishiById.has(id));
  if (missingIds.length > 0) {
    const fetched = await db.select().from(rikishi).where(inArray(rikishi.id, missingIds));
    for (const r of fetched) {
      rikishiById.set(r.id, r);
    }
  }

  const unreadDefenses = myRows.reduce((sum, r) => sum + r.unreadDefenses, 0);
  const totalDefenseWins = myRows.reduce((sum, r) => sum + r.defenseWins, 0);
  const totalDefenseLosses = myRows.reduce((sum, r) => sum + r.defenseLosses, 0);

  return {
    authenticated: true,
    isAnonymous: options.isAnonymous,
    googleLinkEnabled: options.googleLinkEnabled,
    unreadDefenses,
    totalDefenseWins,
    totalDefenseLosses,
    myRikishi: myRows.map(toRikishiDto),
    defenseLogs: toDefenseLogEntries(defMatchRows, rikishiById),
    earnedKinboshi: toDefenseLogEntries(kinboshiMatchRows, rikishiById),
  };
}

export async function markMyDefensesRead(db: AppDatabase, userId: string): Promise<void> {
  await db
    .update(rikishi)
    .set({ unreadDefenses: 0 })
    .where(and(eq(rikishi.userId, userId), ne(rikishi.unreadDefenses, 0)));
}
