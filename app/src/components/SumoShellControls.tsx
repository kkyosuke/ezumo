"use client";

import { useState, useSyncExternalStore } from "react";
import {
  playSumoSfx,
  readSoundEnabled,
  subscribeSoundPref,
  writeSoundEnabled,
} from "@/lib/sumoAudio";
import { SumoDialog } from "./SumoDialog";
import styles from "./SumoShellControls.module.css";

function getServerSoundSnapshot(): boolean {
  return true;
}

export function SumoShellControls() {
  const [helpOpen, setHelpOpen] = useState(false);
  const soundEnabled = useSyncExternalStore(
    subscribeSoundPref,
    readSoundEnabled,
    getServerSoundSnapshot,
  );

  const toggleSound = () => {
    const next = !soundEnabled;
    writeSoundEnabled(next);
    if (next) {
      playSumoSfx("tick");
    }
  };

  return (
    <div className={styles.controls}>
      <button
        type="button"
        className={styles.iconBtn}
        onClick={toggleSound}
        aria-pressed={soundEnabled}
        aria-label={soundEnabled ? "効果音をオフにする" : "効果音をオンにする"}
      >
        {soundEnabled ? "音ON" : "音OFF"}
      </button>
      <button
        type="button"
        className={styles.iconBtn}
        onClick={() => setHelpOpen(true)}
        aria-label="遊び方を見る"
      >
        ?
      </button>

      <SumoDialog open={helpOpen} title="イラスト相撲の遊び方" onClose={() => setHelpOpen(false)}>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>1. 描いた形とインク量で強さが決まる</h3>
          <ul className={styles.helpList}>
            <li>軽量級（5〜30%）：一筆・棒人間など軽くて超機敏</li>
            <li>中量級（31〜65%）：キャラや動物が映えるバランス戦場</li>
            <li>ヘビー級（66〜100%）：重くて押し負けにくい大迫力戦</li>
          </ul>
        </div>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>2. 3つのインク材質</h3>
          <ul className={styles.helpList}>
            <li>黒（標準）：安定した足腰で踏ん張る</li>
            <li>赤（ゴム）：よく跳ねて相手を吹き飛ばす</li>
            <li>青（氷）：よく滑って相手の足元に潜り込む</li>
          </ul>
        </div>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>3. 15秒の完全オート取組＆金星</h3>
          <ul className={styles.helpList}>
            <li>0〜5秒「立ち合い」→ 5〜10秒「組み合い」→ 10〜15秒「サドンデス土俵傾き」</li>
            <li>無敗の横綱を最初に倒すと「金星」として名前と絵が番付に永遠に刻まれます</li>
          </ul>
        </div>
      </SumoDialog>
    </div>
  );
}
