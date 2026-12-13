import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const rikishi = sqliteTable(
  "rikishi",
  {
    id: text("id").primaryKey(),
    userId: text("user_id"),
    name: text("name").notNull(),
    authorName: text("author_name").notNull(),
    weightClass: text("weight_class").notNull(),
    inkAmount: integer("ink_amount").notNull(),
    strokesJson: text("strokes_json").notNull(),
    massScore: integer("mass_score").notNull(),
    stabilityScore: integer("stability_score").notNull(),
    agilityScore: integer("agility_score").notNull(),
    isNpc: integer("is_npc", { mode: "boolean" }).notNull().default(false),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    currentStreak: integer("current_streak").notNull().default(0),
    bestStreak: integer("best_streak").notNull().default(0),
    defenseWins: integer("defense_wins").notNull().default(0),
    defenseLosses: integer("defense_losses").notNull().default(0),
    unreadDefenses: integer("unread_defenses").notNull().default(0),
    isYokozuna: integer("is_yokozuna", { mode: "boolean" }).notNull().default(false),
    kinboshiCount: integer("kinboshi_count").notNull().default(0),
    firstDefeatedByMatchId: text("first_defeated_by_match_id"),
    firstDefeatedByRikishiId: text("first_defeated_by_rikishi_id"),
    firstDefeatedByName: text("first_defeated_by_name"),
    firstDefeatedByAuthor: text("first_defeated_by_author"),
    firstDefeatedByStrokesJson: text("first_defeated_by_strokes_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("rikishi_class_yokozuna_idx").on(table.weightClass, table.isYokozuna),
    index("rikishi_class_banzuke_idx").on(table.weightClass, table.bestStreak, table.wins),
    index("rikishi_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const matches = sqliteTable(
  "matches",
  {
    id: text("id").primaryKey(),
    mode: text("mode").notNull(),
    weightClass: text("weight_class").notNull(),
    challengerId: text("challenger_id")
      .notNull()
      .references(() => rikishi.id, { onDelete: "cascade" }),
    defenderId: text("defender_id")
      .notNull()
      .references(() => rikishi.id, { onDelete: "cascade" }),
    challengerUserId: text("challenger_user_id"),
    defenderUserId: text("defender_user_id"),
    winnerSide: text("winner_side").notNull(),
    kimarite: text("kimarite").notNull(),
    durationMs: integer("duration_ms").notNull(),
    seed: integer("seed").notNull(),
    isKinboshi: integer("is_kinboshi", { mode: "boolean" }).notNull().default(false),
    replayJson: text("replay_json").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("matches_challenger_id_idx").on(table.challengerId),
    index("matches_defender_id_idx").on(table.defenderId),
    index("matches_defender_user_created_idx").on(table.defenderUserId, table.createdAt),
    index("matches_challenger_user_created_idx").on(table.challengerUserId, table.createdAt),
    index("matches_kinboshi_created_idx").on(table.isKinboshi, table.createdAt),
  ],
);

export const yokozunaHistory = sqliteTable(
  "yokozuna_history",
  {
    id: text("id").primaryKey(),
    weightClass: text("weight_class").notNull(),
    yokozunaRikishiId: text("yokozuna_rikishi_id").notNull(),
    yokozunaName: text("yokozuna_name").notNull(),
    yokozunaAuthor: text("yokozuna_author").notNull(),
    yokozunaStrokesJson: text("yokozuna_strokes_json").notNull(),
    peakStreak: integer("peak_streak").notNull(),
    defeatedByMatchId: text("defeated_by_match_id"),
    defeatedByRikishiId: text("defeated_by_rikishi_id"),
    defeatedByName: text("defeated_by_name"),
    defeatedByAuthor: text("defeated_by_author"),
    defeatedByStrokesJson: text("defeated_by_strokes_json"),
    kimarite: text("kimarite"),
    crownedAt: integer("crowned_at", { mode: "timestamp_ms" }).notNull(),
    defeatedAt: integer("defeated_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("yokozuna_history_class_crowned_idx").on(table.weightClass, table.crownedAt)],
);

export const sumoSchema = {
  rikishi,
  matches,
  yokozunaHistory,
};
