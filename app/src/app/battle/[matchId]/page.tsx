import Link from "next/link";
import { notFound } from "next/navigation";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SumoShell } from "@/components/SumoShell";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { getMatchById } from "@/server/sumo/service";
import styles from "./battle-preview.module.css";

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
  const match = await getMatchById(createAppDatabase(env.db), matchId);
  if (!match) {
    notFound();
  }

  const eastWon = match.winnerSide === "east";

  return (
    <SumoShell>
      <section className={styles.panel} aria-label="取組結果プレビュー">
        <div className={styles.banner}>
          <span className={styles.classBadge}>{WEIGHT_CLASS_META[match.weightClass].label}</span>
          <h1 className={styles.title} data-testid="battle-kimarite">
            {match.isKinboshi ? "★ 金星獲得！ " : ""}
            {eastWon ? "東（あなた）の勝ち！" : "西（相手）の勝ち！"}
          </h1>
          <p className={styles.kimarite}>
            決まり手：{match.kimarite}（{(match.durationMs / 1000).toFixed(1)}秒 /{" "}
            {match.replay.frames.length}フレーム）
          </p>
        </div>

        <div className={styles.fighters}>
          <div className={styles.fighter}>
            <RikishiPreview strokes={match.east.strokes} size={96} label={match.east.name} />
            <strong>東：{match.east.name}</strong>
          </div>
          <strong aria-hidden="true">VS</strong>
          <div className={styles.fighter}>
            <RikishiPreview
              strokes={match.west.strokes}
              size={96}
              label={match.west.name}
              mirrorX
            />
            <strong>西：{match.west.name}</strong>
          </div>
        </div>

        <div className={styles.actions}>
          <Link href="/draw?mode=streak" prefetch={false} className={styles.primaryBtn}>
            もう一度描く
          </Link>
          <Link href="/" prefetch={false} className={styles.secondaryBtn}>
            番付トップへ
          </Link>
        </div>
      </section>
    </SumoShell>
  );
}
