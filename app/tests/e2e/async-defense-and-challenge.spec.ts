import { expect, type Page, test } from "@playwright/test";

async function assertU1Viewport(page: Page) {
  const metrics = await page.evaluate(() => {
    const noHorizontalOverflow =
      document.documentElement.scrollWidth <= document.documentElement.clientWidth;
    const noVerticalOverflow =
      document.documentElement.scrollHeight <= document.documentElement.clientHeight;
    let minFontPx = Infinity;
    for (const el of document.querySelectorAll("h1, h2, h3, p, span, a, button, output, div")) {
      if (!el.textContent?.trim()) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const size = Number.parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(size) && size < minFontPx) {
        minFontPx = size;
      }
    }
    let minTouchPx = Infinity;
    for (const el of document.querySelectorAll("a, button")) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        minTouchPx = Math.min(minTouchPx, rect.width, rect.height);
      }
    }
    return { noHorizontalOverflow, noVerticalOverflow, minFontPx, minTouchPx };
  });

  expect(metrics.noHorizontalOverflow).toBe(true);
  expect(metrics.noVerticalOverflow).toBe(true);
  expect(metrics.minFontPx).toBeGreaterThanOrEqual(12);
  expect(metrics.minTouchPx).toBeGreaterThanOrEqual(44);
}

async function drawSimpleRikishi(page: Page, shikona: string, author: string) {
  const canvas = page.getByTestId("draw-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    const y = box.y + box.height * 0.82;
    await page.mouse.move(box.x + box.width * 0.15, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) {
      await page.mouse.move(box.x + box.width * (0.15 + (0.7 * i) / 8), y);
    }
    await page.mouse.up();
  }
  await page.getByTestId("draw-complete-btn").click();
  await page.getByRole("textbox", { name: /しこ名/ }).fill(shikona);
  await page.getByRole("textbox", { name: /親方名/ }).fill(author);
  await page.getByTestId("start-battle-btn").click();
}

test.describe("S7 My Beya offline defense logs, S8 /c/[rikishiId] 1-tap challenge, and PWA/SEO", () => {
  test("delivers cross-user offline defense notification, replay link, unread clear, and strict session isolation", async ({
    browser,
  }) => {
    const ctxA = await browser.newContext({ viewport: { width: 360, height: 667 } });
    const ctxB = await browser.newContext({ viewport: { width: 360, height: 667 } });

    try {
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      // 1. Player A registers Rikishi A ("防衛テスト丸") and extracts its /c/<id> challenge link
      await pageA.goto("/draw?mode=streak");
      await drawSimpleRikishi(pageA, "防衛テスト丸", "親方A");
      await expect(pageA).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
      await pageA.getByTestId("skip-battle-btn").click();

      const intentUrl =
        (await pageA.getByTestId("share-x-btn").getAttribute("data-share-url")) ?? "";
      const challengeUrl = new URL(intentUrl).searchParams.get("url") ?? "";
      expect(challengeUrl).toMatch(/\/c\/rk_/);
      const challengePath = new URL(challengeUrl).pathname;

      // Player A visits S7 /my-beya and confirms their rikishi appears cleanly with 0 unread defenses
      const beyaRes = await pageA.goto("/my-beya");
      expect(beyaRes?.status()).toBe(200);
      expect(beyaRes?.headers()["cache-control"]).toContain("no-store");
      expect(beyaRes?.headers().vary?.toLowerCase()).toContain("cookie");
      await assertU1Viewport(pageA);
      await pageA.getByRole("tab", { name: /自分の力士/ }).click();
      const myRow = pageA.getByTestId("my-rikishi-row").filter({ hasText: "防衛テスト丸" });
      await expect(myRow).toBeVisible();
      await myRow.getByTestId("beya-qr-btn").click();
      await expect(pageA.getByTestId("challenge-qr-svg")).toBeVisible();
      await expect(pageA.getByTestId("challenge-qr-url")).toContainText(challengePath);
      await pageA.getByRole("button", { name: "閉じる" }).click();

      // 2. Player B (fresh unauthenticated context) opens S8 /c/<rikishiAId>
      const s8Res = await pageB.goto(challengePath);
      expect(s8Res?.status()).toBe(200);
      await expect(pageB).toHaveTitle(/防衛テスト丸.*\|\s*ezumo$/);
      await expect(pageB.getByTestId("challenge-target-name")).toHaveText("防衛テスト丸");
      const ogUrl = await pageB.locator('meta[property="og:url"]').getAttribute("content");
      expect(ogUrl).toBe(`http://127.0.0.1:8788${challengePath}`);
      const ogSiteName = await pageB
        .locator('meta[property="og:site_name"]')
        .getAttribute("content");
      expect(ogSiteName).toBe("ezumo");
      const rikishiId = challengePath.replace(/^\/c\//, "");
      const expectedOgImage = `http://127.0.0.1:8788/og/${rikishiId}.png`;
      await expect(pageB.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        expectedOgImage,
      );
      await expect(pageB.locator('meta[name="twitter:card"]')).toHaveAttribute(
        "content",
        "summary_large_image",
      );
      const dynamicOgRes = await pageB.request.get(`/og/${rikishiId}.png`);
      expect(dynamicOgRes.status()).toBe(200);
      expect(dynamicOgRes.headers()["content-type"]).toContain("image/png");
      expect(dynamicOgRes.headers()["cache-control"]).toContain("public");
      expect(dynamicOgRes.headers()["cache-control"]).toContain("s-maxage=3600");
      expect(dynamicOgRes.headers()["x-content-type-options"]).toBe("nosniff");
      expect(dynamicOgRes.headers()["set-cookie"]).toBeUndefined();
      const dynamicOgBytes = await dynamicOgRes.body();
      expect(
        dynamicOgBytes
          .subarray(0, 8)
          .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      ).toBe(true);
      expect(dynamicOgBytes.readUInt32BE(16)).toBe(1200);
      expect(dynamicOgBytes.readUInt32BE(20)).toBe(630);
      await assertU1Viewport(pageB);
      const ctaBox = await pageB.getByTestId("challenge-accept-cta").boundingBox();
      expect(ctaBox?.height ?? 0).toBeGreaterThanOrEqual(64);
      // Verify QR modal works on S8 Challenge LP too
      await pageB.getByTestId("challenge-qr-btn").click();
      await expect(pageB.getByTestId("challenge-qr-svg")).toBeVisible();
      await pageB.getByRole("button", { name: "閉じる" }).click();
      // Visiting S8 as guest must NOT mint cookies
      expect(await ctxB.cookies()).toHaveLength(0);

      // Player B 1-taps into S3 challenge mode and battles Player A's Rikishi
      await pageB.getByTestId("challenge-accept-cta").click();
      await expect(pageB).toHaveURL(new RegExp(`/draw\\?mode=challenge&target=rk_`));
      await expect(pageB.getByTestId("draw-mode-caption")).toContainText("防衛テスト丸");

      await drawSimpleRikishi(pageB, "特攻チャレンジャー", "親方B");
      await expect(pageB).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
      await expect(pageB.getByTestId("battle-west-name")).toHaveText("防衛テスト丸");
      const defenseMatchPath = new URL(pageB.url()).pathname;

      // 3. Player A returns to "/" -> dismiss opening splash if active, unread defense badge shows "1" on bottom My Beya CTA!
      await pageA.goto("/");
      const splashSkipA = pageA.getByTestId("skip-splash-btn");
      if (await splashSkipA.isVisible().catch(() => false)) {
        await splashSkipA.click();
      }
      await expect(pageA.getByTestId("opening-splash")).toBeHidden();
      await expect(pageA.getByTestId("unread-defense-badge")).toHaveText("1", { timeout: 8000 });

      // Player A opens S7 /my-beya -> wait for POST /api/me/beya mark-read 200, verify log & replay link
      const markReadPromise = pageA.waitForResponse(
        (res) => res.url().endsWith("/api/me/beya") && res.request().method() === "POST",
      );
      await pageA.getByRole("link", { name: /マイ部屋/ }).click();
      await expect(pageA).toHaveURL(/\/my-beya$/);
      const markReadRes = await markReadPromise;
      expect(markReadRes.status()).toBe(200);

      await expect(pageA.getByTestId("beya-summary")).toContainText("新着の留守番防衛 1件");
      const defenseRow = pageA
        .getByTestId("defense-log-row")
        .filter({ hasText: "特攻チャレンジャー" });
      await expect(defenseRow).toBeVisible();

      // Clicking replay opens the exact defense match!
      await defenseRow.getByRole("link", { name: /リプレイ/ }).click();
      await expect(pageA).toHaveURL(new RegExp(`${defenseMatchPath}$`));
      await expect(pageA.getByTestId("battle-stage-canvas")).toBeVisible();

      // Returning to /my-beya confirms unread count has been cleared to 0
      await pageA.goto("/my-beya");
      await expect(pageA.getByTestId("beya-summary")).toContainText("留守番防衛の戦績");
      await expect(pageA.getByTestId("unread-defense-badge")).toHaveCount(0);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("serves real 404 for unknown /c/[rikishiId] and dynamic PWA manifest, robots.txt, and sitemap.xml", async ({
    request,
    page,
  }) => {
    const missing = await page.goto("/c/nonexistent_rikishi_999");
    expect(missing?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();

    const missingOg = await request.get("/og/nonexistent_rikishi_999.png");
    expect(missingOg.status()).toBe(404);
    expect(missingOg.headers()["cache-control"]).toContain("no-store");

    const invalidOg = await request.get("/og/bad.id!");
    expect(invalidOg.status()).toBe(400);
    expect(invalidOg.headers()["cache-control"]).toContain("no-store");

    const doubleExtOg = await request.get("/og/bad.png.png");
    expect(doubleExtOg.status()).toBe(400);
    expect(doubleExtOg.headers()["cache-control"]).toContain("no-store");

    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      display: string;
      orientation: string;
    };
    expect(manifestJson.name).toContain("ezumo");
    expect(manifestJson.name).toContain("イラスト紙相撲");
    expect(manifestJson.short_name).toBe("ezumo");
    expect(manifestJson.display).toBe("standalone");
    expect(manifestJson.orientation).toBe("portrait");

    // Verify dynamic runtime origin resolution (not statically baked) and host-spoofing resistance
    const robotsPlain = await (await request.get("/robots.txt")).text();
    expect(robotsPlain).toContain("Allow: /og/");
    expect(robotsPlain).toContain("Disallow: /api/");
    expect(robotsPlain).toContain("Disallow: /my-beya");
    expect(robotsPlain).toContain("Sitemap: http://127.0.0.1:8788/sitemap.xml");

    const robotsHttps = await (
      await request.get("/robots.txt", {
        headers: { "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" },
      })
    ).text();
    expect(robotsHttps).toContain("Sitemap: https://127.0.0.1:8788/sitemap.xml");
    expect(robotsHttps).not.toContain("evil.example");

    const sitemapHttps = await (
      await request.get("/sitemap.xml", {
        headers: { "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" },
      })
    ).text();
    expect(sitemapHttps).toContain("<loc>https://127.0.0.1:8788/yokozuna</loc>");
    expect(sitemapHttps).toContain("<loc>https://127.0.0.1:8788/banzuke</loc>");
    expect(sitemapHttps).toContain("<loc>https://127.0.0.1:8788/draw</loc>");
    expect(sitemapHttps).not.toContain("evil.example");
  });
});
