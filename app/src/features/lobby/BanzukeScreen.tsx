"use client";

import Link from "next/link";
import { useState } from "react";
import { RikishiPreview } from "@/components/RikishiPreview";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { useSumoBgm } from "@/lib/sumoBgm";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import styles from "./BanzukeScreen.module.css";

interface BanzukeScreenProps {
  readonly summary: BanzukeSummaryDto;
  readonly initialClass?: WeightClass;
}

const CLASSES: readonly WeightClass[] = ["light", "mid", "heavy"];
const NON_YOKOZUNA_RANKS = ["大関", "関脇", "小結"] as const;

function getRankTitle(index: number, isYokozuna: boolean, hasYokozunaAtTop: boolean): string {
  if (isYokozuna) {
    return "横綱";
  }
  const rankIdx = hasYokozunaAtTop ? Math.max(0, index - 1) : index;
  return NON_YOKOZUNA_RANKS[rankIdx] ?? `前頭${rankIdx - NON_YOKOZUNA_RANKS.length + 1}`;
}

export function BanzukeScreen({ summary, initialClass = "mid" }: BanzukeScreenProps) {
  useSumoBgm("lobby");
  const [view, setView] = useState<"rankings" | "kinboshi">("rankings");
  const [selectedClass, setSelectedClass] = useState<WeightClass>(initialClass);
  const rankings = summary.byClass[selectedClass].rankings;

  return (
    <section className={styles.root} aria-label="番付表・金星の殿堂">
      <div className={styles.topBar}>
        <Link href="/" prefetch={false} className={styles.backLink}>
          ← 戻る
        </Link>
        <h1 className={styles.heading}>番付表・金星の殿堂</h1>
        <Link
          href={`/draw?mode=yokozuna&class=${selectedClass}`}
          prefetch={false}
          className={styles.backLink}
        >
          描く
        </Link>
      </div>

      <div className={styles.modeTabs} role="tablist" aria-label="表示切替">
        <button
          type="button"
          role="tab"
          aria-selected={view === "rankings"}
          className={`${styles.tabBtn} ${view === "rankings" ? styles.tabBtnActive : ""}`}
          onClick={() => setView("rankings")}
        >
          連勝番付
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "kinboshi"}
          className={`${styles.tabBtn} ${view === "kinboshi" ? styles.tabBtnActive : ""}`}
          onClick={() => setView("kinboshi")}
        >
          金星の殿堂 ({summary.kinboshiHall.length})
        </button>
      </div>

      {view === "rankings" ? (
        <>
          <div className={styles.classTabs} role="tablist" aria-label="階級フィルタ">
            {CLASSES.map((wc) => {
              const active = wc === selectedClass;
              return (
                <button
                  key={wc}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ""}`}
                  onClick={() => setSelectedClass(wc)}
                >
                  {WEIGHT_CLASS_META[wc].label}
                </button>
              );
            })}
          </div>

          <div className={styles.list}>
            {rankings.map((entry, idx) => (
              <article
                key={entry.id}
                className={`${styles.rowCard} ${entry.isYokozuna ? styles.rowCardYoko : ""}`}
              >
                <div className={styles.thumbBox}>
                  <RikishiPreview strokes={entry.strokes} size={52} label={entry.name} />
                </div>
                <div className={styles.info}>
                  <div className={styles.titleLine}>
                    <span
                      className={`${styles.rankTag} ${entry.isYokozuna ? styles.rankTagYoko : ""}`}
                    >
                      {getRankTitle(idx, entry.isYokozuna, Boolean(rankings[0]?.isYokozuna))}
                    </span>
                    <span className={styles.name}>{entry.name}</span>
                  </div>
                  <div className={styles.meta}>
                    最大{entry.bestStreak}連勝 · 勝率{entry.winRate}% · 作:{entry.authorName}
                  </div>
                  <div className={styles.stampLine}>
                    {entry.firstDefeat
                      ? `初撃破: ${entry.firstDefeat.challengerName}（${entry.firstDefeat.challengerAuthor}）`
                      : entry.isYokozuna
                        ? "無敗横綱・金星チャンス！"
                        : `防衛 ${entry.defenseWins}勝${entry.defenseLosses}敗`}
                  </div>
                </div>
                <Link
                  href={`/draw?mode=challenge&target=${encodeURIComponent(entry.id)}`}
                  prefetch={false}
                  className={styles.challengeBtn}
                >
                  挑む
                </Link>
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className={styles.list}>
          {summary.kinboshiHall.length === 0 ? (
            <div className={styles.emptyBox}>
              まだ金星は生まれていません。無敗の横綱を最初に撃破して歴史に名を刻もう！
            </div>
          ) : (
            summary.kinboshiHall.map((entry) => (
              <article key={entry.id} className={styles.hallCard}>
                <div className={styles.stampLine}>
                  {WEIGHT_CLASS_META[entry.weightClass].label} · 決まり手「{entry.kimarite}」
                </div>
                <div className={styles.hallVs}>
                  <div className={styles.hallFighter}>
                    <span className={styles.hallLabel}>金星獲得</span>
                    <RikishiPreview
                      strokes={entry.defeatedByStrokes}
                      size={56}
                      label={entry.defeatedByName}
                    />
                    <strong>{entry.defeatedByName}</strong>
                    <span>作:{entry.defeatedByAuthor}</span>
                  </div>
                  <strong aria-hidden="true">撃破 →</strong>
                  <div className={styles.hallFighter}>
                    <span>元横綱（{entry.peakStreak}連勝）</span>
                    <RikishiPreview
                      strokes={entry.yokozunaStrokes}
                      size={56}
                      label={entry.yokozunaName}
                      mirrorX
                    />
                    <strong>{entry.yokozunaName}</strong>
                    <span>作:{entry.yokozunaAuthor}</span>
                  </div>
                </div>
                <Link
                  href={`/battle/${encodeURIComponent(entry.defeatedByMatchId)}`}
                  prefetch={false}
                  className={styles.backLink}
                >
                  金星取組リプレイを見る
                </Link>
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
