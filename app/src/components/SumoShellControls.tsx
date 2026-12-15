"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { BRAND_HELP_TITLE } from "@/lib/brand";
import {
  playSumoSfx,
  readBgmEnabled,
  readSoundEnabled,
  subscribeBgmPref,
  subscribeSoundPref,
  writeBgmEnabled,
  writeSoundEnabled,
} from "@/lib/sumoAudio";
import { unlockSumoBgmFromUserGesture } from "@/lib/sumoBgm";
import { HelpIcon, SoundOffIcon, SoundOnIcon } from "./EzumoIcons";
import { SumoDialog } from "./SumoDialog";
import styles from "./SumoShellControls.module.css";
import { BEYA_READ_EVENT, useUnreadDefenses } from "./useUnreadDefenses";

export { BEYA_READ_EVENT };

function getServerAudioSnapshot(): boolean {
  return true;
}

interface SumoShellControlsProps {
  readonly hideBeya?: boolean;
}

export function SumoShellControls({ hideBeya = false }: SumoShellControlsProps) {
  const pathname = usePathname();
  const [helpOpen, setHelpOpen] = useState(false);
  const unreadDefenses = useUnreadDefenses(!hideBeya);

  const soundEnabled = useSyncExternalStore(
    subscribeSoundPref,
    readSoundEnabled,
    getServerAudioSnapshot,
  );
  const bgmEnabled = useSyncExternalStore(subscribeBgmPref, readBgmEnabled, getServerAudioSnapshot);
  const anyAudioEnabled = soundEnabled || bgmEnabled;

  const toggleAllAudio = () => {
    const next = !anyAudioEnabled;
    writeSoundEnabled(next);
    writeBgmEnabled(next);
    if (next) {
      unlockSumoBgmFromUserGesture();
      playSumoSfx("tick");
    }
  };

  const isBeyaPage = pathname === "/my-beya";

  return (
    <div className={styles.controls}>
      {hideBeya ? null : (
        <Link
          href="/my-beya"
          prefetch={false}
          className={`${styles.pillBtn} ${styles.beyaBtn} ${isBeyaPage ? styles.beyaBtnActive : ""}`}
          aria-current={isBeyaPage ? "page" : undefined}
          aria-label={
            unreadDefenses > 0 ? `マイ部屋（未読の留守番防衛 ${unreadDefenses}件）` : "マイ部屋"
          }
        >
          <span>部屋</span>
          {unreadDefenses > 0 ? (
            <span className={styles.unreadBadge} data-testid="unread-defense-badge">
              {unreadDefenses > 99 ? "99+" : unreadDefenses}
            </span>
          ) : null}
        </Link>
      )}
      <button
        type="button"
        className={`${styles.pillBtn} ${styles.soundBtn} ${anyAudioEnabled ? "" : styles.soundBtnMuted}`}
        onClick={toggleAllAudio}
        aria-pressed={anyAudioEnabled}
        aria-label={anyAudioEnabled ? "BGMと効果音をオフにする" : "BGMと効果音をオンにする"}
        data-sumo-audio-toggle="true"
        data-testid="header-audio-btn"
      >
        <span className={styles.soundIconSlot} aria-hidden="true">
          {anyAudioEnabled ? <SoundOnIcon size={15} /> : <SoundOffIcon size={15} />}
        </span>
        <span className={styles.soundLabelSlot}>{anyAudioEnabled ? "ON" : "OFF"}</span>
      </button>
      <button
        type="button"
        className={`${styles.pillBtn} ${styles.helpBtn}`}
        onClick={() => setHelpOpen(true)}
        aria-label="遊び方を見る"
      >
        <HelpIcon size={18} />
      </button>

      <SumoDialog open={helpOpen} title={BRAND_HELP_TITLE} onClose={() => setHelpOpen(false)}>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>1. 右向き（右＝正面）で描こう</h3>
          <ul className={styles.helpList}>
            <li>キャンバスの右が「正面」、左が「背中」。相手は右から向かってきます</li>
            <li>インク量で階級が決定（軽量 5〜30% ／ 中量 31〜65% ／ ヘビー 66〜100%）</li>
          </ul>
        </div>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>2. 3つのインク材質</h3>
          <ul className={styles.helpList}>
            <li>黒（標準）：安定した足腰でしっかり踏ん張る</li>
            <li>赤（ゴム）：よく跳ねて相手を大きく吹き飛ばす</li>
            <li>青（氷）：よく滑って相手の足元に潜り込む</li>
          </ul>
        </div>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>3. 15秒オート取組＆先着1名の金星</h3>
          <ul className={styles.helpList}>
            <li>0〜5秒「立ち合い」→ 5〜10秒「組み合い」→ 10〜15秒「土俵傾き」</li>
            <li>無敗の横綱を全国先着1名で倒すと「金星＆新横綱」へ昇格します</li>
            <li>同時撃破の2人目以降は「大金星級勝利」として記録され、新横綱へ挑めます</li>
          </ul>
        </div>
      </SumoDialog>
    </div>
  );
}
