"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CrownIcon,
  PencilIcon,
  ReplayIcon,
  StarIcon,
} from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SegmentedTabs, type SegmentedTabItem } from "@/components/SegmentedTabs";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { playSumoSfx } from "@/lib/sumoAudio";
import { useSumoBgm } from "@/lib/sumoBgm";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import styles from "./BanzukeScreen.module.css";

interface BanzukeScreenProps {
  readonly summary: BanzukeSummaryDto;
  readonly initialClass?: WeightClass;
}

const NON_YOKOZUNA_RANKS = ["大関", "関脇", "小結"] as const;

const CLASS_TAB_ITEMS: readonly SegmentedTabItem<WeightClass>[] = [
  { id: "light", label: WEIGHT_CLASS_META.light.label },
  { id: "mid", label: WEIGHT_CLASS_META.mid.label },
  { id: "heavy", label: WEIGHT_CLASS_META.heavy.label },
];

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
  const [slideDir, setSlideDir] = useState<"left" | "right" | null>(null);

  const rankings = summary.byClass[selectedClass].rankings;
  const currentYokozuna = summary.byClass[selectedClass].yokozuna;

  const viewTabs: readonly SegmentedTabItem<"rankings" | "kinboshi">[] = [
    { id: "rankings", label: "連勝番付" },
    { id: "kinboshi", label: `金星の殿堂 (${summary.kinboshiHall.length})` },
  ];

  return (
    <section className={styles.root} aria-label="番付表・金星の殿堂">
      <div className={styles.topBar}>
        <Link href={`/yokozuna?class=${selectedClass}`} prefetch={false} className={styles.navPill}>
          <ArrowLeftIcon size={15} />
          <span>横綱</span>
        </Link>
        <h1 className={styles.heading}>番付・王座リレー</h1>
        <Link
          href={`/draw?mode=yokozuna&class=${selectedClass}`}
          prefetch={false}
          className={`${styles.navPill} ${styles.navPillAccent}`}
        >
          <PencilIcon size={15} />
          <span>特攻</span>
        </Link>
      </div>

      <SegmentedTabs
        items={viewTabs}
        value={view}
        onChange={(next, dir) => {
          playSumoSfx("tick");
          setSlideDir(dir);
          setView(next);
        }}
        ariaLabel="表示切替"
      />

      {view === "rankings" ? (
        <>
          <SegmentedTabs
            items={CLASS_TAB_ITEMS}
            value={selectedClass}
            onChange={(next, dir) => {
              playSumoSfx("tick");
              setSlideDir(dir);
              setSelectedClass(next);
            }}
            ariaLabel="階級フィルタ"
          />

          <div
            key={`rankings-${selectedClass}`}
            className={`${styles.list} ${
              slideDir === "right"
                ? styles.slideFromRight
                : slideDir === "left"
                  ? styles.slideFromLeft
                  : ""
            }`}
          >
            <div className={styles.relayCard} data-testid="kinboshi-relay-card">
              <div className={styles.relayRow}>
                <span className={styles.relayNode}>
                  <CrownIcon size={14} />
                  <span>{currentYokozuna ? currentYokozuna.name : "現横綱"}</span>
                </span>
                <span className={styles.relayArrow}>
                  <span>先着1名撃破</span>
                  <ArrowRightIcon size={13} />
                </span>
                <span className={`${styles.relayNode} ${styles.relayNodeNext}`}>
                  <StarIcon size={14} />
                  <span>金星＆新横綱</span>
                </span>
              </div>
              <p className={styles.relayNote}>
                先に撃破確定した1人目が新横綱へ即位。同時撃破の2人目以降は「大金星級勝利」として記録され、新横綱へ挑戦できます。
              </p>
            </div>

            {rankings.map((entry, idx) => (
              <article
                key={entry.id}
                className={`${styles.rowCard} ${entry.isYokozuna ? styles.rowCardYoko : ""}`}
              >
                <div className={styles.thumbBox}>
                  <RikishiPreview strokes={entry.strokes} size={50} label={entry.name} />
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
                        ? "無敗横綱 · 先着1名で金星！"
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
        <div
          key="kinboshi-hall"
          className={`${styles.list} ${
            slideDir === "right"
              ? styles.slideFromRight
              : slideDir === "left"
                ? styles.slideFromLeft
                : ""
          }`}
        >
          <div className={styles.relayCard}>
            <div className={styles.relayRow}>
              <span className={styles.relayNode}>
                <CrownIcon size={14} />
                <span>無敗横綱</span>
              </span>
              <span className={styles.relayArrow}>
                <span>全国先着1名</span>
                <ArrowRightIcon size={13} />
              </span>
              <span className={`${styles.relayNode} ${styles.relayNodeNext}`}>
                <StarIcon size={14} />
                <span>殿堂に永久刻印</span>
              </span>
            </div>
            <p className={styles.relayNote}>
              歴代の無敗横綱を最初に倒した瞬間の絵と名前が、ここに王座リレーとして刻まれます。
            </p>
          </div>

          {summary.kinboshiHall.length === 0 ? (
            <div className={styles.emptyBox}>
              まだ金星は生まれていません。無敗の横綱を全国先着1名で撃破して歴史に名を刻もう！
            </div>
          ) : (
            summary.kinboshiHall.map((entry) => (
              <article key={entry.id} className={styles.hallCard}>
                <div className={styles.hallHeader}>
                  <span className={styles.hallBadge}>
                    <StarIcon size={13} />
                    <span>{WEIGHT_CLASS_META[entry.weightClass].label} 金星</span>
                  </span>
                  <span className={styles.stampLine}>決まり手「{entry.kimarite}」</span>
                </div>
                <div className={styles.hallVs}>
                  <div className={styles.hallFighter}>
                    <span className={styles.hallLabel}>新横綱・金星獲得</span>
                    <RikishiPreview
                      strokes={entry.defeatedByStrokes}
                      size={56}
                      label={entry.defeatedByName}
                    />
                    <strong>{entry.defeatedByName}</strong>
                    <span>作:{entry.defeatedByAuthor}</span>
                  </div>
                  <div className={styles.hallVsArrow} aria-hidden="true">
                    <span>撃破</span>
                    <ArrowRightIcon size={15} />
                  </div>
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
                  className={styles.replayLink}
                >
                  <ReplayIcon size={15} />
                  <span>金星取組リプレイを見る</span>
                </Link>
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
