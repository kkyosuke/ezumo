import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { nextStreakMatchAction } from "@/app/actions";
import { SumoShell } from "@/components/SumoShell";
import { BattleArena } from "@/features/battle/BattleArena";
import { DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import { issuePageActionToken } from "@/server/actionToken";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getMatchViewContext } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export default async function BattlePage({
  params,
}: {
  readonly params: Promise<{ readonly matchId: string }>;
}) {
  const { matchId } = await params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(matchId)) {
    notFound();
  }
  const env = await getServerRuntimeEnv();
  if (!env.db) {
    notFound();
  }

  const headerStore = await headers();
  const origin = resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const sessionLookup = await getActiveSessionFromHeaders(headerStore);
  const viewerUserId = sessionLookup.session?.userId ?? null;

  const view = await getMatchViewContext(createAppDatabase(env.db), matchId, viewerUserId);
  if (!view) {
    notFound();
  }

  const pageToken = view.canContinueStreak
    ? await issuePageActionToken({
        scope: "battle",
        pagePath: `/battle/${matchId}`,
        origin,
      })
    : "";

  return (
    <SumoShell>
      <BattleArena
        key={view.match.id}
        match={view.match}
        canContinueStreak={view.canContinueStreak}
        canRedrawEast={view.canRedrawEast}
        pageToken={pageToken}
        siteOrigin={origin}
        onNextStreak={nextStreakMatchAction}
      />
    </SumoShell>
  );
}
