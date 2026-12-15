import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { buildPublicUrl, DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [env, headerStore] = await Promise.all([getServerRuntimeEnv(), headers()]);
  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;

  return [
    {
      url: buildPublicUrl("/", origin),
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: buildPublicUrl("/yokozuna", origin),
      changeFrequency: "hourly",
      priority: 0.95,
    },
    {
      url: buildPublicUrl("/banzuke", origin),
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: buildPublicUrl("/draw", origin),
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];
}
