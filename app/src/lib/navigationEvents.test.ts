import { describe, expect, test } from "bun:test";
import {
  normalizeRouteKey,
  notifyNavigationEnd,
  notifyNavigationStart,
  resolveInternalNavigationLabel,
  resolveRouteLoadingLabel,
} from "./navigationEvents";

describe("navigationEvents", () => {
  test("resolves route-specific Japanese loading labels for all app screens", () => {
    expect(resolveRouteLoadingLabel("/draw")).toBe("お絵描きスタジオを準備中…");
    expect(resolveRouteLoadingLabel("/yokozuna")).toBe("現横綱を呼び出し中…");
    expect(resolveRouteLoadingLabel("/banzuke")).toBe("番付・王座リレーを開いています…");
    expect(resolveRouteLoadingLabel("/my-beya")).toBe("マイ部屋を開いています…");
    expect(resolveRouteLoadingLabel("/battle/mt_abc123")).toBe("土俵へ入場中…");
    expect(resolveRouteLoadingLabel("/c/rk_abc123")).toBe("挑戦状を開いています…");
    expect(resolveRouteLoadingLabel("/")).toBe("土俵を準備中…");
    expect(resolveRouteLoadingLabel("/unknown")).toBe("土俵を準備中…");
  });

  test("normalizes route keys identically across encoded spaces, valueless params, and trailing ampersands", () => {
    const a = new URL("https://ezumo.kyosuke.dev/draw?mode=streak&q=a%20b&flag&");
    const b = new URL("https://ezumo.kyosuke.dev/draw?mode=streak&q=a+b&flag=");
    expect(normalizeRouteKey(a.pathname, a.searchParams)).toBe(
      normalizeRouteKey(b.pathname, b.searchParams),
    );
    expect(normalizeRouteKey("/", new URLSearchParams())).toBe("/");
  });

  test("resolves internal anchor navigations and ignores same-URL, hash, external, non-http, and disabled links", () => {
    const base = {
      targetAttr: "",
      hasDownload: false,
      ariaDisabled: null,
      currentHref: "https://ezumo.kyosuke.dev/draw?mode=streak&q=a%20b&flag",
      currentRouteKey: normalizeRouteKey("/draw", new URLSearchParams("mode=streak&q=a+b&flag=")),
    };

    // Valid internal route changes
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/yokozuna?class=heavy",
        resolvedHref: "https://ezumo.kyosuke.dev/yokozuna?class=heavy",
      }),
    ).toBe("現横綱を呼び出し中…");
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/banzuke",
        resolvedHref: "https://ezumo.kyosuke.dev/banzuke",
        targetAttr: "_SELF",
      }),
    ).toBe("番付・王座リレーを開いています…");

    // Same normalized URL (even with raw %20, valueless ?flag, or trailing &) must be ignored
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/draw?mode=streak&q=a%20b&flag&",
        resolvedHref: "https://ezumo.kyosuke.dev/draw?mode=streak&q=a%20b&flag&",
      }),
    ).toBeNull();

    // Hash-only, external, non-http (blob/javascript/mailto), _blank, download, and aria-disabled links
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "  #rules ",
        resolvedHref: "https://ezumo.kyosuke.dev/draw#rules",
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "https://x.com/intent/post",
        resolvedHref: "https://x.com/intent/post",
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "blob:https://ezumo.kyosuke.dev/1234",
        resolvedHref: "blob:https://ezumo.kyosuke.dev/1234",
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "mailto:test@example.com",
        resolvedHref: "mailto:test@example.com",
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/yokozuna",
        resolvedHref: "https://ezumo.kyosuke.dev/yokozuna",
        targetAttr: "_blank",
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/yokozuna",
        resolvedHref: "https://ezumo.kyosuke.dev/yokozuna",
        hasDownload: true,
      }),
    ).toBeNull();
    expect(
      resolveInternalNavigationLabel({
        ...base,
        hrefAttr: "/yokozuna",
        resolvedHref: "https://ezumo.kyosuke.dev/yokozuna",
        ariaDisabled: "true",
      }),
    ).toBeNull();
  });

  test("notifyNavigationStart and notifyNavigationEnd are safe no-ops in headless SSR environments", () => {
    expect(() => notifyNavigationStart("立ち合い準備中…")).not.toThrow();
    expect(() => notifyNavigationEnd()).not.toThrow();
  });
});
