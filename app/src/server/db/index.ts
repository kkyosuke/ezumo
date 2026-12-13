import type { D1Database } from "@cloudflare/workers-types";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { authSchema } from "./schema/auth";
import { sumoSchema } from "./schema/sumo";

export const appSchema = {
  ...authSchema,
  ...sumoSchema,
};

export type AppDatabase = DrizzleD1Database<typeof appSchema>;

export function createAppDatabase(d1: D1Database): AppDatabase {
  return drizzle(d1, { schema: appSchema });
}

export { authSchema, sumoSchema };
