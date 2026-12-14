"use client";

import Link from "next/link";
import { useState } from "react";
import { ChallengeQrDialog } from "@/components/ChallengeQrDialog";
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
          {rikishi.isYokozuna ? <span className={styles.yokoTag}>現横綱</span> : null}
        </div>

        <div className={styles.spotlight}>
          <RikishiPreview strokes={rikishi.strokes} size={132} label={rikishi.name} mirrorX />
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
            {rikishi.isYokozuna && !rikishi.firstDefeat
              ? "無敗横綱！今倒せば「金星」が歴史に永久刻印されます"
              : rikishi.firstDefeat
                ? `初撃破: ${rikishi.firstDefeat.challengerName}（${rikishi.firstDefeat.challengerAuthor}）`
                : `インク上限 ${maxInk}% 以内でこの形を倒す特攻力士を描こう！`}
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
        <span className={styles.primaryMain}>特攻イラストを描いて挑む！</span>
        <span className={styles.primarySub}>ログイン不要・相手の形を見ながら1タップ即対戦</span>
      </Link>

      <div className={styles.subRow}>
        <button
          type="button"
          className={styles.subBtn}
          onClick={() => setQrOpen(true)}
          data-testid="challenge-qr-btn"
        >
          QRコード
        </button>
        <button type="button" className={styles.subBtn} onClick={handleCopy}>
          URLコピー
        </button>
        <Link href="/" prefetch={false} className={styles.subBtn}>
          番付トップ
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
