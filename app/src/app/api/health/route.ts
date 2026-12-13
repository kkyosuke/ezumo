import { NextResponse } from "next/server";
import { NO_STORE_API_HEADERS } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return NextResponse.json({ ok: true, service: "paper-sumo" }, { headers: NO_STORE_API_HEADERS });
}
