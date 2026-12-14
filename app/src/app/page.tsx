import type { Metadata } from "next";
import { headers } from "next/headers";
import { SumoShell } from "@/components/SumoShell";
import { LobbyScreen } from "@/features/lobby/LobbyScreen";
import {
  BRAND_DESCRIPTION,
  BRAND_MANIFEST_NAME,
  BRAND_NAME,
  BRAND_TITLE_DEFAULT,
} from "@/lib/brand";
import { isWeightClass } from "@/lib/inkPhysics";
import { OG_HEIGHT, OG_WIDTH } from "@/lib/ogRaster";
import { buildHomeOgImageUrl, buildPublicUrl, DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getBanzukeSummary } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [env, headerStore] = await Promise.all([getServerRuntimeEnv(), headers()]);
  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const ogImageUrl = buildHomeOgImageUrl(origin);

  return {
    openGraph: {
      title: BRAND_TITLE_DEFAULT,
      description: BRAND_DESCRIPTION,
      url: buildPublicUrl("/", origin),
      type: "website",
      locale: "ja_JP",
      siteName: BRAND_NAME,
      images: [
        {
          url: ogImageUrl,
          width: OG_WIDTH,
          height: OG_HEIGHT,
          alt: BRAND_MANIFEST_NAME,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: BRAND_TITLE_DEFAULT,
      description: BRAND_DESCRIPTION,
      images: [ogImageUrl],
    },
  };
}

const EMPTY_SUMMARY: BanzukeSummaryDto = {
  byClass: {
    light: { yokozuna: null, rankings: [] },
    mid: { yokozuna: null, rankings: [] },
    heavy: { yokozuna: null, rankings: [] },
  },
  kinboshiHall: [],
  totalMatches: 0,
};

export default async function HomePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly class?: string }>;
}) {
  const params = await searchParams;
  const initialClass: WeightClass = isWeightClass(params.class) ? params.class : "mid";
  const env = await getServerRuntimeEnv();
  const summary = env.db ? await getBanzukeSummary(createAppDatabase(env.db)) : EMPTY_SUMMARY;

  return (
    <SumoShell>
      <LobbyScreen summary={summary} initialClass={initialClass} />
    </SumoShell>
  );
}
