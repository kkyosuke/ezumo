import { NextResponse } from "next/server";
import { resolveAuthForRequest } from "@/server/auth";
import { decideAuthRoute } from "@/server/authRoutePolicy";
import { COOKIE_API_HEADERS, PRIVATE_NO_STORE_CACHE_CONTROL } from "@/server/http";

export const dynamic = "force-dynamic";

function applyNoStoreHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", PRIVATE_NO_STORE_CACHE_CONTROL);
  headers.set("X-Content-Type-Options", "nosniff");
  const existingVary = headers.get("Vary");
  if (!existingVary) {
    headers.set("Vary", "Cookie");
  } else {
    const tokens = existingVary
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .filter((part) => part.length > 0);
    if (!tokens.includes("cookie")) {
      headers.set("Vary", `${existingVary}, Cookie`);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleAuthRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const decision = decideAuthRoute(request.method, url.pathname);
  if (!decision.allowed) {
    return NextResponse.json(
      { error: decision.status === 405 ? "Method not allowed" : "Not available" },
      { status: decision.status, headers: COOKIE_API_HEADERS },
    );
  }

  const ctx = await resolveAuthForRequest(request.headers);
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication service unavailable" },
      { status: 503, headers: COOKIE_API_HEADERS },
    );
  }

  const response = await ctx.auth.handler(request);
  return applyNoStoreHeaders(response);
}

export async function GET(request: Request): Promise<Response> {
  return handleAuthRequest(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleAuthRequest(request);
}
