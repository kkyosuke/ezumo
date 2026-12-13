import { NextResponse } from "next/server";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { NO_STORE_API_HEADERS } from "@/server/http";
import { getMatchById } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly matchId: string }> },
): Promise<Response> {
  const { matchId } = await context.params;
  if (!matchId || matchId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(matchId)) {
    return NextResponse.json(
      { error: "Invalid matchId" },
      { status: 400, headers: NO_STORE_API_HEADERS },
    );
  }
  const env = await getServerRuntimeEnv();
  if (!env.db) {
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503, headers: NO_STORE_API_HEADERS },
    );
  }
  const match = await getMatchById(createAppDatabase(env.db), matchId);
  if (!match) {
    return NextResponse.json(
      { error: "Match not found" },
      { status: 404, headers: NO_STORE_API_HEADERS },
    );
  }
  return NextResponse.json(match, { headers: NO_STORE_API_HEADERS });
}
