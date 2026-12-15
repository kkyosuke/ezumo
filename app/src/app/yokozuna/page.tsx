import type { Metadata } from "next";
import { SumoShell } from "@/components/SumoShell";
import { LobbyScreen } from "@/features/lobby/LobbyScreen";
import { BRAND_NAME } from "@/lib/brand";
import { isWeightClass } from "@/lib/inkPhysics";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { getBanzukeSummary } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `横綱に挑む | ${BRAND_NAME}`,
  description: "軽量級・中量級・ヘビー級の現横綱を確認し、全国先着1名の金星＆新横綱を狙おう。",
};

const EMPTY_SUMMARY: BanzukeSummaryDto = {
  byClass: {
    light: { yokozuna: null, rankings: [] },
    mid: { yokozuna: null, rankings: [] },
    heavy: { yokozuna: null, rankings: [] },
  },
  kinboshiHall: [],
  totalMatches: 0,
};

export default async function YokozunaPage({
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
