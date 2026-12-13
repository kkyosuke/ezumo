import { describe, expect, test } from "bun:test";
import { getAuthTables } from "better-auth/db";
import { anonymous } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { createTestSqliteD1 } from "../../tests/helpers/sqliteD1";
import { createAuth, getOrCreateAuth, mergeAnonymousSumoData } from "./auth";
import { authSchema, createAppDatabase } from "./db";
import { matches, rikishi } from "./db/schema/sumo";

function extractCookieHeader(setCookie: string | null): string {
  if (!setCookie) {
    return "";
  }
  return setCookie
    .split(/,(?=\s*[A-Za-z0-9_.-]+=)/)
    .map((part) => part.split(";")[0]?.trim() ?? "")
    .filter((pair) => pair.length > 0)
    .join("; ");
}

describe("server/auth and D1 migrations", () => {
  test("committed Drizzle schema matches Better Auth anonymous() tables and supports cookie session lifecycle", async () => {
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

      const signInRes1 = await auth.api.signInAnonymous({
        headers: new Headers(),
        asResponse: true,
      });
      const cookie1 = extractCookieHeader(signInRes1.headers.get("set-cookie"));
      expect(cookie1.length).toBeGreaterThan(0);

      const session1 = await auth.api.getSession({
        headers: new Headers({ cookie: cookie1 }),
      });
      expect(session1?.user?.id).toBeTruthy();
      expect(session1?.user?.isAnonymous).toBe(true);

      const signInRes2 = await auth.api.signInAnonymous({
        headers: new Headers(),
        asResponse: true,
      });
      const cookie2 = extractCookieHeader(signInRes2.headers.get("set-cookie"));
      const session2 = await auth.api.getSession({
        headers: new Headers({ cookie: cookie2 }),
      });
      expect(session2?.user?.id).toBeTruthy();
      expect(session2?.user?.id).not.toBe(session1?.user?.id);

      const tampered = await auth.api.getSession({
        headers: new Headers({ cookie: `${cookie1}tampered` }),
      });
      expect(tampered).toBeNull();

      await auth.api.signOut({
        headers: new Headers({ cookie: cookie1 }),
      });
      const afterSignOut = await auth.api.getSession({
        headers: new Headers({ cookie: cookie1 }),
      });
      expect(afterSignOut).toBeNull();

      const cachedA = getOrCreateAuth({
        db: d1,
        secret: "a".repeat(32),
        baseURL: "http://127.0.0.1:8788",
        includeNextCookiesPlugin: false,
      });
      const cachedB = getOrCreateAuth({
        db: d1,
        secret: "a".repeat(32),
        baseURL: "http://127.0.0.1:8788",
        includeNextCookiesPlugin: false,
      });
      expect(cachedA).toBe(cachedB);
    } finally {
      close();
    }
  });

  test("mergeAnonymousSumoData transfers rikishi, challengerUserId, and defenderUserId atomically", async () => {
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

      await db.insert(matches).values([
        {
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
        },
        {
          id: "match_2",
          mode: "streak",
          weightClass: "mid",
          challengerId: "rikishi_npc_1",
          defenderId: "rikishi_anon_1",
          challengerUserId: null,
          defenderUserId: "user_anon",
          winnerSide: "west",
          kimarite: "上手投げ",
          durationMs: 9100,
          seed: 67890,
          replayJson: "[]",
          createdAt: now,
        },
      ]);

      await mergeAnonymousSumoData(db, "user_anon", "user_google");

      const updatedRikishi = await db
        .select()
        .from(rikishi)
        .where(eq(rikishi.id, "rikishi_anon_1"));
      expect(updatedRikishi[0]?.userId).toBe("user_google");

      const updatedM1 = await db.select().from(matches).where(eq(matches.id, "match_1"));
      expect(updatedM1[0]?.challengerUserId).toBe("user_google");

      const updatedM2 = await db.select().from(matches).where(eq(matches.id, "match_2"));
      expect(updatedM2[0]?.defenderUserId).toBe("user_google");
    } finally {
      close();
    }
  });
});
