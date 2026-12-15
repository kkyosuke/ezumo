import { EZUMO_EMBLEM_PATHS } from "@/lib/brand";
import styles from "./SketchbookLoader.module.css";

interface SketchbookLoaderProps {
  readonly label?: string;
}

/**
 * Unified 01 Sketchbook Craft animated pencil-sketch loading card.
 * Uses nested SVG <g> transform so CSS pencil animation never overrides SVG translate,
 * zero OS emojis, U1-compliant >= 14px typography, and prefers-reduced-motion support.
 */
export function SketchbookLoader({ label = "土俵を準備中…" }: SketchbookLoaderProps) {
  return (
    <output
      className={styles.overlayCard}
      aria-live="polite"
      aria-busy="true"
      data-testid="nav-loading-card"
    >
      <div className={styles.cardInner}>
        <svg
          viewBox="0 0 128 128"
          width={72}
          height={72}
          className={styles.emblem}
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
            strokeDasharray="16 5 38 5"
            className={styles.ringSpin}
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
              <g className={styles.pencilAnim}>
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

        <p className={styles.label}>{label}</p>

        <div className={styles.inkDots} aria-hidden="true">
          <span className={`${styles.dot} ${styles.dotSumi}`} />
          <span className={`${styles.dot} ${styles.dotVermilion}`} />
          <span className={`${styles.dot} ${styles.dotIce}`} />
        </div>
      </div>
    </output>
  );
}
