import { describe, expect, test } from "bun:test";
import { getAuthTables } from "better-auth/db";
import { anonymous } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { createTestSqliteD1 } from "../../tests/helpers/sqliteD1";
import { createAuth, mergeAnonymousSumoData } from "./auth";
import { authSchema, createAppDatabase } from "./db";
import { matches, rikishi } from "./db/schema/sumo";

describe("server/auth and D1 migrations", () => {
  test("committed Drizzle schema matches Better Auth anonymous() tables and supports anonymous sign-in", async () => {
    const { d1, sqlite, close } = createTestSqliteD1();
    try {
      const authTables = getAuthTables({ plugins: [anonymous()] });
      const drizzleTables = new Map<string, Record<string, unknown>>([
        ["user", authSchema.user as unknown as Record<string, unknown>],
        ["session", authSchema.session as unknown as Record<string, unknown>],
        ["account", authSchema.account as unknown as Record<string, unknown>],
        ["verification", authSchema.verification as unknown as Record<string, unknown>],
      ]);
      for (const table of Object.values(authTables)) {
        const columns = sqlite
          .query<{ name: string }, []>(`PRAGMA table_info("${table.modelName}")`)
          .all()
          .map((c) => c.name);
        expect(columns.length).toBeGreaterThan(0);
        const drizzleTable = drizzleTables.get(table.modelName);
        expect(drizzleTable).toBeDefined();
        for (const fieldKey of Object.keys(table.fields)) {
          expect(drizzleTable && fieldKey in drizzleTable).toBe(true);
        }
      }

      const auth = createAuth({
        db: d1,
        secret: "a".repeat(32),
        baseURL: "http://127.0.0.1:8788",
        includeNextCookiesPlugin: false,
      });

      const anon = await auth.api.signInAnonymous({ headers: new Headers() });
      expect(anon?.user?.id).toBeTruthy();
      expect(anon?.user?.isAnonymous).toBe(true);
    } finally {
      close();
    }
  });

  test("mergeAnonymousSumoData transfers rikishi and match ownership atomically", async () => {
    const { d1, close } = createTestSqliteD1();
    try {
      const db = createAppDatabase(d1);
      const now = new Date();

      await db.insert(rikishi).values([
        {
          id: "rikishi_anon_1",
          userId: "user_anon",
          name: "らくがき山",
          authorName: "匿名",
          weightClass: "mid",
          inkAmount: 420,
          strokesJson: "[]",
          massScore: 50,
          stabilityScore: 60,
          agilityScore: 55,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "rikishi_npc_1",
          userId: null,
          name: "どすこい猫山",
          authorName: "公式",
          weightClass: "mid",
          inkAmount: 450,
          strokesJson: "[]",
          massScore: 60,
          stabilityScore: 70,
          agilityScore: 50,
          isNpc: true,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      await db.insert(matches).values({
        id: "match_1",
        mode: "streak",
        weightClass: "mid",
        challengerId: "rikishi_anon_1",
        defenderId: "rikishi_npc_1",
        challengerUserId: "user_anon",
        defenderUserId: null,
        winnerSide: "east",
        kimarite: "押し出し",
        durationMs: 8200,
        seed: 12345,
        replayJson: "[]",
        createdAt: now,
      });

      await mergeAnonymousSumoData(db, "user_anon", "user_google");

      const updatedRikishi = await db
        .select()
        .from(rikishi)
        .where(eq(rikishi.id, "rikishi_anon_1"));
      expect(updatedRikishi[0]?.userId).toBe("user_google");

      const updatedMatch = await db.select().from(matches).where(eq(matches.id, "match_1"));
      expect(updatedMatch[0]?.challengerUserId).toBe("user_google");
    } finally {
      close();
    }
  });
});
