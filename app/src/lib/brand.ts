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
export const EZUMO_WORDMARK_WITH_PENCIL_WIDTH = 255;

export function formatBrandPageTitle(pageTitle: string): string {
  return `${pageTitle} | ${BRAND_NAME}`;
}
