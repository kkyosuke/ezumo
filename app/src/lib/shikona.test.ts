import { describe, expect, test } from "bun:test";
import {
  DEFAULT_AUTHOR_NAME,
  generateRandomShikona,
  MAX_AUTHOR_LENGTH,
  MAX_SHIKONA_LENGTH,
  normalizeAuthorName,
  normalizeShikona,
} from "./shikona";

describe("shikona", () => {
  test("generates deterministic random shikona when seeded", () => {
    const a = generateRandomShikona(42);
    const b = generateRandomShikona(42);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
  });

  test("sanitizes control chars, trims, bounds length, and falls back cleanly", () => {
    expect(normalizeShikona("  テスト\u0007山  ")).toBe("テスト山");
    expect(normalizeShikona("   ", 1)).toBe(generateRandomShikona(1));
    expect(Array.from(normalizeShikona("あ".repeat(30))).length).toBe(MAX_SHIKONA_LENGTH);

    expect(normalizeAuthorName("  親方  ")).toBe("親方");
    expect(normalizeAuthorName("")).toBe(DEFAULT_AUTHOR_NAME);
    expect(Array.from(normalizeAuthorName("い".repeat(30))).length).toBe(MAX_AUTHOR_LENGTH);
  });
});
