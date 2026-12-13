import { NextResponse } from "next/server";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { NO_STORE_API_HEADERS } from "@/server/http";
import { getBanzukeSummary } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const env = await getServerRuntimeEnv();
  if (!env.db) {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503, headers: NO_STORE_API_HEADERS },
    );
  }
  const summary = await getBanzukeSummary(createAppDatabase(env.db));
  return NextResponse.json(summary, { headers: NO_STORE_API_HEADERS });
}
