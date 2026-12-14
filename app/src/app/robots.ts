import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { buildPublicUrl, DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const [env, headerStore] = await Promise.all([getServerRuntimeEnv(), headers()]);
  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/banzuke", "/draw", "/c/", "/og/", "/og-home.png"],
        disallow: ["/api/", "/my-beya"],
      },
    ],
    sitemap: buildPublicUrl("/sitemap.xml", origin),
  };
}
