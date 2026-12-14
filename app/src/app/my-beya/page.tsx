import { headers } from "next/headers";
import { SumoShell } from "@/components/SumoShell";
import { MyBeyaPanel } from "@/features/beya/MyBeyaPanel";
import { DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import type { MyBeyaDto } from "@/lib/types";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { getMyBeya } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export default async function MyBeyaPage() {
  const [env, headerStore] = await Promise.all([getServerRuntimeEnv(), headers()]);
  const origin =
    env.betterAuthUrl ?? resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const lookup = await getActiveSessionFromHeaders(headerStore);

  let beya: MyBeyaDto = {
    authenticated: false,
    isAnonymous: true,
    googleLinkEnabled: lookup.googleLinkEnabled,
    unreadDefenses: 0,
    totalDefenseWins: 0,
    totalDefenseLosses: 0,
    myRikishi: [],
    defenseLogs: [],
    earnedKinboshi: [],
  };

  if (lookup.session) {
    beya = await getMyBeya(lookup.session.db, {
      userId: lookup.session.userId,
      isAnonymous: lookup.session.isAnonymous,
      googleLinkEnabled: lookup.session.googleLinkEnabled,
    });
  }

  return (
    <SumoShell>
      <MyBeyaPanel initialData={beya} siteOrigin={origin} lookupFailed={lookup.lookupFailed} />
    </SumoShell>
  );
}
