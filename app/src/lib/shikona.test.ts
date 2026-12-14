import { describe, expect, test } from "bun:test";
import {
  buildRevengeShikona,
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

  test("builds incremented revenge shikona strictly within MAX_SHIKONA_LENGTH", () => {
    expect(buildRevengeShikona("防衛テスト丸")).toBe("防衛テスト丸改");
    expect(buildRevengeShikona("防衛テスト丸改")).toBe("防衛テスト丸改2");
    expect(buildRevengeShikona("防衛テスト丸改2")).toBe("防衛テスト丸改3");
    expect(buildRevengeShikona("防衛テスト丸改99")).toBe("防衛テスト丸改99");
    expect(buildRevengeShikona("   ", 7)).toBe(generateRandomShikona(7));

    const maxLenBase = "あ".repeat(MAX_SHIKONA_LENGTH);
    const versioned = buildRevengeShikona(maxLenBase);
    expect(versioned.endsWith("改")).toBe(true);
    expect(Array.from(versioned).length).toBe(MAX_SHIKONA_LENGTH);

    const versioned2 = buildRevengeShikona(versioned);
    expect(versioned2.endsWith("改2")).toBe(true);
    expect(Array.from(versioned2).length).toBe(MAX_SHIKONA_LENGTH);
  });
});
