import type { Metadata } from "next";
import { headers } from "next/headers";
import { SumoShell } from "@/components/SumoShell";
import { BanzukeScreen } from "@/features/lobby/BanzukeScreen";
import { BRAND_NAME, formatBrandPageTitle } from "@/lib/brand";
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
  const title = "番付表・金星殿堂";
  const brandedTitle = formatBrandPageTitle(title);
  const description =
    "軽量級・中量級・ヘビー級の連勝横綱と、無敗横綱を撃破した金星の歴史をチェックして1タップ挑戦！";

  return {
    title,
    description,
    openGraph: {
      title: brandedTitle,
      description,
      url: buildPublicUrl("/banzuke", origin),
      type: "website",
      locale: "ja_JP",
      siteName: BRAND_NAME,
      images: [
        {
          url: ogImageUrl,
          width: OG_WIDTH,
          height: OG_HEIGHT,
          alt: `${BRAND_NAME} ${title}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: brandedTitle,
      description,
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

export default async function BanzukePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly class?: string }>;
}) {
  const [params, env] = await Promise.all([searchParams, getServerRuntimeEnv()]);
  const initialClass: WeightClass = isWeightClass(params.class) ? params.class : "mid";
  const summary = env.db ? await getBanzukeSummary(createAppDatabase(env.db)) : EMPTY_SUMMARY;

  return (
    <SumoShell>
      <BanzukeScreen summary={summary} initialClass={initialClass} />
    </SumoShell>
  );
}
