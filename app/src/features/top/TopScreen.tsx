"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { EzumoHeaderLogo } from "@/components/EzumoBrandMark";
import { CrownIcon, PencilIcon, ShieldIcon } from "@/components/EzumoIcons";
import { RikishiPreview } from "@/components/RikishiPreview";
import { useUnreadDefenses } from "@/components/useUnreadDefenses";
import {
  BRAND_NAME,
  BRAND_STAMP_CHAR,
  EZUMO_EMBLEM_PATHS,
  EZUMO_WORDMARK_GLYPHS,
  EZUMO_WORDMARK_RAW_WIDTH,
} from "@/lib/brand";
import { playSumoSfx } from "@/lib/sumoAudio";
import { useSumoBgm } from "@/lib/sumoBgm";
import type { BanzukeSummaryDto } from "@/lib/types";
import styles from "./TopScreen.module.css";

interface TopScreenProps {
  readonly summary: BanzukeSummaryDto;
}

const INTRO_SEEN_KEY = "ezumo_intro_seen_v1";

function FallbackSketchFighter({ variant }: { readonly variant: "east" | "west" }) {
  const accent = variant === "east" ? "#c9312b" : "#1a5dc9";
  return (
    <svg viewBox="0 0 96 96" width={82} height={82} aria-hidden="true" focusable="false">
      <circle cx="48" cy="24" r="13" fill="#fffdf8" stroke="#2b231d" strokeWidth="3.2" />
      <circle cx="48" cy="11" r="5" fill="#2b231d" />
      <circle cx="44" cy="24" r="2" fill="#2b231d" />
      <circle cx="53" cy="24" r="2" fill="#2b231d" />
      <path
        d="M28 54 C28 36 68 36 68 54 C70 68 62 78 48 78 C34 78 26 68 28 54 Z"
        fill="#fffdf8"
        stroke="#2b231d"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M29 58 Q48 64 67 58 L65 69 Q48 74 31 69 Z"
        fill={accent}
        stroke="#2b231d"
        strokeWidth="2.4"
      />
      <path
        d="M36 77 L34 88 M60 77 L62 88 M28 48 L16 56 M68 48 L80 42"
        stroke="#2b231d"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TopScreen({ summary }: TopScreenProps) {
  useSumoBgm("lobby");
  const unreadDefenses = useUnreadDefenses(true);
  const [splashPhase, setSplashPhase] = useState<"hidden" | "show" | "fade">("hidden");
  const [tontonCount, setTontonCount] = useState(0);
  const [bouncing, setBouncing] = useState(false);
  const bounceTimerRef = useRef<number | null>(null);
  const splashRafRef = useRef<number | null>(null);
  const splashFadeTimerRef = useRef<number | null>(null);
  const splashDoneTimerRef = useRef<number | null>(null);

  const clearSplashTimers = useCallback(() => {
    if (splashRafRef.current !== null) {
      window.cancelAnimationFrame(splashRafRef.current);
      splashRafRef.current = null;
    }
    if (splashFadeTimerRef.current !== null) {
      window.clearTimeout(splashFadeTimerRef.current);
      splashFadeTimerRef.current = null;
    }
    if (splashDoneTimerRef.current !== null) {
      window.clearTimeout(splashDoneTimerRef.current);
      splashDoneTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    try {
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const seen = window.sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
      if (reduced || seen) {
        return;
      }
      splashRafRef.current = window.requestAnimationFrame(() => {
        splashRafRef.current = null;
        setSplashPhase("show");
        splashFadeTimerRef.current = window.setTimeout(() => {
          splashFadeTimerRef.current = null;
          setSplashPhase("fade");
        }, 1150);
        splashDoneTimerRef.current = window.setTimeout(() => {
          splashDoneTimerRef.current = null;
          setSplashPhase("hidden");
          try {
            window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
          } catch {
            // Ignore storage errors in private browsing
          }
        }, 1520);
      });
      return () => {
        clearSplashTimers();
      };
    } catch {
      return;
    }
  }, [clearSplashTimers]);

  useEffect(() => {
    return () => {
      if (bounceTimerRef.current !== null) {
        window.clearTimeout(bounceTimerRef.current);
      }
    };
  }, []);

  const dismissSplash = useCallback(() => {
    clearSplashTimers();
    setSplashPhase("hidden");
    try {
      window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }, [clearSplashTimers]);

  useEffect(() => {
    if (splashPhase === "hidden") {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismissSplash();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [splashPhase, dismissSplash]);

  const handleTontonTap = () => {
    playSumoSfx("tonton");
    setTontonCount((c) => c + 1);
    setBouncing(false);
    if (bounceTimerRef.current !== null) {
      window.clearTimeout(bounceTimerRef.current);
    }
    requestAnimationFrame(() => {
      setBouncing(true);
      bounceTimerRef.current = window.setTimeout(() => {
        setBouncing(false);
      }, 360);
    });
  };

  const eastShowcase = summary.byClass.mid.yokozuna ?? summary.byClass.light.yokozuna;
  const westShowcase =
    summary.byClass.heavy.yokozuna ??
    summary.byClass.light.yokozuna ??
    summary.byClass.mid.rankings[1] ??
    null;

  return (
    <section className={styles.root} aria-label={`${BRAND_NAME} トップ`}>
      {splashPhase !== "hidden" ? (
        <dialog
          open
          className={`${styles.splashOverlay} ${splashPhase === "fade" ? styles.splashFade : ""}`}
          aria-label={`${BRAND_NAME} オープニング`}
          data-testid="opening-splash"
        >
          <button
            type="button"
            className={styles.splashCard}
            onClick={dismissSplash}
            data-testid="skip-splash-btn"
          >
            <svg
              viewBox="0 0 128 128"
              width={116}
              height={116}
              className={styles.splashEmblem}
              aria-hidden="true"
              focusable="false"
            >
              <circle
                cx="64"
                cy="64"
                r="56"
                fill="#fffdf8"
                stroke="#2b231d"
                strokeWidth="3.5"
                strokeDasharray="16 4 44 4"
                className={styles.splashRing}
              />
              <g transform="translate(-4, 2)">
                <path d={EZUMO_EMBLEM_PATHS.dohyoFill} fill="#dfc48e" opacity="0.92" />
                <path
                  d={EZUMO_EMBLEM_PATHS.dohyoOutline}
                  fill="none"
                  stroke="#2b231d"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <path
                  d={EZUMO_EMBLEM_PATHS.mawashiFill}
                  fill="#c9312b"
                  opacity="0.9"
                  transform="translate(2, 1.5)"
                />
                <path d={EZUMO_EMBLEM_PATHS.topknot} fill="#2b231d" />
                <path
                  d={EZUMO_EMBLEM_PATHS.head}
                  fill="#fffdf8"
                  stroke="#2b231d"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={EZUMO_EMBLEM_PATHS.hairline}
                  fill="none"
                  stroke="#2b231d"
                  strokeWidth="4.4"
                  strokeLinecap="round"
                />
                <circle cx="50" cy="50.5" r="2.2" fill="#2b231d" />
                <circle cx="60.5" cy="50.5" r="2.2" fill="#2b231d" />
                <path
                  d={EZUMO_EMBLEM_PATHS.bodyAndArms}
                  fill="none"
                  stroke="#2b231d"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={EZUMO_EMBLEM_PATHS.mawashiOutline}
                  fill="none"
                  stroke="#2b231d"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={EZUMO_EMBLEM_PATHS.rightShoulderToPencil}
                  fill="none"
                  stroke="#2b231d"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                />
                {/* Nested wrapper so CSS animation transform never overrides SVG translate */}
                <g transform="translate(80, 58)">
                  <g className={styles.splashPencil}>
                    <g transform="rotate(-46) scale(0.76)">
                      <polygon points="0,0 11,-5 11,5" fill="#2b231d" />
                      <polygon
                        points="7,-3.5 22,-9 22,9 7,3.5"
                        fill="#f3d5a5"
                        stroke="#2b231d"
                        strokeWidth="3.2"
                        strokeLinejoin="round"
                      />
                      <rect
                        x="22"
                        y="-9"
                        width="28"
                        height="18"
                        fill="#f5b82e"
                        stroke="#2b231d"
                        strokeWidth="3.4"
                        strokeLinejoin="round"
                      />
                      <rect
                        x="50"
                        y="-9"
                        width="7"
                        height="18"
                        fill="#d6d3d1"
                        stroke="#2b231d"
                        strokeWidth="3.2"
                      />
                      <path
                        d="M57 -9 L64 -9 C68 -9 70 -6 70 0 C70 6 68 9 64 9 L57 9 Z"
                        fill="#ef6b6b"
                        stroke="#2b231d"
                        strokeWidth="3.2"
                      />
                    </g>
                  </g>
                </g>
              </g>
            </svg>

            <div className={styles.splashWordmarkRow}>
              <svg
                viewBox={`0 0 ${EZUMO_WORDMARK_RAW_WIDTH + 10} 66`}
                width={154}
                height={42}
                aria-hidden="true"
                focusable="false"
              >
                {EZUMO_WORDMARK_GLYPHS.map((glyph, idx) => (
                  <g
                    key={`${glyph.char}-${glyph.x}`}
                    transform={`translate(${glyph.x}, 2) rotate(${glyph.rotateDeg} 22 32)`}
                  >
                    <path
                      d={glyph.path}
                      fill="none"
                      stroke="#2b231d"
                      strokeWidth="9.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={styles.splashGlyph}
                      style={{ animationDelay: `${idx * 70}ms` }}
                    />
                  </g>
                ))}
              </svg>
              <span className={styles.splashStamp} aria-hidden="true">
                {BRAND_STAMP_CHAR}
              </span>
            </div>

            <span className={styles.splashCaption}>描いた絵が そのまま戦う紙相撲</span>
            <span className={styles.splashSkipPill}>タップしてすぐ始める</span>
          </button>
        </dialog>
      ) : null}

      <div className={styles.heroHeader}>
        <EzumoHeaderLogo className={styles.heroLogo} />
        <h1 className={styles.heroTagline}>指で描いた絵が そのまま戦う紙相撲</h1>
      </div>

      <button
        type="button"
        className={styles.dioramaCard}
        onClick={handleTontonTap}
        aria-label="紙相撲ジオラマをトントン叩いて試打ちする"
        data-testid="top-diorama-btn"
      >
        <span className={styles.dioramaChip}>
          {tontonCount > 0 ? `トントン！ ${tontonCount}打` : "タップでトントン試打ち"}
        </span>

        <div className={styles.dioramaStage}>
          <div className={`${styles.fighterSlot} ${bouncing ? styles.fighterHopEast : ""}`}>
            {eastShowcase ? (
              <RikishiPreview strokes={eastShowcase.strokes} size={90} label={eastShowcase.name} />
            ) : (
              <FallbackSketchFighter variant="east" />
            )}
            <span className={styles.fighterCaption}>{eastShowcase?.name ?? "東・お絵描き丸"}</span>
          </div>

          <span className={styles.vsBadge} aria-hidden="true">
            VS
          </span>

          <div className={`${styles.fighterSlot} ${bouncing ? styles.fighterHopWest : ""}`}>
            {westShowcase ? (
              <RikishiPreview
                strokes={westShowcase.strokes}
                size={90}
                label={westShowcase.name}
                mirrorX
              />
            ) : (
              <FallbackSketchFighter variant="west" />
            )}
            <span className={styles.fighterCaption}>{westShowcase?.name ?? "西・横綱の山"}</span>
          </div>
        </div>

        <div
          className={`${styles.dohyoBoard} ${bouncing ? styles.dohyoBounce : ""}`}
          aria-hidden="true"
        >
          <span className={styles.dohyoTawara} />
          <span className={styles.dohyoLine} />
          <span className={styles.dohyoTawara} />
        </div>
      </button>

      <div className={styles.inkStrip} aria-label="3つのインク材質">
        <span className={styles.inkChip}>
          <span className={`${styles.inkDot} ${styles.inkDotBlack}`} aria-hidden="true" />
          黒・どっしり
        </span>
        <span className={styles.inkChip}>
          <span className={`${styles.inkDot} ${styles.inkDotRubber}`} aria-hidden="true" />
          赤・弾むゴム
        </span>
        <span className={styles.inkChip}>
          <span className={`${styles.inkDot} ${styles.inkDotIce}`} aria-hidden="true" />
          青・滑る氷
        </span>
      </div>

      <div className={styles.ctaStack}>
        <Link
          href="/draw?mode=streak"
          prefetch={false}
          className={styles.primaryCta}
          data-testid="top-primary-cta"
        >
          <span className={styles.primaryCtaRow}>
            <PencilIcon size={20} />
            <span className={styles.primaryCtaMain}>描いて土俵入り！</span>
          </span>
          <span className={styles.primaryCtaSub}>ログイン不要・指で描いて勝ち抜き戦</span>
        </Link>

        <div className={styles.secondaryRow}>
          <Link
            href="/yokozuna"
            prefetch={false}
            className={`${styles.secondaryBtn} ${styles.secondaryBtnGold}`}
            data-testid="top-yokozuna-link"
          >
            <CrownIcon size={17} />
            <span>横綱・番付を見る</span>
          </Link>

          <Link
            href="/my-beya"
            prefetch={false}
            className={styles.secondaryBtn}
            aria-label={
              unreadDefenses > 0
                ? `マイ部屋・防衛（未読の留守番防衛 ${unreadDefenses}件）`
                : "マイ部屋・防衛"
            }
            data-testid="top-beya-link"
          >
            <ShieldIcon size={17} />
            <span>マイ部屋・防衛</span>
            {unreadDefenses > 0 ? (
              <span className={styles.unreadBadge} data-testid="unread-defense-badge">
                {unreadDefenses > 99 ? "99+" : unreadDefenses}
              </span>
            ) : null}
          </Link>
        </div>
      </div>
    </section>
  );
}
