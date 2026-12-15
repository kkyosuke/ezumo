"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BoltIcon, CrownIcon, ScrollIcon, StarIcon } from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { SegmentedTabs, type SegmentedTabItem } from "@/components/SegmentedTabs";
import { BRAND_NAME } from "@/lib/brand";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { playSumoSfx } from "@/lib/sumoAudio";
import { useSumoBgm } from "@/lib/sumoBgm";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import styles from "./LobbyScreen.module.css";

interface LobbyScreenProps {
  readonly summary: BanzukeSummaryDto;
  readonly initialClass?: WeightClass;
}

const CLASS_TAB_ITEMS: readonly SegmentedTabItem<WeightClass>[] = [
  { id: "light", label: WEIGHT_CLASS_META.light.label },
  { id: "mid", label: WEIGHT_CLASS_META.mid.label },
  { id: "heavy", label: WEIGHT_CLASS_META.heavy.label },
];

export function LobbyScreen({ summary, initialClass = "mid" }: LobbyScreenProps) {
  useSumoBgm("lobby");
  const [selectedClass, setSelectedClass] = useState<WeightClass>(initialClass);
  const [slideDir, setSlideDir] = useState<"left" | "right" | null>(null);
  const [hopping, setHopping] = useState(false);
  const hopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hopTimerRef.current !== null) {
        window.clearTimeout(hopTimerRef.current);
      }
    };
  }, []);

  const classBucket = summary.byClass[selectedClass];
  const yokozuna = classBucket.yokozuna;
  const classMeta = WEIGHT_CLASS_META[selectedClass];

  const handleClassChange = (next: WeightClass, direction: "left" | "right") => {
    playSumoSfx("tick");
    setSlideDir(direction);
    setSelectedClass(next);
  };

  const handleStageTap = () => {
    playSumoSfx("tonton");
    setHopping(false);
    if (hopTimerRef.current !== null) {
      window.clearTimeout(hopTimerRef.current);
    }
    requestAnimationFrame(() => {
      setHopping(true);
      hopTimerRef.current = window.setTimeout(() => setHopping(false), 320);
    });
  };

  return (
    <section className={styles.root} aria-label={`${BRAND_NAME} 横綱ロビー`}>
      <SegmentedTabs
        items={CLASS_TAB_ITEMS}
        value={selectedClass}
        onChange={handleClassChange}
        ariaLabel="階級選択"
      />

      <div className={styles.spotlight}>
        <div
          key={selectedClass}
          className={`${styles.slideBody} ${
            slideDir === "right"
              ? styles.slideFromRight
              : slideDir === "left"
                ? styles.slideFromLeft
                : ""
          }`}
        >
          <div className={styles.spotTop}>
            <span className={styles.yokoBadge}>
              <CrownIcon size={14} />
              <span>{classMeta.label} 現横綱</span>
            </span>
            {yokozuna ? (
              <span className={styles.statsBadge}>
                {yokozuna.bestStreak}連勝 · 勝率{yokozuna.winRate}%
              </span>
            ) : null}
          </div>

          {yokozuna ? (
            <div className={styles.stageBox}>
              <button
                type="button"
                className={styles.stageTapBtn}
                onClick={handleStageTap}
                aria-label={`${yokozuna.name}をタップして土俵をトントンする`}
              >
                <div className={`${styles.previewWrap} ${hopping ? styles.previewHop : ""}`}>
                  <RikishiPreview strokes={yokozuna.strokes} size={116} label={yokozuna.name} />
                </div>
                <div className={styles.dohyoBar} aria-hidden="true" />
              </button>

              <h1 className={styles.yokoName}>{yokozuna.name}</h1>
              <p className={styles.yokoMeta}>
                作: {yokozuna.authorName} · {classMeta.tagline}
              </p>

              <div
                className={`${styles.kinboshiPill} ${yokozuna.firstDefeat ? styles.kinboshiPillClaimed : ""}`}
                data-testid="yokozuna-kinboshi-pill"
              >
                <StarIcon size={14} />
                <span>
                  {yokozuna.firstDefeat
                    ? `初撃破済: ${yokozuna.firstDefeat.challengerName}（${yokozuna.firstDefeat.challengerAuthor}）`
                    : "未撃破 · 全国先着1名で「金星＆新横綱」"}
                </span>
              </div>
            </div>
          ) : (
            <div className={styles.stageBox}>
              <h1 className={styles.yokoName}>初代横綱を目指せ！</h1>
              <p className={styles.yokoMeta}>{classMeta.tagline}</p>
            </div>
          )}
        </div>

        <Link
          href={`/banzuke?class=${selectedClass}`}
          prefetch={false}
          className={styles.banzukeLink}
          data-testid="yokozuna-banzuke-link"
        >
          <ScrollIcon size={16} />
          <span>番付ランキング＆王座リレーを見る</span>
        </Link>
      </div>

      <Link
        href={`/draw?mode=yokozuna&class=${selectedClass}`}
        prefetch={false}
        className={styles.primaryCta}
        data-testid="yokozuna-challenge-cta"
      >
        <span className={styles.primaryCtaRow}>
          <BoltIcon size={19} />
          <span className={styles.primaryCtaMain}>
            {yokozuna ? `「${yokozuna.name}」に特攻する！` : `${classMeta.label}の横綱に挑む！`}
          </span>
        </span>
        <span className={styles.primaryCtaSub}>全国先着1名で初撃破すれば「金星＆新横綱」昇格</span>
      </Link>
    </section>
  );
}
