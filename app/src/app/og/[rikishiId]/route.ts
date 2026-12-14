import { NextResponse } from "next/server";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { NO_STORE_API_HEADERS } from "@/server/http";
import { renderRikishiOgPng } from "@/server/ogImage";
import { getRikishiById } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

const SAFE_RIKISHI_ID = /^[a-zA-Z0-9_-]{1,64}$/;

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly rikishiId: string }> },
) {
  const { rikishiId } = await context.params;
  if (!SAFE_RIKISHI_ID.test(rikishiId)) {
    return NextResponse.json(
      { error: "Invalid rikishiId" },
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

  const target = await getRikishiById(createAppDatabase(env.db), rikishiId);
  if (!target) {
    return NextResponse.json(
      { error: "Rikishi not found" },
      { status: 404, headers: NO_STORE_API_HEADERS },
    );
  }

  const png = renderRikishiOgPng(target);
  return new NextResponse(new Uint8Array(png), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
