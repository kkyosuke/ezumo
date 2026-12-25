import { NextResponse } from "next/server";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { NO_STORE_API_HEADERS } from "@/server/http";
import { renderMatchOgPng } from "@/server/ogImage";
import { getMatchById } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

const SAFE_MATCH_ID = /^[a-zA-Z0-9_-]{1,64}$/;

function parseMatchIdParam(raw: string): string | null {
  const stripped = raw.endsWith(".png") ? raw.slice(0, -4) : raw;
  return SAFE_MATCH_ID.test(stripped) ? stripped : null;
}

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly matchId: string }> },
) {
  const { matchId: rawParam } = await context.params;
  const matchId = parseMatchIdParam(rawParam);
  if (!matchId) {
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

  try {
    const match = await getMatchById(createAppDatabase(env.db), matchId);
    if (!match) {
      return NextResponse.json(
        { error: "Match not found" },
        { status: 404, headers: NO_STORE_API_HEADERS },
      );
    }

    const png = renderMatchOgPng(match);
    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to render match OGP image" },
      { status: 500, headers: NO_STORE_API_HEADERS },
    );
  }
}
