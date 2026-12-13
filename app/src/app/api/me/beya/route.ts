import { NextResponse } from "next/server";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { COOKIE_API_HEADERS } from "@/server/http";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getMyBeya, markMyDefensesRead } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const lookup = await getActiveSessionFromHeaders(request.headers);
  if (lookup.lookupFailed) {
    return NextResponse.json(
      { error: "Session lookup failed" },
      { status: 503, headers: COOKIE_API_HEADERS },
    );
  }
  if (!lookup.session) {
    return NextResponse.json(
      {
        authenticated: false,
        isAnonymous: true,
        googleLinkEnabled: lookup.googleLinkEnabled,
        unreadDefenses: 0,
        totalDefenseWins: 0,
        totalDefenseLosses: 0,
        myRikishi: [],
        defenseLogs: [],
        earnedKinboshi: [],
      },
      { headers: COOKIE_API_HEADERS },
    );
  }
  const beya = await getMyBeya(lookup.session.db, {
    userId: lookup.session.userId,
    isAnonymous: lookup.session.isAnonymous,
    googleLinkEnabled: lookup.session.googleLinkEnabled,
  });
  return NextResponse.json(beya, { headers: COOKIE_API_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  const requestOrigin = resolveRequestOriginFromHeaders(request.headers);
  const rawOrigin = request.headers.get("origin")?.trim();
  if (!requestOrigin || !rawOrigin || rawOrigin !== requestOrigin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: COOKIE_API_HEADERS });
  }
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: COOKIE_API_HEADERS });
  }
  const secFetchMode = request.headers.get("sec-fetch-mode")?.trim().toLowerCase();
  if (secFetchMode && secFetchMode !== "cors" && secFetchMode !== "same-origin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: COOKIE_API_HEADERS });
  }

  const lookup = await getActiveSessionFromHeaders(request.headers);
  if (lookup.lookupFailed) {
    return NextResponse.json(
      { error: "Session lookup failed" },
      { status: 503, headers: COOKIE_API_HEADERS },
    );
  }
  if (lookup.session) {
    await markMyDefensesRead(lookup.session.db, lookup.session.userId);
  }
  return NextResponse.json({ ok: true }, { headers: COOKIE_API_HEADERS });
}
