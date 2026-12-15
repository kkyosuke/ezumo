import { headers } from "next/headers";
import { enterAndBattleAction } from "@/app/actions";
import { SumoShell } from "@/components/SumoShell";
import { DrawStudio } from "@/features/draw/DrawStudio";
import { isWeightClass } from "@/lib/inkPhysics";
import { buildRevengeShikona, generateRandomShikona } from "@/lib/shikona";
import { DEFAULT_LOCAL_SITE_ORIGIN } from "@/lib/siteUrl";
import type { MatchMode, RikishiPublicDto, WeightClass } from "@/lib/types";
import { issuePageActionToken } from "@/server/actionToken";
import { getActiveSessionFromHeaders } from "@/server/auth";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { resolveRequestOriginFromHeaders } from "@/server/requestOrigin";
import {
  getCurrentYokozunaByClass,
  getOwnedRikishiById,
  getRikishiById,
} from "@/server/sumo/service";

export const dynamic = "force-dynamic";

const SAFE_RIKISHI_ID = /^[a-zA-Z0-9_-]{1,64}$/;

function resolveMode(raw: string | undefined): MatchMode {
  if (raw === "yokozuna" || raw === "challenge") {
    return raw;
  }
  return "streak";
}

export default async function DrawPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly mode?: string;
    readonly class?: string;
    readonly target?: string;
    readonly base?: string;
  }>;
}) {
  const [params, headerStore, env] = await Promise.all([
    searchParams,
    headers(),
    getServerRuntimeEnv(),
  ]);
  const mode = resolveMode(params.mode);
  const requestedClass: WeightClass | null = isWeightClass(params.class) ? params.class : null;
  const origin = resolveRequestOriginFromHeaders(headerStore) ?? DEFAULT_LOCAL_SITE_ORIGIN;

  const pageTokenPromise = issuePageActionToken({
    scope: "draw",
    pagePath: "/draw",
    origin,
  });

  let effectiveClass: WeightClass | null = requestedClass;
  let effectiveMode: MatchMode = mode;

  const db = env.db ? createAppDatabase(env.db) : null;

  const targetOpponentPromise: Promise<RikishiPublicDto | null> = (() => {
    if (!db) {
      return Promise.resolve(null);
    }
    if (mode === "challenge" && params.target && SAFE_RIKISHI_ID.test(params.target)) {
      return getRikishiById(db, params.target);
    }
    if (mode === "yokozuna") {
      const cls: WeightClass = requestedClass ?? "mid";
      effectiveClass = cls;
      return getCurrentYokozunaByClass(db, cls);
    }
    return Promise.resolve(null);
  })();

  // Load prior strokes ONLY when the viewer's verified Better Auth session owns the base rikishi
  const baseRikishiPromise: Promise<RikishiPublicDto | null> = (async () => {
    if (!db || !params.base || !SAFE_RIKISHI_ID.test(params.base)) {
      return null;
    }
    const sessionLookup = await getActiveSessionFromHeaders(headerStore);
    const viewerUserId = sessionLookup.session?.userId ?? null;
    if (!viewerUserId) {
      return null;
    }
    return getOwnedRikishiById(db, params.base, viewerUserId);
  })();

  const [pageToken, targetOpponent, baseRikishi] = await Promise.all([
    pageTokenPromise,
    targetOpponentPromise,
    baseRikishiPromise,
  ]);

  if (mode === "challenge" && targetOpponent) {
    effectiveClass = targetOpponent.weightClass;
  }

  if (effectiveMode === "challenge" && !targetOpponent) {
    effectiveMode = "streak";
    effectiveClass = null;
  }

  const studioKey = `${effectiveMode}:${effectiveClass ?? "auto"}:${targetOpponent?.id ?? ""}:${baseRikishi?.id ?? "blank"}`;

  return (
    <SumoShell>
      <DrawStudio
        key={studioKey}
        pageToken={pageToken}
        mode={effectiveMode}
        targetWeightClass={effectiveClass}
        targetOpponent={targetOpponent}
        initialShikona={
          baseRikishi ? buildRevengeShikona(baseRikishi.name) : generateRandomShikona()
        }
        initialStrokes={baseRikishi?.strokes}
        baseRikishiName={baseRikishi?.name ?? null}
        onEnterBattle={enterAndBattleAction}
      />
    </SumoShell>
  );
}
