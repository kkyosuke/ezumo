"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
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
import { SumoDialog } from "./SumoDialog";
import styles from "./SumoShellControls.module.css";

export const BEYA_READ_EVENT = "paper-sumo:beya-read";

function getServerAudioSnapshot(): boolean {
  return true;
}

export function SumoShellControls() {
  const pathname = usePathname();
  const [helpOpen, setHelpOpen] = useState(false);
  const [unreadDefenses, setUnreadDefenses] = useState(0);
  const soundEnabled = useSyncExternalStore(
    subscribeSoundPref,
    readSoundEnabled,
    getServerAudioSnapshot,
  );
  const bgmEnabled = useSyncExternalStore(subscribeBgmPref, readBgmEnabled, getServerAudioSnapshot);
  const anyAudioEnabled = soundEnabled || bgmEnabled;

  // Lazily fetch unread offline defense count without blocking SSR or minting guest cookies
  useEffect(() => {
    const handleBeyaRead = () => {
      setUnreadDefenses(0);
    };
    window.addEventListener(BEYA_READ_EVENT, handleBeyaRead);

    // Avoid racing GET /api/me/beya against POST /api/me/beya mark-read on /my-beya
    if (pathname === "/my-beya") {
      return () => {
        window.removeEventListener(BEYA_READ_EVENT, handleBeyaRead);
      };
    }

    const controller = new AbortController();
    let cleared = false;
    const handleReadDuringFetch = () => {
      cleared = true;
    };
    window.addEventListener(BEYA_READ_EVENT, handleReadDuringFetch);

    void fetch("/api/me/beya", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (
          !cleared &&
          data &&
          typeof data === "object" &&
          "unreadDefenses" in data &&
          typeof (data as { unreadDefenses: unknown }).unreadDefenses === "number"
        ) {
          setUnreadDefenses(Math.max(0, (data as { unreadDefenses: number }).unreadDefenses));
        }
      })
      .catch(() => {
        // Non-blocking: never interrupt gameplay if badge fetch fails
      });

    return () => {
      controller.abort();
      window.removeEventListener(BEYA_READ_EVENT, handleBeyaRead);
      window.removeEventListener(BEYA_READ_EVENT, handleReadDuringFetch);
    };
  }, [pathname]);

  const toggleAllAudio = () => {
    const next = !anyAudioEnabled;
    writeSoundEnabled(next);
    writeBgmEnabled(next);
    if (next) {
      unlockSumoBgmFromUserGesture();
      playSumoSfx("tick");
    }
  };

  const toggleBgm = () => {
    const next = !bgmEnabled;
    writeBgmEnabled(next);
    if (next) {
      unlockSumoBgmFromUserGesture();
    }
    if (soundEnabled) {
      playSumoSfx("tick");
    }
  };

  const toggleSfx = () => {
    const next = !soundEnabled;
    writeSoundEnabled(next);
    if (next) {
      playSumoSfx("tick");
    }
  };

  return (
    <div className={styles.controls}>
      <Link
        href="/my-beya"
        prefetch={false}
        className={styles.iconBtn}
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
      <button
        type="button"
        className={styles.iconBtn}
        onClick={toggleAllAudio}
        aria-pressed={anyAudioEnabled}
        aria-label={anyAudioEnabled ? "BGMと効果音をオフにする" : "BGMと効果音をオンにする"}
        data-sumo-audio-toggle="true"
        data-testid="header-audio-btn"
      >
        {anyAudioEnabled ? "音ON" : "音OFF"}
      </button>
      <button
        type="button"
        className={styles.iconBtn}
        onClick={() => setHelpOpen(true)}
        aria-label="遊び方を見る"
      >
        ?
      </button>

      <SumoDialog open={helpOpen} title={BRAND_HELP_TITLE} onClose={() => setHelpOpen(false)}>
        <div className={styles.helpSection}>
          <h3 className={styles.helpHeading}>サウンド設定（BGM・効果音）</h3>
          <div className={styles.audioToggleRow}>
            <button
              type="button"
              className={`${styles.audioToggleBtn} ${bgmEnabled ? styles.audioToggleBtnOn : ""}`}
              onClick={toggleBgm}
              aria-pressed={bgmEnabled}
              data-sumo-audio-toggle="true"
              data-testid="bgm-toggle-btn"
            >
              和風BGM：{bgmEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              className={`${styles.audioToggleBtn} ${soundEnabled ? styles.audioToggleBtnOn : ""}`}
              onClick={toggleSfx}
              aria-pressed={soundEnabled}
              data-sumo-audio-toggle="true"
              data-testid="sfx-toggle-btn"
            >
              効果音：{soundEnabled ? "ON" : "OFF"}
            </button>
          </div>
        </div>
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
