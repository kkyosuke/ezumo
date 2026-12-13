import { describe, expect, test } from "bun:test";
import {
  ActionGuardError,
  assertActionInputRecord,
  assertSamePageAction,
  resolveRequestOriginFromHeaders,
  verifySamePageGetRequest,
  verifySamePageRequestHeaders,
} from "./actionGuard";
import { issuePageActionToken } from "./actionToken";

const SECRET = "g".repeat(32);

describe("actionGuard", () => {
  test("passes full 3-layer verification for matching origin, referer path, fetch metadata, and token", async () => {
    const now = 1_700_000_000_000;
    const token = await issuePageActionToken({
      scope: "draw",
      pagePath: "/draw",
      origin: "https://paper-sumo.kyosuke.dev",
      nowMs: now,
      secret: SECRET,
    });

    const headers = new Headers({
      host: "paper-sumo.kyosuke.dev",
      origin: "https://paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/draw?mode=yokozuna",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
    });

    const payload = await assertSamePageAction({
      pageToken: token,
      expectedScope: "draw",
      expectedPagePath: "/draw",
      headerStore: headers,
      configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      nowMs: now + 500,
      secret: SECRET,
    });
    expect(payload.scope).toBe("draw");
  });

  test("rejects missing/mismatched origin, referer, fetch metadata, host spoofing, and expired/tampered tokens", async () => {
    expect(() => assertActionInputRecord("not-object")).toThrow(ActionGuardError);
    expect(() => assertActionInputRecord([])).toThrow(ActionGuardError);

    expect(
      resolveRequestOriginFromHeaders(
        new Headers({ host: "a.example", "x-forwarded-host": "b.example" }),
        undefined,
      ),
    ).toBeNull();

    const missingOrigin = new Headers({
      host: "paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/draw",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
    });
    expect(
      verifySamePageRequestHeaders(missingOrigin, "/draw", {
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      }).ok,
    ).toBe(false);

    const badFetchMode = new Headers({
      host: "paper-sumo.kyosuke.dev",
      origin: "https://paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/draw",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "navigate",
    });
    expect(
      verifySamePageRequestHeaders(badFetchMode, "/draw", {
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      }).ok,
    ).toBe(false);

    const wrongPathHeaders = new Headers({
      host: "paper-sumo.kyosuke.dev",
      origin: "https://paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/banzuke",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
    });
    expect(
      verifySamePageRequestHeaders(wrongPathHeaders, "/draw", {
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      }).ok,
    ).toBe(false);

    const badDestGet = new Headers({
      host: "paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/",
      "sec-fetch-site": "same-origin",
      "sec-fetch-dest": "document",
    });
    expect(
      verifySamePageGetRequest(badDestGet, "/", {
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      }).ok,
    ).toBe(false);

    const crossSiteGet = new Headers({
      host: "paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/",
      "sec-fetch-site": "cross-site",
      "sec-fetch-dest": "empty",
    });
    expect(
      verifySamePageGetRequest(crossSiteGet, "/", {
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
      }).ok,
    ).toBe(false);

    const now = 1_700_000_000_000;
    const expiredToken = await issuePageActionToken({
      scope: "draw",
      pagePath: "/draw",
      origin: "https://paper-sumo.kyosuke.dev",
      ttlMs: 1000,
      nowMs: now,
      secret: SECRET,
    });
    const validHeaders = new Headers({
      host: "paper-sumo.kyosuke.dev",
      origin: "https://paper-sumo.kyosuke.dev",
      referer: "https://paper-sumo.kyosuke.dev/draw",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
    });
    await expect(
      assertSamePageAction({
        pageToken: expiredToken,
        expectedScope: "draw",
        expectedPagePath: "/draw",
        headerStore: validHeaders,
        configuredSiteOrigin: "https://paper-sumo.kyosuke.dev",
        nowMs: now + 5000,
        secret: SECRET,
      }),
    ).rejects.toThrow(ActionGuardError);
  });
});
