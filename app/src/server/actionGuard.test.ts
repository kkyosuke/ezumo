import { describe, expect, test } from "bun:test";
import {
  ActionGuardError,
  assertActionInputRecord,
  assertSamePageAction,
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

  test("rejects cross-site, mismatched referer path, and invalid input records", async () => {
    expect(() => assertActionInputRecord("not-object")).toThrow(ActionGuardError);
    expect(() => assertActionInputRecord([])).toThrow(ActionGuardError);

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
  });
});
