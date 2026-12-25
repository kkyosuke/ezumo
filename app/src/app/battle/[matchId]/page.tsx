import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { nextStreakMatchAction } from "@/app/actions";
import { SumoShell } from "@/components/SumoShell";
import { BattleArena } from "@/features/battle/BattleArena";
import { BRAND_NAME, formatBrandPageTitle } from "@/lib/brand";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { OG_HEIGHT, OG_WIDTH } from "@/lib/ogRaster";
import { buildMatchOgImageUrl, buildMatchUrl, DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import { issuePageActionToken } from "@/server/actionToken";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getMatchById, getMatchViewContext } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

const SAFE_MATCH_ID = /^[a-zA-Z0-9_-]{1,64}$/;

const loadBattleMatchPublic = cache(async (matchId: string) => {
  const env = await getServerRuntimeEnv();
  if (!env.db) {
    return null;
  }
  return getMatchById(createAppDatabase(env.db), matchId);
});

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly matchId: string }>;
}): Promise<Metadata> {
  const { matchId } = await params;
  if (!SAFE_MATCH_ID.test(matchId)) {
    return { title: "取組が見つかりません" };
  }
  const [env, headerStore, match] = await Promise.all([
    getServerRuntimeEnv(),
    headers(),
    loadBattleMatchPublic(matchId),
  ]);
  if (!env.db) {
    return { title: "取組リプレイ" };
  }
  if (!match) {
    return { title: "取組が見つかりません" };
  }

  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const classLabel = WEIGHT_CLASS_META[match.weightClass].label;
  const sec = (match.durationMs / 1000).toFixed(1);
  const winnerName = match.winnerSide === "east" ? match.east.name : match.west.name;
  const title = match.isKinboshi
    ? `★金星！${match.east.name} vs ${match.west.name}`
    : `${match.east.name} vs ${match.west.name}（${match.kimarite}）`;
  const description = `【${classLabel}】手描き力士「${match.east.name}」対「${match.west.name}」は${sec}秒の「${match.kimarite}」で「${winnerName}」の勝利！60fpsリプレイ観戦＆1タップ挑戦。`;
  const url = buildMatchUrl(match.id, origin);
  const ogImageUrl = buildMatchOgImageUrl(match.id, origin);
  const brandedTitle = formatBrandPageTitle(title);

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
          alt: `${match.east.name} 対 ${match.west.name} の取組リプレイ`,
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

export default async function BattlePage({
  params,
}: {
  readonly params: Promise<{ readonly matchId: string }>;
}) {
  const [{ matchId }, env, headerStore] = await Promise.all([
    params,
    getServerRuntimeEnv(),
    headers(),
  ]);
  if (!SAFE_MATCH_ID.test(matchId) || !env.db) {
    notFound();
  }

  const origin = resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const sessionLookup = await getActiveSessionFromHeaders(headerStore);
  const viewerUserId = sessionLookup.session?.userId ?? null;

  const resolvedView = viewerUserId
    ? await getMatchViewContext(createAppDatabase(env.db), matchId, viewerUserId)
    : await loadBattleMatchPublic(matchId).then((match) =>
        match ? { match, canContinueStreak: false, canRedrawEast: false } : null,
      );

  if (!resolvedView) {
    notFound();
  }

  const pageToken = resolvedView.canContinueStreak
    ? await issuePageActionToken({
        scope: "battle",
        pagePath: `/battle/${matchId}`,
        origin,
      })
    : "";

  return (
    <SumoShell>
      <BattleArena
        key={resolvedView.match.id}
        match={resolvedView.match}
        canContinueStreak={resolvedView.canContinueStreak}
        canRedrawEast={resolvedView.canRedrawEast}
        pageToken={pageToken}
        siteOrigin={origin}
        onNextStreak={nextStreakMatchAction}
      />
    </SumoShell>
  );
}
