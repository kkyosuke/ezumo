import { expect, test } from "@playwright/test";

test.describe("platform core on local workerd preview + D1", () => {
  test("renders SP 9:16 home screen with security headers and U1 readability/sizing", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["x-frame-options"]).toBe("DENY");
    expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(response?.headers()["permissions-policy"]).toContain("camera=()");
    expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

    await expect(page).toHaveTitle(/ezumo/);

    // Dismiss Concept 01 opening splash cleanly if active on first visit, and verify reload skips it
    const splashSkip = page.getByTestId("skip-splash-btn");
    if (await splashSkip.isVisible().catch(() => false)) {
      await splashSkip.click();
    }
    await expect(page.getByTestId("opening-splash")).toBeHidden();

    // TOP header has NO duplicate 部屋 button; sound toggle stays fixed width on ON <-> OFF
    await expect(page.locator("header").getByRole("link", { name: /マイ部屋/ })).toHaveCount(0);
    const audioBtn = page.getByTestId("header-audio-btn");
    const audioBoxOn = await audioBtn.boundingBox();
    await audioBtn.click();
    await expect(audioBtn).toHaveText("OFF");
    const audioBoxOff = await audioBtn.boundingBox();
    expect(Math.abs((audioBoxOn?.width ?? 0) - (audioBoxOff?.width ?? 0))).toBeLessThanOrEqual(0.5);
    await audioBtn.click();
    await expect(audioBtn).toHaveText("ON");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("top-primary-cta")).toContainText("描いて土俵入り！");
    await expect(page.getByTestId("top-yokozuna-link")).toContainText("横綱・番付を見る");
    await expect(page.getByTestId("top-beya-link")).toContainText("マイ部屋・防衛");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      "http://127.0.0.1:8788/og-home.png",
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
    const ogHomeRes = await page.request.get("/og-home.png");
    expect(ogHomeRes.status()).toBe(200);
    expect(ogHomeRes.headers()["content-type"]).toContain("image/png");
    const ogHomeBytes = await ogHomeRes.body();
    expect(
      ogHomeBytes
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe(true);
    expect(ogHomeBytes.readUInt32BE(16)).toBe(1200);
    expect(ogHomeBytes.readUInt32BE(20)).toBe(630);

    const iconRes = await request.get("/icon.svg");
    expect(iconRes.status()).toBe(200);
    expect(iconRes.headers()["content-type"]).toContain("image/svg+xml");
    const iconSvg = await iconRes.text();
    expect(iconSvg).toContain('viewBox="0 0 128 128"');
    expect(iconSvg).toContain("#f5b82e");

    const layoutCheck = await page.evaluate(() => {
      const noHorizontalOverflow =
        document.documentElement.scrollWidth <= document.documentElement.clientWidth;
      const noVerticalOverflow =
        document.documentElement.scrollHeight <= document.documentElement.clientHeight;
      const textElements = Array.from(
        document.querySelectorAll("h1, h2, h3, p, span, a, button, div"),
      );
      let minFontPx = Infinity;
      for (const el of textElements) {
        if (!el.textContent?.trim()) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const size = Number.parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(size) && size < minFontPx) {
          minFontPx = size;
        }
      }
      const interactiveEls = Array.from(document.querySelectorAll("a, button"));
      let minTouchPx = Infinity;
      for (const el of interactiveEls) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          minTouchPx = Math.min(minTouchPx, rect.width, rect.height);
        }
      }
      const ctaEl = document.querySelector('[data-testid="top-primary-cta"]');
      const mainCtaHeight = ctaEl ? ctaEl.getBoundingClientRect().height : 0;
      return { noHorizontalOverflow, noVerticalOverflow, minFontPx, minTouchPx, mainCtaHeight };
    });

    expect(layoutCheck.noHorizontalOverflow).toBe(true);
    expect(layoutCheck.noVerticalOverflow).toBe(true);
    expect(layoutCheck.minFontPx).toBeGreaterThanOrEqual(12);
    expect(layoutCheck.minTouchPx).toBeGreaterThanOrEqual(44);
    expect(layoutCheck.mainCtaHeight).toBeGreaterThanOrEqual(64);

    // Ensure skipped opening splash timers were cleared and do not remount dialog after 1150ms
    await page.waitForTimeout(1250);
    await expect(page.getByTestId("opening-splash")).toHaveCount(0);

    // Hold /yokozuna RSC navigation behind a deterministic gate to verify 0ms loading UI without timing flake
    const yokozunaGateControl: { release?: () => void } = {};
    const yokozunaGate = new Promise<void>((resolve) => {
      yokozunaGateControl.release = resolve;
    });
    await page.route("**/yokozuna**", async (route) => {
      await yokozunaGate;
      await route.continue();
    });

    try {
      // Navigate to /yokozuna and confirm loading UI appears immediately, clears on commit, and never resurrects on back
      await page.getByTestId("top-yokozuna-link").click();
      await expect(page.getByTestId("nav-loading-overlay")).toBeVisible();
      await expect(page.getByTestId("nav-progress-bar")).toBeVisible();
      await expect(page.getByTestId("nav-loading-card")).toContainText("現横綱を呼び出し中…");

      yokozunaGateControl.release?.();
      await expect(page).toHaveURL(/\/yokozuna$/);
      await expect(page.getByTestId("nav-loading-overlay")).toHaveCount(0);
    } finally {
      yokozunaGateControl.release?.();
      await page.unroute("**/yokozuna**");
    }
    await expect(page).toHaveTitle("横綱に挑む | ezumo");
    const brandLink = page.getByRole("link", { name: "ezumo（イラスト紙相撲）トップへ" });
    await expect(brandLink).toBeVisible();
    await expect(brandLink.locator("svg")).toBeVisible();
    const yokoCtaBox = await page.getByTestId("yokozuna-challenge-cta").boundingBox();
    expect(yokoCtaBox?.height ?? 0).toBeGreaterThanOrEqual(64);

    // Navigating back to / must NOT resurrect the prior loading overlay
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("nav-loading-overlay")).toHaveCount(0);
  });

  test("verifies /api/health, Better Auth route allowlist, Vary: Cookie, and zero guest cookies", async ({
    request,
    context,
  }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    expect(health.headers()["cache-control"]).toContain("no-store");
    expect(await health.json()).toEqual({ ok: true, service: "paper-sumo" });

    const anonDirect = await request.post("/api/auth/sign-in/anonymous");
    expect(anonDirect.status()).toBe(403);
    expect(anonDirect.headers()["cache-control"]).toContain("no-store");
    expect(anonDirect.headers().vary?.toLowerCase()).toContain("cookie");

    const unlisted = await request.post("/api/auth/sign-up/email");
    expect(unlisted.status()).toBe(404);

    const wrongMethod = await request.post("/api/auth/get-session");
    expect(wrongMethod.status()).toBe(405);

    const sessionRes = await request.get("/api/auth/get-session");
    expect(sessionRes.status()).toBe(200);
    expect(sessionRes.headers()["cache-control"]).toContain("no-store");
    expect(sessionRes.headers().vary?.toLowerCase()).toContain("cookie");
    expect(await sessionRes.json()).toBeNull();

    const cookies = await context.cookies();
    expect(cookies.length).toBe(0);
  });

  test("returns real 404 on unknown routes", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-route");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();
  });

  test("serves seeded /api/banzuke, guest /api/me/beya, and validates /api/matches/[id] on local D1", async ({
    request,
  }) => {
    const banzukeRes = await request.get("/api/banzuke");
    expect(banzukeRes.status()).toBe(200);
    expect(banzukeRes.headers()["cache-control"]).toContain("no-store");
    const banzuke = (await banzukeRes.json()) as {
      byClass: {
        light: { yokozuna: { id: string } | null; rankings: Array<{ id: string }> };
        mid: { yokozuna: { id: string } | null; rankings: Array<{ id: string }> };
        heavy: { yokozuna: { id: string } | null; rankings: Array<{ id: string }> };
      };
    };
    for (const bucket of [banzuke.byClass.light, banzuke.byClass.mid, banzuke.byClass.heavy]) {
      expect(bucket.yokozuna?.id).toBeTruthy();
      expect(bucket.rankings.length).toBeGreaterThanOrEqual(3);
      expect(bucket.rankings.some((r) => r.id.startsWith("npc_"))).toBe(true);
    }

    const beyaRes = await request.get("/api/me/beya");
    expect(beyaRes.status()).toBe(200);
    expect(beyaRes.headers()["cache-control"]).toContain("no-store");
    expect(beyaRes.headers().vary?.toLowerCase()).toContain("cookie");
    const beya = (await beyaRes.json()) as { authenticated: boolean; unreadDefenses: number };
    expect(beya.authenticated).toBe(false);
    expect(beya.unreadDefenses).toBe(0);

    // POST /api/me/beya rejects missing/cross-origin Origin with 403
    const csrfMissingOrigin = await request.post("/api/me/beya");
    expect(csrfMissingOrigin.status()).toBe(403);

    const csrfCrossOrigin = await request.post("/api/me/beya", {
      headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    });
    expect(csrfCrossOrigin.status()).toBe(403);

    const sameOriginPost = await request.post("/api/me/beya", {
      headers: {
        origin: "http://127.0.0.1:8788",
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "cors",
      },
    });
    expect(sameOriginPost.status()).toBe(200);
    expect(sameOriginPost.headers().vary?.toLowerCase()).toContain("cookie");

    const missingMatch = await request.get("/api/matches/mt_does_not_exist");
    expect(missingMatch.status()).toBe(404);

    const badMatch = await request.get("/api/matches/bad.id!");
    expect(badMatch.status()).toBe(400);
  });
});
