import { describe, expect, test } from "bun:test";
import { issuePageActionToken, verifyPageActionToken } from "./actionToken";

const SECRET = "s".repeat(32);

describe("actionToken", () => {
  test("issues and verifies valid HMAC page token bound to scope/path/origin", async () => {
    const now = 1_700_000_000_000;
    const token = await issuePageActionToken({
      scope: "draw",
      pagePath: "/draw",
      origin: "https://paper-sumo.kyosuke.dev",
      nowMs: now,
      secret: SECRET,
    });

    const verified = await verifyPageActionToken({
      token,
      expectedScope: "draw",
      expectedPagePath: "/draw",
      expectedOrigin: "https://paper-sumo.kyosuke.dev",
      nowMs: now + 1000,
      secret: SECRET,
    });
    expect(verified).not.toBeNull();
    expect(verified?.scope).toBe("draw");
    expect(verified?.pagePath).toBe("/draw");
  });

  test("rejects tampered, cross-path, cross-origin, wrong-scope, and expired tokens", async () => {
    const now = 1_700_000_000_000;
    const token = await issuePageActionToken({
      scope: "draw",
      pagePath: "/draw",
      origin: "https://paper-sumo.kyosuke.dev",
      ttlMs: 5000,
      nowMs: now,
      secret: SECRET,
    });

    expect(
      await verifyPageActionToken({
        token: `${token}a`,
        expectedScope: "draw",
        expectedPagePath: "/draw",
        expectedOrigin: "https://paper-sumo.kyosuke.dev",
        nowMs: now + 1000,
        secret: SECRET,
      }),
    ).toBeNull();

    expect(
      await verifyPageActionToken({
        token,
        expectedScope: "battle",
        expectedPagePath: "/draw",
        expectedOrigin: "https://paper-sumo.kyosuke.dev",
        nowMs: now + 1000,
        secret: SECRET,
      }),
    ).toBeNull();

    expect(
      await verifyPageActionToken({
        token,
        expectedScope: "draw",
        expectedPagePath: "/banzuke",
        expectedOrigin: "https://paper-sumo.kyosuke.dev",
        nowMs: now + 1000,
        secret: SECRET,
      }),
    ).toBeNull();

    expect(
      await verifyPageActionToken({
        token,
        expectedScope: "draw",
        expectedPagePath: "/draw",
        expectedOrigin: "https://evil.example",
        nowMs: now + 1000,
        secret: SECRET,
      }),
    ).toBeNull();

    expect(
      await verifyPageActionToken({
        token,
        expectedScope: "draw",
        expectedPagePath: "/draw",
        expectedOrigin: "https://paper-sumo.kyosuke.dev",
        nowMs: now + 10_000,
        secret: SECRET,
      }),
    ).toBeNull();
  });
});
