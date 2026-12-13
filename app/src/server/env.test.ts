import { describe, expect, test } from "bun:test";
import {
  resolveBetterAuthSecret,
  resolveGoogleOAuthCredentials,
  resolveServerRuntimeEnvFromBindings,
  validateRuntimeSecret,
} from "./env";

describe("server/env", () => {
  test("validates runtime secrets >= 32 non-whitespace chars", () => {
    const valid = "a".repeat(32);
    expect(validateRuntimeSecret("TEST_SECRET", valid)).toBe(valid);
    expect(() => validateRuntimeSecret("TEST_SECRET", "short")).toThrow(/32/);
    expect(() =>
      validateRuntimeSecret("TEST_SECRET", `${"a".repeat(20)} ${"b".repeat(15)}`),
    ).toThrow(/32/);
  });

  test("falls back to stable per-isolate ephemeral secret when unset", () => {
    const s1 = resolveBetterAuthSecret(null);
    const s2 = resolveBetterAuthSecret(undefined);
    expect(s1).toBe(s2);
    expect(s1.length).toBeGreaterThanOrEqual(32);
  });

  test("enables Google OAuth only when both non-empty non-whitespace credentials exist", () => {
    expect(resolveGoogleOAuthCredentials("id123", "sec456").enabled).toBe(true);
    expect(resolveGoogleOAuthCredentials("id123", "").enabled).toBe(false);
    expect(resolveGoogleOAuthCredentials("id 123", "sec456").enabled).toBe(false);
  });

  test("resolves origin and credentials from Cloudflare bindings over process.env", () => {
    const env = resolveServerRuntimeEnvFromBindings(
      {
        BETTER_AUTH_SECRET: "x".repeat(32),
        BETTER_AUTH_URL: "https://paper-sumo.kyosuke.dev/extra",
      },
      { BETTER_AUTH_URL: "https://ignored.example" },
    );
    expect(env.betterAuthSecret).toBe("x".repeat(32));
    expect(env.betterAuthUrl).toBe("https://paper-sumo.kyosuke.dev");
    expect(env.googleLinkEnabled).toBe(false);
  });
});
