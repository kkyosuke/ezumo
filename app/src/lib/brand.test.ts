import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BRAND_DESCRIPTION,
  BRAND_DOWNLOAD_PREFIX,
  BRAND_HASHTAGS,
  BRAND_HELP_TITLE,
  BRAND_MANIFEST_NAME,
  BRAND_NAME,
  BRAND_STAMP_CHAR,
  BRAND_SUBTITLE,
  BRAND_TITLE_DEFAULT,
  BRAND_TITLE_TEMPLATE,
  EZUMO_EMBLEM_PATHS,
  EZUMO_WORDMARK_GLYPHS,
  EZUMO_WORDMARK_RAW_WIDTH,
  EZUMO_WORDMARK_WITH_PENCIL_WIDTH,
  formatBrandHashtagText,
  formatBrandPageTitle,
} from "./brand";

const ICON_SVG_PATH = resolve(import.meta.dir, "../app/icon.svg");

describe("ezumo brand SSOT and Concept 01 SVG icon contract", () => {
  test("defines consistent ezumo brand strings and non-empty hashtags", () => {
    expect(BRAND_NAME).toBe("ezumo");
    expect(BRAND_SUBTITLE).toBe("イラスト紙相撲");
    expect(BRAND_STAMP_CHAR).toBe("紙");
    expect(BRAND_TITLE_DEFAULT).toContain(BRAND_NAME);
    expect(BRAND_TITLE_DEFAULT).toContain(BRAND_SUBTITLE);
    expect(BRAND_TITLE_TEMPLATE).toBe("%s | ezumo");
    expect(BRAND_MANIFEST_NAME).toContain(BRAND_NAME);
    expect(BRAND_MANIFEST_NAME).toContain(BRAND_SUBTITLE);
    expect(BRAND_DESCRIPTION).toContain(BRAND_NAME);
    expect(BRAND_HELP_TITLE).toContain(BRAND_NAME);
    expect(BRAND_HASHTAGS).toEqual(["ezumo"]);
    expect(formatBrandHashtagText()).toBe("#ezumo");
    expect(BRAND_DOWNLOAD_PREFIX).toBe("ezumo");
    expect(formatBrandPageTitle("番付表")).toBe("番付表 | ezumo");
  });

  test("keeps hand-drawn wordmark and emblem path geometry aligned with BRAND_NAME", () => {
    expect(EZUMO_WORDMARK_GLYPHS.map((g) => g.char).join("")).toBe(BRAND_NAME);
    let cursorX = 0;
    for (const glyph of EZUMO_WORDMARK_GLYPHS) {
      expect(glyph.x).toBe(cursorX);
      expect(glyph.width).toBeGreaterThan(0);
      expect(glyph.path.trim().length).toBeGreaterThan(10);
      cursorX += glyph.width;
    }
    expect(cursorX).toBe(EZUMO_WORDMARK_RAW_WIDTH);
    expect(EZUMO_WORDMARK_WITH_PENCIL_WIDTH).toBeGreaterThanOrEqual(259);
    for (const pathD of Object.values(EZUMO_EMBLEM_PATHS)) {
      expect(pathD.trim().startsWith("M")).toBe(true);
    }
  });

  test("ships Concept 01 app/src/app/icon.svg as a clean, XSS-free 128x128 SVG", () => {
    const svg = readFileSync(ICON_SVG_PATH, "utf8");
    expect(svg.trimStart().startsWith("<svg")).toBe(true);
    expect(svg).toContain('viewBox="0 0 128 128"');
    // Concept 01 visual signature: yellow pencil body, vermilion hanko stamp, and 紙 character
    expect(svg).toContain("#f5b82e");
    expect(svg).toContain("#c62828");
    expect(svg).toContain(`>${BRAND_STAMP_CHAR}</text>`);
    // No clipPath ID reuse or unsafe embedded scripting/external references
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/<foreignObject/i);
    expect(svg).not.toMatch(/on[a-z]+\s*=/i);
    expect(svg).not.toMatch(/javascript:/i);
    expect(svg).not.toMatch(/<clipPath/i);
    expect(svg).not.toMatch(/\b(?:xlink:)?href\s*=/i);
    expect(svg).not.toMatch(/<image\b/i);
    expect(svg).not.toMatch(/<use\b/i);
  });
});
