"use client";

import Link from "next/link";
import { useState } from "react";
import { RikishiPreview } from "@/components/RikishiPreview";
import { BRAND_NAME } from "@/lib/brand";
import { WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { useSumoBgm } from "@/lib/sumoBgm";
import type { BanzukeSummaryDto, WeightClass } from "@/lib/types";
import styles from "./LobbyScreen.module.css";

interface LobbyScreenProps {
  readonly summary: BanzukeSummaryDto;
  readonly initialClass?: WeightClass;
}

const CLASSES: readonly WeightClass[] = ["light", "mid", "heavy"];

export function LobbyScreen({ summary, initialClass = "mid" }: LobbyScreenProps) {
  useSumoBgm("lobby");
  const [selectedClass, setSelectedClass] = useState<WeightClass>(initialClass);
  const classBucket = summary.byClass[selectedClass];
  const yokozuna = classBucket.yokozuna;
  const classMeta = WEIGHT_CLASS_META[selectedClass];

  return (
    <section className={styles.root} aria-label={`${BRAND_NAME} ロビー`}>
      <div className={styles.tabs} role="tablist" aria-label="階級選択">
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

      <div className={styles.spotlight}>
        <div className={styles.spotTop}>
          <span className={styles.yokoBadge}>{classMeta.label} 現横綱</span>
          {yokozuna ? (
            <span className={styles.statsBadge}>
              {yokozuna.bestStreak}連勝 · 勝率{yokozuna.winRate}%
            </span>
          ) : null}
        </div>

        {yokozuna ? (
          <div className={styles.stageBox}>
            <div className={styles.previewWrap}>
              <RikishiPreview strokes={yokozuna.strokes} size={118} label={yokozuna.name} />
            </div>
            <div className={styles.dohyoBar} aria-hidden="true" />
            <h1 className={styles.yokoName}>{yokozuna.name}</h1>
            <p className={styles.yokoMeta}>
              作: {yokozuna.authorName} · {classMeta.tagline}
            </p>
            <p className={styles.kinboshiHint}>
              {yokozuna.firstDefeat
                ? `初撃破: ${yokozuna.firstDefeat.challengerName}（${yokozuna.firstDefeat.challengerAuthor}）`
                : "無敗君臨中！最初に倒せば「金星」が永久刻印"}
            </p>
          </div>
        ) : (
          <div className={styles.stageBox}>
            <h1 className={styles.yokoName}>初代横綱を目指せ！</h1>
            <p className={styles.yokoMeta}>{classMeta.tagline}</p>
          </div>
        )}

        <div className={styles.subActions}>
          <Link
            href={`/draw?mode=yokozuna&class=${selectedClass}`}
            prefetch={false}
            className={`${styles.subBtn} ${styles.subBtnAccent}`}
          >
            横綱に挑む（特攻）
          </Link>
          <Link
            href={`/banzuke?class=${selectedClass}`}
            prefetch={false}
            className={`${styles.subBtn} ${styles.subBtnNeutral}`}
          >
            番付表を見る
          </Link>
        </div>
      </div>

      <Link href="/draw?mode=streak" prefetch={false} className={styles.primaryCta}>
        <span className={styles.primaryCtaMain}>力士を描いて勝ち抜き場所へ</span>
        <span className={styles.primaryCtaSub}>
          ログイン不要・指で描くだけ（累計 {summary.totalMatches} 取組）
        </span>
      </Link>
    </section>
  );
}
