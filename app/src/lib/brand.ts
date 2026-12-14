/**
 * Single Source of Truth for the "ezumo" (イラスト紙相撲) brand identity
 * and Concept 01 ("描きかけ力士＆えんぴつ") vector wordmark geometry shared by
 * React SVG components and 1280x720 Canvas result cards.
 */

export const BRAND_NAME = "ezumo";
export const BRAND_SUBTITLE = "イラスト紙相撲";
export const BRAND_STAMP_CHAR = "紙";
export const BRAND_TITLE_DEFAULT = `${BRAND_NAME} | 描いた絵がそのまま物理で戦う${BRAND_SUBTITLE}`;
export const BRAND_TITLE_TEMPLATE = `%s | ${BRAND_NAME}`;
export const BRAND_MANIFEST_NAME = `${BRAND_NAME} — 描いた絵が戦う${BRAND_SUBTITLE}`;
export const BRAND_DESCRIPTION =
  "指で描いたイラストがそのまま物理演算で戦うスマホ向け非同期イラスト紙相撲『ezumo』。ログイン不要・10秒で土俵入り、横綱を倒して金星を刻め！";
export const BRAND_HELP_TITLE = `${BRAND_NAME}（${BRAND_SUBTITLE}）の遊び方`;
export const BRAND_HASHTAGS: readonly string[] = [BRAND_NAME];
export const BRAND_DOWNLOAD_PREFIX = "ezumo";

export interface WordmarkGlyphSpec {
  readonly char: string;
  readonly x: number;
  readonly width: number;
  readonly rotateDeg: number;
  readonly path: string;
}

/**
 * Hand-drawn felt-tip "ezumo" letter paths in local 0..64 vertical coordinate space.
 * Zero external font dependency so headers and exported PNG result cards render identically.
 */
export const EZUMO_WORDMARK_GLYPHS: readonly WordmarkGlyphSpec[] = [
  {
    char: "e",
    x: 0,
    width: 43,
    rotateDeg: -3,
    path: "M 7 31 Q 21 28 34 29 C 35 16 28 11 19 12 C 9 13 5 22 6 33 C 7 45 14 51 25 50 C 31 49 35 46 37 42",
  },
  {
    char: "z",
    x: 43,
    width: 42,
    rotateDeg: 2,
    path: "M 7 15 Q 21 13 35 16 L 8 48 Q 22 50 36 47",
  },
  {
    char: "u",
    x: 85,
    width: 44,
    rotateDeg: -2,
    path: "M 9 15 C 8 27 8 38 11 45 C 14 51 22 52 29 47 C 33 44 35 37 35 15 M 35 37 C 35 44 36 49 39 50",
  },
  {
    char: "m",
    x: 129,
    width: 60,
    rotateDeg: 1.5,
    path: "M 8 50 L 9 16 M 9 27 C 13 14 23 13 27 21 C 29 25 29 36 28 50 M 29 27 C 33 14 43 13 47 21 C 49 25 49 36 49 50",
  },
  {
    char: "o",
    x: 189,
    width: 44,
    rotateDeg: -3,
    path: "M 21 13 C 33 12 37 21 36 32 C 35 44 29 51 20 51 C 10 51 6 42 7 31 C 8 20 13 13 21 13 C 27 13 31 15 34 18",
  },
];

export const EZUMO_WORDMARK_RAW_WIDTH = 233;
export const EZUMO_WORDMARK_WITH_PENCIL_WIDTH = 260;

/**
 * Shared Concept 01 ("描きかけ力士＆えんぴつ") stroke paths in 128x128 emblem coordinate space,
 * referenced by both React SVG (EzumoBrandMark) and 1280x720 Canvas (resultCard) to prevent drift.
 */
export const EZUMO_EMBLEM_PATHS = {
  dohyoFill: "M18 93 C28 80 86 79 100 92 C108 99 93 110 58 110 C28 110 11 102 18 93 Z",
  dohyoOutline: "M16 95 C30 82 86 83 102 94 C107 101 88 109 56 108 C27 107 12 101 16 95",
  mawashiFill: "M36 74 Q55 81 73 73 L71 84 Q55 91 37 83 Z",
  topknot: "M47 36 C46 28 53 26 58 28 C63 30 61 36 58 37",
  head: "M42 46 C41 37 49 34 55 34 C63 34 69 39 68 47 C68 54 62 59 54 59 C45 59 41 53 42 46 Z",
  hairline: "M43 43 C47 36 63 36 67 43",
  brows: "M47 45 L53 47.5 M63 45 L58 47.5",
  mouth: "M52 55 Q55.5 53 59 55.5",
  bodyAndArms:
    "M42 54 C30 57 22 65 25 70 C28 73 34 69 37 68 L35 83 C30 88 28 96 31 99 L41 99 C42 94 45 90 49 88 L59 88 C63 90 65 95 67 99 L77 98 C79 93 76 86 71 82 L71 67 C76 67 80 63 83 59",
  mawashiOutline: "M35 74 Q54 81 71 74 M36 82 Q54 89 71 82 M49 81 L51 89 L58 89 L60 81",
  rightShoulderToPencil: "M67 54 C73 55 78 56 82 59",
  sparkles: "M23 30 L27 36 M30 28 L20 35",
} as const;

export function formatBrandPageTitle(pageTitle: string): string {
  return `${pageTitle} | ${BRAND_NAME}`;
}

export function formatBrandHashtagText(): string {
  return BRAND_HASHTAGS.map((tag) => `#${tag.replace(/^#+/, "")}`).join(" ");
}
