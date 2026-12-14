import {
  BRAND_STAMP_CHAR,
  EZUMO_EMBLEM_PATHS,
  EZUMO_WORDMARK_GLYPHS,
  EZUMO_WORDMARK_RAW_WIDTH,
  EZUMO_WORDMARK_WITH_PENCIL_WIDTH,
} from "@/lib/brand";

interface EzumoHeaderLogoProps {
  readonly className?: string;
}

/**
 * Compact Concept 01 horizontal logo for the 54px SP-first header:
 * Circular pencil-sketching-rikishi emblem + hand-drawn "ezumo" wordmark + mini pencil + tilted "紙" hanko stamp.
 * Zero external font dependency for the wordmark; sized to fit cleanly inside 360px mobile viewports.
 */
export function EzumoHeaderLogo({ className }: EzumoHeaderLogoProps) {
  const wmScale = 0.42;
  const wmX = 50;
  const stampX = Math.round(wmX + EZUMO_WORDMARK_WITH_PENCIL_WIDTH * wmScale + 4);
  const stampSize = 20;
  const totalWidth = stampX + stampSize + 4;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 -2 ${totalWidth} 50`}
      width={154}
      height={41}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {/* Concept 01 circular emblem: pencil actively sketching a hand-drawn wrestler */}
      <g transform="translate(2, 3) scale(0.3125)">
        <circle
          cx="64"
          cy="64"
          r="56"
          fill="#fffdf6"
          stroke="#1f1916"
          strokeWidth="4.5"
          strokeDasharray="14 3 40 3"
        />
        <g transform="translate(-4, 2)">
          <path d={EZUMO_EMBLEM_PATHS.dohyoFill} fill="#e5cc94" opacity="0.9" />
          <path
            d={EZUMO_EMBLEM_PATHS.dohyoOutline}
            fill="none"
            stroke="#1f1916"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.mawashiFill}
            fill="#e03a3a"
            opacity="0.88"
            transform="translate(2, 1.5)"
          />
          <path d={EZUMO_EMBLEM_PATHS.topknot} fill="#1f1916" />
          <path
            d={EZUMO_EMBLEM_PATHS.head}
            fill="#fffdf8"
            stroke="#1f1916"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.hairline}
            fill="none"
            stroke="#1f1916"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.brows}
            stroke="#1f1916"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="50" cy="50.5" r="2.2" fill="#1f1916" />
          <circle cx="60.5" cy="50.5" r="2.2" fill="#1f1916" />
          <path
            d={EZUMO_EMBLEM_PATHS.mouth}
            fill="none"
            stroke="#1f1916"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.bodyAndArms}
            fill="none"
            stroke="#1f1916"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.mawashiOutline}
            fill="none"
            stroke="#1f1916"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={EZUMO_EMBLEM_PATHS.rightShoulderToPencil}
            fill="none"
            stroke="#1f1916"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <g transform="translate(82, 59) rotate(-46) scale(0.76)">
            <polygon points="0,0 11,-5 11,5" fill="#1f1916" />
            <polygon
              points="7,-3.5 22,-9 22,9 7,3.5"
              fill="#f3d5a5"
              stroke="#1f1916"
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            <rect
              x="22"
              y="-9"
              width="28"
              height="18"
              fill="#f5b82e"
              stroke="#1f1916"
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <line x1="22" y1="-3" x2="50" y2="-3" stroke="#d99400" strokeWidth="2.2" />
            <line x1="22" y1="3" x2="50" y2="3" stroke="#ffe082" strokeWidth="2.2" />
            <rect
              x="50"
              y="-9"
              width="7"
              height="18"
              fill="#d6d3d1"
              stroke="#1f1916"
              strokeWidth="3.2"
            />
            <path
              d="M57 -9 L64 -9 C68 -9 70 -6 70 0 C70 6 68 9 64 9 L57 9 Z"
              fill="#ef6b6b"
              stroke="#1f1916"
              strokeWidth="3.2"
            />
          </g>
          <path
            d={EZUMO_EMBLEM_PATHS.sparkles}
            stroke="#e5a000"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="29" cy="43" r="2.5" fill="#1a5dc9" />
        </g>
      </g>

      {/* Hand-drawn "ezumo" wordmark + mini yellow pencil finishing the 'o' */}
      <g transform={`translate(${wmX}, 11) scale(${wmScale})`}>
        {EZUMO_WORDMARK_GLYPHS.map((glyph) => (
          <g
            key={`${glyph.char}-${glyph.x}`}
            transform={`translate(${glyph.x}, 0) rotate(${glyph.rotateDeg} 22 32)`}
          >
            <path
              d={glyph.path}
              fill="none"
              stroke="#1f1916"
              strokeWidth="9.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={glyph.path}
              fill="none"
              stroke="#1f1916"
              strokeWidth="2.2"
              strokeLinecap="round"
              transform="translate(2.5, -2)"
              opacity="0.35"
            />
          </g>
        ))}
        <g transform={`translate(${EZUMO_WORDMARK_RAW_WIDTH - 8}, 16) rotate(-42) scale(0.55)`}>
          <polygon points="0,0 10,-4.5 10,4.5" fill="#1f1916" />
          <polygon points="6,-3 20,-8 20,8 6,3" fill="#f3d5a5" stroke="#1f1916" strokeWidth="2.8" />
          <rect
            x="20"
            y="-8"
            width="32"
            height="16"
            fill="#f5b82e"
            stroke="#1f1916"
            strokeWidth="3"
          />
          <rect
            x="52"
            y="-8"
            width="7"
            height="16"
            fill="#d6d3d1"
            stroke="#1f1916"
            strokeWidth="2.6"
          />
          <path
            d="M59 -8 L66 -8 C70 -8 72 -5 72 0 C72 5 70 8 66 8 L59 8 Z"
            fill="#ef6b6b"
            stroke="#1f1916"
            strokeWidth="2.8"
          />
        </g>
      </g>

      {/* Tilted hand-drawn vermilion hanko stamp */}
      <g transform={`rotate(-6 ${stampX + stampSize / 2} ${15 + stampSize / 2})`}>
        <rect
          x={stampX}
          y={15}
          width={stampSize}
          height={stampSize}
          rx={4}
          fill="#c62828"
          stroke="#8f1a1a"
          strokeWidth="1.6"
        />
        <rect
          x={stampX + 2.2}
          y={17.2}
          width={stampSize - 4.4}
          height={stampSize - 4.4}
          rx={2.5}
          fill="none"
          stroke="rgba(255,253,248,0.4)"
          strokeWidth="0.9"
          strokeDasharray="4 1.5"
        />
        <text
          x={stampX + stampSize / 2}
          y={25.5}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="12"
          fontWeight="900"
          fill="#fffdf8"
          fontFamily="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP',Georgia,serif"
        >
          {BRAND_STAMP_CHAR}
        </text>
      </g>
    </svg>
  );
}
