import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

async function assertU1Viewport(page: Page, expectMinCtaHeight = 0) {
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

  if (expectMinCtaHeight > 0) {
    const cta = page
      .locator("a, button")
      .filter({ hasText: /次の相手へ|リベンジ|新横綱|番付/ })
      .first();
    const box = await cta.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(expectMinCtaHeight);
  }
}

async function drawWideBaseRikishi(page: Page) {
  const canvas = page.getByTestId("draw-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  const strokes: Array<readonly [number, number, number]> = [
    [0.1, 0.9, 0.88],
    [0.15, 0.85, 0.78],
    [0.25, 0.75, 0.68],
  ];
  for (const [sx, ex, ry] of strokes) {
    const x1 = box.x + box.width * sx;
    const x2 = box.x + box.width * ex;
    const y = box.y + box.height * ry;
    await page.mouse.move(x1, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) {
      await page.mouse.move(x1 + ((x2 - x1) * i) / 8, y);
    }
    await page.mouse.up();
  }
}

test.describe("S5 Auto Battle, S6 Result/Replay, GIF89a export, X Share, and Next Streak loop", () => {
  test("plays S5 auto battle, exports real GIF89a, verifies sanitized X share & guest isolation", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto("/draw?mode=streak");
    await drawWideBaseRikishi(page);
    await page.getByTestId("draw-complete-btn").click();
    await page.getByTestId("start-battle-btn").click();

    await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
    const matchUrl = page.url();

    // S5 live auto battle stage checks (U1 360x667)
    await expect(page.getByTestId("battle-stage-canvas")).toBeVisible();
    await assertU1Viewport(page);

    // Tap cheer visual flourish & wait for clock to tick forward (after opening ritual)
    await page.getByTestId("cheer-btn").click();
    await expect(page.getByTestId("cheer-btn")).toContainText("×1");
    await expect(page.getByTestId("battle-clock")).not.toHaveText("0.0s", { timeout: 5000 });

    // Skip to S6 result view and validate U1 layout + 64px primary CTA + 1-line insight
    await page.getByTestId("skip-battle-btn").click();
    await expect(page.getByTestId("battle-kimarite")).toBeVisible();
    await expect(page.getByTestId("battle-insight-line")).toBeVisible();
    await assertU1Viewport(page, 64);

    // Open battle analysis comparison dialog and verify U1 layout
    await page.getByTestId("battle-analysis-btn").click();
    await expect(page.getByTestId("battle-analysis-body")).toBeVisible();
    await assertU1Viewport(page);
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByTestId("battle-analysis-body")).toBeHidden();

    // Verify replay speed cycler (0.5x -> 1x -> 2x -> 0.5x), Pause/Play toggle, and timeline scrubber
    const speedBtn = page.getByTestId("replay-speed-btn");
    await expect(speedBtn).toHaveText("0.5x");
    await speedBtn.click();
    await expect(speedBtn).toHaveText("1x");
    await speedBtn.click();
    await expect(speedBtn).toHaveText("2x");
    await speedBtn.click();
    await expect(speedBtn).toHaveText("0.5x");

    const pauseBtn = page.getByRole("button", { name: "停止" });
    await pauseBtn.click();
    await expect(page.getByRole("button", { name: "再生" })).toBeVisible();

    const scrubber = page.getByTestId("replay-scrubber");
    await expect(scrubber).toBeVisible();
    await scrubber.fill("0");
    await expect(scrubber).toHaveValue("0");

    // Export decisive 3-second slow-mo highlight GIF and verify GIF89a binary magic bytes!
    const [gifDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("export-gif-btn").click(),
    ]);
    expect(gifDownload.suggestedFilename()).toMatch(/^ezumo-mt_.*\.gif$/);
    const gifPath = await gifDownload.path();
    expect(gifPath).not.toBeNull();
    if (gifPath) {
      const buf = await readFile(gifPath);
      expect(buf.subarray(0, 6).toString("ascii")).toBe("GIF89a");
      expect(buf[buf.length - 1]).toBe(0x3b);
      expect(buf.length).toBeGreaterThan(500);
    }
    await expect(page.getByTestId("battle-status-toast")).toContainText("GIFを保存しました");

    // Verify sanitized X share intent URL (clean /c/<id>, zero session/query leak)
    const shareBtn = page.getByTestId("share-x-btn");
    const intentUrl = (await shareBtn.getAttribute("data-share-url")) ?? "";
    const parsedIntent = new URL(intentUrl);
    expect(parsedIntent.origin).toBe("https://x.com");
    expect(parsedIntent.pathname).toBe("/intent/post");
    expect(parsedIntent.searchParams.get("url")).toMatch(/\/c\/rk_/);
    expect(parsedIntent.searchParams.get("hashtags")).toBe("ezumo");
    expect(intentUrl).not.toContain("session");

    // Open Challenge QR modal on S6 result, verify scannable SVG QR, U1 layout, & downloadable PNG card
    await page.getByTestId("open-qr-btn").click();
    const qrSvg = page.getByTestId("challenge-qr-svg");
    await expect(qrSvg).toBeVisible();
    await assertU1Viewport(page);
    const qrPathD = await qrSvg.locator("path").getAttribute("d");
    expect(qrPathD?.length ?? 0).toBeGreaterThan(80);
    const [qrPngDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("challenge-qr-download-btn").click(),
    ]);
    expect(qrPngDownload.suggestedFilename()).toMatch(/^ezumo-qr-rk_.*\.png$/);
    const qrPngPath = await qrPngDownload.path();
    if (qrPngPath) {
      const qrBuf = await readFile(qrPngPath);
      expect(qrBuf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    }
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(qrSvg).toBeHidden();

    // Trigger X share -> downloads 1280x720 PNG card cleanly without crashing
    const [pngDownload] = await Promise.all([page.waitForEvent("download"), shareBtn.click()]);
    expect(pngDownload.suggestedFilename()).toMatch(/^ezumo-card-mt_.*\.png$/);
    const pngPath = await pngDownload.path();
    if (pngPath) {
      const pngBuf = await readFile(pngPath);
      // PNG 8-byte signature
      expect(Array.from(pngBuf.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(pngBuf.length).toBeGreaterThan(2000);
    }

    // Copy challenge URL & match replay URL feedback
    await page.getByTestId("copy-challenge-btn").click();
    await expect(page.getByTestId("battle-status-toast")).toContainText("挑戦状URL");
    await page.getByTestId("copy-match-url-btn").click();
    await expect(page.getByTestId("battle-status-toast")).toContainText("取組リプレイURL");

    // Direct URL visit from a fresh unauthenticated guest context: replay works, dynamic match OGP PNG 200, NO streak continue button, ZERO cookies minted
    const matchId = new URL(matchUrl).pathname.replace(/^\/battle\//, "");
    const guestContext = await browser.newContext({ viewport: { width: 360, height: 667 } });
    try {
      const guestPage = await guestContext.newPage();
      await guestPage.goto(matchUrl);
      await expect(guestPage.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        `http://127.0.0.1:8788/og/match/${matchId}.png`,
      );
      await expect(guestPage.locator('meta[name="twitter:card"]')).toHaveAttribute(
        "content",
        "summary_large_image",
      );
      const matchOgRes = await guestPage.request.get(`/og/match/${matchId}.png`);
      expect(matchOgRes.status()).toBe(200);
      expect(matchOgRes.headers()["content-type"]).toContain("image/png");
      expect(matchOgRes.headers()["cache-control"]).toContain("s-maxage=86400");
      expect(matchOgRes.headers()["x-content-type-options"]).toBe("nosniff");
      expect(matchOgRes.headers()["set-cookie"]).toBeUndefined();
      const matchOgBytes = await matchOgRes.body();
      expect(
        matchOgBytes
          .subarray(0, 8)
          .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      ).toBe(true);
      expect(matchOgBytes.readUInt32BE(16)).toBe(1200);
      expect(matchOgBytes.readUInt32BE(20)).toBe(630);

      const missingMatchOg = await guestPage.request.get("/og/match/mt_missing_999.png");
      expect(missingMatchOg.status()).toBe(404);
      expect(missingMatchOg.headers()["cache-control"]).toContain("no-store");

      const invalidMatchOg = await guestPage.request.get("/og/match/bad.id!.png");
      expect(invalidMatchOg.status()).toBe(400);
      expect(invalidMatchOg.headers()["cache-control"]).toContain("no-store");

      await expect(guestPage.getByTestId("battle-stage-canvas")).toBeVisible();
      await guestPage.getByTestId("skip-battle-btn").click();
      await expect(guestPage.getByTestId("battle-kimarite")).toBeVisible();
      await expect(guestPage.getByTestId("next-streak-btn")).toHaveCount(0);
      expect(await guestContext.cookies()).toHaveLength(0);
    } finally {
      await guestContext.close();
    }
  });

  test("continues winning streak via nextStreakMatchAction into a fresh /battle/mt_* match", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 667 });

    // Wide low-CoG base vs real top-heavy lightweight NPC (npc_light_stick = 棒人間ノ海)
    let wonFirstMatch = false;
    let firstMatchUrl = "";

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await page.goto("/draw?mode=challenge&target=npc_light_stick");
      await expect(page.getByTestId("draw-mode-caption")).toContainText("棒人間ノ海");
      const canvas = page.getByTestId("draw-canvas");
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        const y = box.y + box.height * 0.88;
        await page.mouse.move(box.x + box.width * 0.12, y);
        await page.mouse.down();
        for (let i = 1; i <= 8; i += 1) {
          await page.mouse.move(box.x + box.width * (0.12 + (0.76 * i) / 8), y);
        }
        await page.mouse.up();
      }
      await page.getByTestId("draw-complete-btn").click();
      await page.getByTestId("start-battle-btn").click();
      await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
      await expect(page.getByTestId("battle-west-name")).toHaveText("棒人間ノ海");
      await page.getByTestId("skip-battle-btn").click();
      if ((await page.getByTestId("next-streak-btn").count()) > 0) {
        wonFirstMatch = true;
        firstMatchUrl = page.url();
        break;
      }
    }

    expect(wonFirstMatch).toBe(true);

    // Click 次の相手へ（連戦チャレンジ！）-> executes page-scoped nextStreakMatchAction -> new match URL!
    await page.getByTestId("next-streak-btn").click();
    await expect(page).not.toHaveURL(firstMatchUrl, { timeout: 15_000 });
    await expect(page).toHaveURL(/\/battle\/mt_/);
    // BattleArena key reset must return cleanly to S5 live playing view!
    await expect(page.getByTestId("skip-battle-btn")).toBeVisible();
    await page.getByTestId("skip-battle-btn").click();
    await expect(page.getByTestId("battle-kimarite")).toBeVisible();
  });

  test("preloads owned rikishi strokes for revenge redraw, enforces over-cap adjustment, and blocks cross-user cloning", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto("/draw?mode=streak");
    await drawWideBaseRikishi(page);
    await page.getByTestId("draw-complete-btn").click();
    await page.getByRole("textbox", { name: /しこ名/ }).fill("微調整ベース丸");
    await page.getByTestId("start-battle-btn").click();
    await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
    await page.getByTestId("skip-battle-btn").click();

    const intentUrl = (await page.getByTestId("share-x-btn").getAttribute("data-share-url")) ?? "";
    const challengePath = new URL(new URL(intentUrl).searchParams.get("url") ?? "").pathname;
    const ownedRikishiId = challengePath.replace(/^\/c\//, "");
    expect(ownedRikishiId).toMatch(/^rk_/);

    // 1. Open S7 My Beya and launch 改良して出陣 -> preloads previous strokes & incremented shikona
    await page.goto("/my-beya");
    await page.getByRole("tab", { name: /自分の力士/ }).click();
    const myCard = page.getByTestId("my-rikishi-row").filter({ hasText: "微調整ベース丸" });
    await expect(myCard).toBeVisible();
    await assertU1Viewport(page);

    await myCard.getByTestId("beya-redraw-btn").click();
    await expect(page).toHaveURL(new RegExp(`/draw\\?mode=streak&base=${ownedRikishiId}$`));
    await assertU1Viewport(page);
    await expect(page.getByTestId("draw-mode-caption")).toContainText("改良元「微調整ベース丸」");

    const preloadedPctText = (await page.getByTestId("draw-ink-pct").textContent()) ?? "";
    const preloadedPct = Number.parseInt(preloadedPctText, 10);
    expect(preloadedPct).toBeGreaterThanOrEqual(40);

    // 2. Undo 1 stroke, add a red-rubber stroke, verify incremented shikona ("微調整ベース丸改"), and battle
    await page.getByRole("button", { name: "戻す", exact: true }).click();
    const afterUndoPct = Number.parseInt(
      (await page.getByTestId("draw-ink-pct").textContent()) ?? "",
      10,
    );
    expect(afterUndoPct).toBeLessThan(preloadedPct);
    expect(afterUndoPct).toBeGreaterThan(0);

    await page.getByRole("button", { name: "赤・ゴム" }).click();
    const canvas = page.getByTestId("draw-canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.55);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.55);
      await page.mouse.up();
    }
    await page.getByTestId("draw-complete-btn").click();
    await expect(page.getByRole("textbox", { name: /しこ名/ })).toHaveValue("微調整ベース丸改");
    await page.getByTestId("start-battle-btn").click();
    await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
    await expect(page.getByTestId("battle-east-name")).toHaveText("微調整ベース丸改");

    // 3. Over-cap preload guard: loading a mid/heavy base into a light-class challenge disables submit until undone
    await page.goto(`/draw?mode=challenge&target=npc_light_stick&base=${ownedRikishiId}`);
    await expect(page.getByTestId("draw-mode-caption")).toContainText("インク超過（上限30%）");
    await expect(page.getByTestId("draw-complete-btn")).toBeDisabled();
    await page.getByRole("button", { name: "戻す", exact: true }).click();
    await page.getByRole("button", { name: "戻す", exact: true }).click();
    await expect(page.getByTestId("draw-complete-btn")).toBeEnabled();

    // 4. Cross-user isolation: another browser context passing ?base=<ownedRikishiId> gets a BLANK canvas & 0 cookies
    const guestCtx = await browser.newContext({ viewport: { width: 360, height: 667 } });
    try {
      const guestPage = await guestCtx.newPage();
      const drawRes = await guestPage.goto(`/draw?mode=streak&base=${ownedRikishiId}`);
      expect(drawRes?.status()).toBe(200);
      expect(drawRes?.headers().vary?.toLowerCase()).toContain("cookie");
      await expect(guestPage.getByTestId("draw-ink-pct")).toHaveText("0% / 100%");
      await expect(guestPage.getByTestId("draw-mode-caption")).not.toContainText("微調整ベース丸");
      expect(await guestCtx.cookies()).toHaveLength(0);
    } finally {
      await guestCtx.close();
    }
  });
});
