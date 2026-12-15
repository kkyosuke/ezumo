"use client";

import Link from "next/link";
import { useState } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
import {
  BoltIcon,
  CrownIcon,
  LinkIcon,
  QrIcon,
  ScrollIcon,
  StarIcon,
} from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { getWeightClassMaxInkPercent, WEIGHT_CLASS_META } from "@/lib/inkPhysics";
import { buildChallengeUrl } from "@/lib/siteUrl";
import { playSumoSfx } from "@/lib/sumoAudio";
import type { RikishiPublicDto } from "@/lib/types";
import styles from "./ChallengeLanding.module.css";

interface ChallengeLandingProps {
  readonly rikishi: RikishiPublicDto;
  readonly siteOrigin: string;
}

export function ChallengeLanding({ rikishi, siteOrigin }: ChallengeLandingProps) {
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const classMeta = WEIGHT_CLASS_META[rikishi.weightClass];
  const maxInk = getWeightClassMaxInkPercent(rikishi.weightClass);
  const challengeUrl = buildChallengeUrl(rikishi.id, siteOrigin);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(challengeUrl);
      playSumoSfx("tick");
      setCopiedMsg("この挑戦状URLをコピーしました！");
    } catch {
      setCopiedMsg(`挑戦状URL: ${challengeUrl}`);
    }
  };

  return (
    <section className={styles.root} aria-label="挑戦状">
      <div className={styles.card}>
        <div className={styles.topBadges}>
          <span className={styles.badge}>{classMeta.label} · 挑戦状</span>
          {rikishi.isYokozuna ? (
            <span className={styles.yokoTag}>
              <CrownIcon size={13} />
              <span>現横綱</span>
            </span>
          ) : null}
        </div>

        <div className={styles.spotlight}>
          <RikishiPreview strokes={rikishi.strokes} size={130} label={rikishi.name} mirrorX />
          <div className={styles.dohyoBar} aria-hidden="true" />
          <h1 className={styles.title} data-testid="challenge-target-name">
            {rikishi.name}
          </h1>
          <p className={styles.meta}>
            作: {rikishi.authorName} · 最大{rikishi.bestStreak}連勝 · 勝率{rikishi.winRate}%
          </p>
          <p className={styles.meta}>
            留守番防衛 {rikishi.defenseWins}勝 {rikishi.defenseLosses}敗（インク{" "}
            {rikishi.inkPercent.toFixed(0)}%）
          </p>
          <p className={styles.prompt}>
            {rikishi.isYokozuna && !rikishi.firstDefeat ? (
              <>
                <StarIcon size={14} className={styles.inlineIcon} />
                <span>無敗横綱！全国先着1名で撃破すれば「金星＆新横綱」に永久刻印</span>
              </>
            ) : rikishi.firstDefeat ? (
              `初撃破: ${rikishi.firstDefeat.challengerName}（${rikishi.firstDefeat.challengerAuthor}）`
            ) : (
              `インク上限 ${maxInk}% 以内でこの形を倒す特攻力士を描こう！`
            )}
          </p>
        </div>

        {copiedMsg ? (
          <output className={styles.statusToast} aria-live="polite">
            {copiedMsg}
          </output>
        ) : null}
      </div>

      <Link
        href={`/draw?mode=challenge&target=${encodeURIComponent(rikishi.id)}`}
        prefetch={false}
        className={styles.primaryCta}
        data-testid="challenge-accept-cta"
      >
        <span className={styles.primaryRow}>
          <BoltIcon size={19} />
          <span className={styles.primaryMain}>特攻イラストを描いて挑む！</span>
        </span>
        <span className={styles.primarySub}>ログイン不要・相手の形を見ながら1タップ即対戦</span>
      </Link>

      <div className={styles.subRow}>
        <button
          type="button"
          className={styles.subBtn}
          onClick={() => setQrOpen(true)}
          data-testid="challenge-qr-btn"
        >
          <QrIcon size={14} />
          <span>QRコード</span>
        </button>
        <button type="button" className={styles.subBtn} onClick={handleCopy}>
          <LinkIcon size={14} />
          <span>URLコピー</span>
        </button>
        <Link
          href={`/yokozuna?class=${rikishi.weightClass}`}
          prefetch={false}
          className={styles.subBtn}
        >
          <ScrollIcon size={14} />
          <span>横綱・番付</span>
        </Link>
      </div>

      <ChallengeQrDialog
        open={qrOpen}
        rikishiName={rikishi.name}
        rikishiId={rikishi.id}
        challengeUrl={challengeUrl}
        onClose={() => setQrOpen(false)}
      />
    </section>
  );
}
