import { headers } from "next/headers";
import { sparringMatchAction } from "@/app/actions";
import { SumoShell } from "@/components/SumoShell";
import { MyBeyaPanel } from "@/features/beya/MyBeyaPanel";
import { DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import { issuePageActionToken } from "@/server/actionToken";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import { createEmptyMyBeya, getMyBeya } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export default async function MyBeyaPage() {
  const [env, headerStore] = await Promise.all([getServerRuntimeEnv(), headers()]);
  const requestOrigin = resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;
  const siteOrigin = env.betterAuthUrl ?? requestOrigin;
  const lookup = await getActiveSessionFromHeaders(headerStore);

  let beya = createEmptyMyBeya(lookup.googleLinkEnabled);
  let pageToken = "";

  if (lookup.session) {
    const [loadedBeya, issuedToken] = await Promise.all([
      getMyBeya(lookup.session.db, {
        userId: lookup.session.userId,
        isAnonymous: lookup.session.isAnonymous,
        googleLinkEnabled: lookup.session.googleLinkEnabled,
      }),
      issuePageActionToken({
        scope: "my-beya",
        pagePath: "/my-beya",
        origin: requestOrigin,
      }),
    ]);
    beya = loadedBeya;
    pageToken = issuedToken;
  }

  return (
    <SumoShell>
      <MyBeyaPanel
        initialData={beya}
        siteOrigin={siteOrigin}
        pageToken={pageToken}
        onRunSparring={sparringMatchAction}
        lookupFailed={lookup.lookupFailed}
      />
    </SumoShell>
  );
}
