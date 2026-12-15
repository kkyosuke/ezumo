import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SumoShell } from "@/components/SumoShell";
import { ChallengeLanding } from "@/features/challenge/ChallengeLanding";
import { BRAND_NAME, formatBrandPageTitle } from "@/lib/brand";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { OG_HEIGHT, OG_WIDTH } from "@/lib/ogRaster";
import {
  buildChallengeUrl,
  buildRikishiOgImageUrl,
  DEFAULT_LOCAL_SITE_ORIGIN,
} from "@/lib/siteUrl";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getRikishiById } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

const SAFE_RIKISHI_ID = /^[a-zA-Z0-9_-]{1,64}$/;

const loadChallengeRikishi = cache(async (rikishiId: string) => {
  const env = await getServerRuntimeEnv();
  if (!env.db) {
    return null;
  }
  return getRikishiById(createAppDatabase(env.db), rikishiId);
});

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly rikishiId: string }>;
}): Promise<Metadata> {
  const { rikishiId } = await params;
  if (!SAFE_RIKISHI_ID.test(rikishiId)) {
    return { title: "力士が見つかりません" };
  }
  const [env, headerStore, target] = await Promise.all([
    getServerRuntimeEnv(),
    headers(),
    loadChallengeRikishi(rikishiId),
  ]);
  if (!env.db) {
    return { title: "挑戦状" };
  }
  if (!target) {
    return { title: "力士が見つかりません" };
  }

  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const classLabel = WEIGHT_CLASS_META[target.weightClass].label;
  const title = `「${target.name}」に挑戦状！`;
  const description = `【${classLabel}】最大${target.bestStreak}連勝・勝率${target.winRate}%の手描き力士「${target.name}」に、指で描いた特攻イラストで1タップ勝負！`;
  const url = buildChallengeUrl(target.id, origin);
  const brandedTitle = formatBrandPageTitle(title);
  const ogImageUrl = buildRikishiOgImageUrl(target.id, origin);

  return {
    title,
    description,
    openGraph: {
      siteName: BRAND_NAME,
      title: brandedTitle,
      description,
      url,
      type: "website",
      locale: "ja_JP",
      images: [
        {
          url: ogImageUrl,
          width: OG_WIDTH,
          height: OG_HEIGHT,
          alt: `手描き力士「${target.name}」の挑戦状カード`,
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

export default async function ChallengePage({
  params,
}: {
  readonly params: Promise<{ readonly rikishiId: string }>;
}) {
  const { rikishiId } = await params;
  if (!SAFE_RIKISHI_ID.test(rikishiId)) {
    notFound();
  }
  const [env, headerStore, target] = await Promise.all([
    getServerRuntimeEnv(),
    headers(),
    loadChallengeRikishi(rikishiId),
  ]);
  if (!env.db || !target) {
    notFound();
  }

  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;

  return (
    <SumoShell>
      <ChallengeLanding rikishi={target} siteOrigin={origin} />
    </SumoShell>
  );
}
