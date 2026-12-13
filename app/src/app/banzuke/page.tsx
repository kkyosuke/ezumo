import { SumoShell } from "@/components/SumoShell";
import { BanzukeScreen } from "@/features/lobby/BanzukeScreen";
import { isWeightClass } from "@/lib/inkPhysics";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { getBanzukeSummary } from "@/server/sumo/service";

export const dynamic = "force-dynamic";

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
  const params = await searchParams;
  const initialClass: WeightClass = isWeightClass(params.class) ? params.class : "mid";
  const env = await getServerRuntimeEnv();
  const summary = env.db ? await getBanzukeSummary(createAppDatabase(env.db)) : EMPTY_SUMMARY;

  return (
    <SumoShell>
      <BanzukeScreen summary={summary} initialClass={initialClass} />
    </SumoShell>
  );
}
