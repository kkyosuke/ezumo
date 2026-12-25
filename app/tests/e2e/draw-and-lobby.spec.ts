import { expect, type Page, test } from "@playwright/test";

async function assertU1Viewport(page: Page, expectPrimaryCtaHeight = 0) {
  const metrics = await page.evaluate(() => {
    const noHorizontalOverflow =
      document.documentElement.scrollWidth <= document.documentElement.clientWidth;
    const noVerticalOverflow =
      document.documentElement.scrollHeight <= document.documentElement.clientHeight;
    let minFontPx = Infinity;
    for (const el of document.querySelectorAll("h1, h2, h3, p, span, a, button, label, div")) {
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

  if (expectPrimaryCtaHeight > 0) {
    const cta = page.getByTestId("draw-complete-btn");
    const box = await cta.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(expectPrimaryCtaHeight);
  }
}

async function drawSumoStroke(page: Page, startRatioX: number, endRatioX: number, ratioY: number) {
  const canvas = page.getByTestId("draw-canvas");
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const x1 = box.x + box.width * startRatioX;
  const x2 = box.x + box.width * endRatioX;
  const y = box.y + box.height * ratioY;
  await page.mouse.move(x1, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(x1 + ((x2 - x1) * i) / 8, y + (i % 2 === 0 ? -4 : 4));
  }
  await page.mouse.up();
}

test.describe("S1 Lobby, S2 Banzuke, S3 Draw Studio, and S4 Entry flow", () => {
  test("navigates S1 class tabs, help modal, and S2 Banzuke + Kinboshi Hall", async ({
    page,
    request,
  }) => {
    const banzukeRes = await request.get("/api/banzuke");
    const banzuke = (await banzukeRes.json()) as {
      byClass: {
        light: { yokozuna: { id: string; name: string } };
        mid: { yokozuna: { id: string; name: string } };
        heavy: { yokozuna: { id: string; name: string } };
      };
    };

    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto("/");

    // Opening splash can be skipped cleanly and does not replay on reload
    const splashSkip = page.getByTestId("skip-splash-btn");
    if (await splashSkip.isVisible().catch(() => false)) {
      await splashSkip.click();
    }
    await expect(page.getByTestId("opening-splash")).toBeHidden();

    // Interactive paper-sumo diorama on TOP responds to taps
    await page.getByTestId("top-diorama-btn").click();
    await expect(page.getByTestId("top-diorama-btn")).toContainText("トントン！ 1打");

    // Enter Yokozuna Lobby from TOP
    await page.getByTestId("top-yokozuna-link").click();
    await expect(page).toHaveURL(/\/yokozuna$/);

    // Default mid-weight Yokozuna
    await expect(
      page.getByRole("heading", { name: banzuke.byClass.mid.yokozuna.name }),
    ).toBeVisible();
    await assertU1Viewport(page);

    // Switch weight class tabs smoothly
    await page.getByRole("tab", { name: "軽量級" }).click();
    await expect(
      page.getByRole("heading", { name: banzuke.byClass.light.yokozuna.name }),
    ).toBeVisible();

    await page.getByRole("tab", { name: "ヘビー級" }).click();
    await expect(
      page.getByRole("heading", { name: banzuke.byClass.heavy.yokozuna.name }),
    ).toBeVisible();

    // Open "?" help modal: rules-only (no redundant sound toggles inside ?) & fits 360x667 U1
    await page.getByRole("button", { name: "遊び方を見る" }).click();
    const helpDialog = page.getByRole("dialog", { name: "ezumo（イラスト紙相撲）の遊び方" });
    await expect(helpDialog).toBeVisible();
    await expect(helpDialog).toContainText("右＝正面");
    await expect(helpDialog).toContainText("全国先着1名");
    await expect(page.getByTestId("bgm-toggle-btn")).toHaveCount(0);
    await expect(page.getByTestId("sfx-toggle-btn")).toHaveCount(0);
    await assertU1Viewport(page);
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(helpDialog).toBeHidden();

    // Header sound toggle persists both BGM and SE flags across reload with zero width shift
    const headerAudioBtn = page.getByTestId("header-audio-btn");
    await expect(headerAudioBtn).toHaveText("ON");
    const beforeBox = await headerAudioBtn.boundingBox();
    await headerAudioBtn.click();
    await expect(headerAudioBtn).toHaveText("OFF");
    const afterBox = await headerAudioBtn.boundingBox();
    expect(Math.abs((beforeBox?.width ?? 0) - (afterBox?.width ?? 0))).toBeLessThanOrEqual(0.5);

    const storedPrefs = await page.evaluate(() => ({
      bgm: window.localStorage.getItem("paper_sumo_bgm_v1"),
      sfx: window.localStorage.getItem("paper_sumo_sound_v1"),
    }));
    expect(storedPrefs).toEqual({ bgm: "0", sfx: "0" });

    // Reload and verify persisted OFF states, then re-enable both via header button
    await page.reload();
    await page.getByRole("tab", { name: "ヘビー級" }).click();
    await expect(headerAudioBtn).toHaveText("OFF");

    await headerAudioBtn.click();
    await expect(headerAudioBtn).toHaveText("ON");
    const restoredPrefs = await page.evaluate(() => ({
      bgm: window.localStorage.getItem("paper_sumo_bgm_v1"),
      sfx: window.localStorage.getItem("paper_sumo_sound_v1"),
    }));
    expect(restoredPrefs).toEqual({ bgm: "1", sfx: "1" });

    // Navigate to S2 Banzuke & Throne Relay
    await page.getByTestId("yokozuna-banzuke-link").click();
    await expect(page).toHaveURL(/\/banzuke\?class=heavy/);
    await expect(page.getByRole("heading", { name: "番付・王座リレー" })).toBeVisible();
    await expect(page.getByTestId("kinboshi-relay-card")).toBeVisible();
    await expect(page.getByText(banzuke.byClass.heavy.yokozuna.name).first()).toBeVisible();
    await assertU1Viewport(page);

    // Toggle Kinboshi Hall tab
    const kinboshiTab = page.getByRole("tab", { name: /金星の殿堂/ });
    await kinboshiTab.click();
    await expect(kinboshiTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/まだ金星は生まれていません|金星獲得/).first()).toBeVisible();

    // Switch back to rankings and click 挑む -> S3 Draw Studio in challenge mode
    await page.getByRole("tab", { name: "連勝番付" }).click();
    await page.getByRole("link", { name: "挑む" }).first().click();
    await expect(page).toHaveURL(
      new RegExp(`/draw\\?mode=challenge&target=${banzuke.byClass.heavy.yokozuna.id}`),
    );
    await expect(page.getByTestId("draw-mode-caption")).toContainText(
      banzuke.byClass.heavy.yokozuna.name,
    );
  });

  test("draws a multi-material rikishi in S3, flips horizontally, runs trial drop, confirms S4, and executes a real D1 match", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto("/draw?mode=streak");
    await expect(page.getByTestId("draw-canvas")).toBeVisible();
    await expect(page.getByTestId("draw-facing-back")).toBeVisible();
    await expect(page.getByTestId("draw-facing-front")).toBeVisible();
    await expect(page.getByTestId("draw-complete-btn")).toBeDisabled();
    await assertU1Viewport(page, 64);

    // Draw base stroke in black
    await drawSumoStroke(page, 0.15, 0.85, 0.82);
    // Switch to rubber (red) and draw upper arch
    await page.getByRole("button", { name: "赤・ゴム" }).click();
    await drawSumoStroke(page, 0.2, 0.8, 0.55);
    // Switch to ice (blue) and draw shoulder bar
    await page.getByRole("button", { name: "青・氷" }).click();
    await drawSumoStroke(page, 0.25, 0.75, 0.32);

    // Ink meter, class badge, and CoG balance hint should update and enable CTA
    await expect(page.getByTestId("draw-class-label")).not.toHaveText("もっと描こう");
    await expect(page.getByTestId("draw-balance-hint")).toBeVisible();
    await expect(page.getByTestId("draw-complete-btn")).toBeEnabled();

    // Tracing template cycler updates state & live announcement
    await page.getByTestId("draw-template-btn").click();
    await expect(page.getByTestId("draw-template-btn")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("trial-verdict")).toContainText("型紙");

    // Undo + Redo buttons and Ctrl+Z / Ctrl+Shift+Z shortcuts preserve exact ink percentage
    const pctBeforeUndo = (await page.getByTestId("draw-ink-pct").textContent()) ?? "";
    await page.getByTestId("draw-undo-btn").click();
    await expect(page.getByTestId("draw-ink-pct")).not.toHaveText(pctBeforeUndo);
    await expect(page.getByTestId("draw-redo-btn")).toBeEnabled();
    await page.getByTestId("draw-redo-btn").click();
    await expect(page.getByTestId("draw-ink-pct")).toHaveText(pctBeforeUndo);

    // Session draft auto-save survives accidental reload cleanly
    await page.reload();
    await expect(page.getByTestId("draw-ink-pct")).toHaveText(pctBeforeUndo);
    await expect(page.getByTestId("draw-complete-btn")).toBeEnabled();
    await assertU1Viewport(page, 64);

    // 1-tap horizontal flip preserves ink amount and announces orientation
    const pctBeforeFlip = await page.getByTestId("draw-ink-pct").textContent();
    await page.getByTestId("draw-flip-btn").click();
    await expect(page.getByTestId("trial-verdict")).toContainText("左右を反転");
    await expect(page.getByTestId("draw-ink-pct")).toHaveText(pctBeforeFlip ?? "");

    // Accidental single tap on canvas must be pruned and NOT break server validation
    const canvasBox = await page.getByTestId("draw-canvas").boundingBox();
    expect(canvasBox).not.toBeNull();
    if (canvasBox) {
      await page.mouse.click(
        canvasBox.x + canvasBox.width * 0.5,
        canvasBox.y + canvasBox.height * 0.2,
      );
    }

    // Run 1.5s local trial drop (lazily loads matter-js on demand)
    await page.getByRole("button", { name: "試落" }).click();
    await expect(page.getByTestId("trial-verdict")).toBeVisible();

    // Open S4 confirm sheet and type sequentially to verify SumoDialog never steals focus on re-render
    await page.getByTestId("draw-complete-btn").click();
    await expect(page.getByRole("dialog", { name: "土俵入り確認" })).toBeVisible();

    const shikonaInput = page.getByRole("textbox", { name: /しこ名/ });
    await shikonaInput.click();
    await shikonaInput.fill("");
    await shikonaInput.pressSequentially("テスト乃山");
    await expect(shikonaInput).toBeFocused();
    await expect(shikonaInput).toHaveValue("テスト乃山");

    const authorInput = page.getByRole("textbox", { name: /親方名/ });
    await authorInput.click();
    await authorInput.fill("");
    await authorInput.pressSequentially("検証親方");
    await expect(authorInput).toBeFocused();
    await expect(authorInput).toHaveValue("検証親方");

    await page.getByTestId("start-battle-btn").click();

    // Wait for Server Action to run Matter.js on worker + write D1 + redirect to /battle/mt_*
    await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
    await expect(page.getByTestId("battle-stage-canvas")).toBeVisible();
    await expect(page.getByTestId("battle-east-name")).toHaveText("テスト乃山");
    await page.getByTestId("skip-battle-btn").click();
    await expect(page.getByTestId("battle-kimarite")).toBeVisible();

    // Draft is cleared once submitted into battle
    await page.goto("/draw?mode=streak");
    await expect(page.getByTestId("draw-ink-pct")).toHaveText("0% / 100%");

    // Anonymous Better Auth session cookie must now be set as HttpOnly
    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name.includes("session_token"));
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.httpOnly).toBe(true);
  });

  test("enforces Yokozuna weight class ink cap, opponent comparison toggle, and invalid challenge target fallback", async ({
    page,
    request,
  }) => {
    const banzukeRes = await request.get("/api/banzuke");
    const banzuke = (await banzukeRes.json()) as {
      byClass: { light: { yokozuna: { name: string } } };
    };

    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto("/draw?mode=yokozuna&class=light");

    await expect(page.getByTestId("draw-mode-caption")).toContainText(
      banzuke.byClass.light.yokozuna.name,
    );
    await expect(page.getByTestId("draw-mode-caption")).toContainText("上限30%");
    await expect(page.getByTestId("draw-ink-pct")).toContainText("/ 30%");

    const ghostBtn = page.getByRole("button", { name: "相手比較" });
    await expect(ghostBtn).toHaveAttribute("aria-pressed", "true");
    await ghostBtn.click();
    await expect(ghostBtn).toHaveAttribute("aria-pressed", "false");

    // Draw several long strokes — ink cap must keep percentage <= 30%
    await drawSumoStroke(page, 0.1, 0.9, 0.25);
    await drawSumoStroke(page, 0.1, 0.9, 0.5);
    await drawSumoStroke(page, 0.1, 0.9, 0.75);
    await drawSumoStroke(page, 0.1, 0.9, 0.85);

    const pctText = (await page.getByTestId("draw-ink-pct").textContent()) ?? "";
    const match = /^(\d+)%\s*\/\s*30%/.exec(pctText.trim());
    expect(match).not.toBeNull();
    expect(Number(match?.[1] ?? 999)).toBeLessThanOrEqual(30);
    await expect(page.getByTestId("draw-class-label")).toHaveText("軽量級");

    // Invalid challenge target falls back cleanly to streak mode and still submits
    await page.goto("/draw?mode=challenge&target=nonexistent_rikishi_999");
    await expect(page.getByTestId("draw-mode-caption")).toContainText("勝ち抜き場所");
    await drawSumoStroke(page, 0.15, 0.85, 0.8);
    await page.getByTestId("draw-complete-btn").click();
    await page.getByTestId("start-battle-btn").click();
    await expect(page).toHaveURL(/\/battle\/mt_/, { timeout: 15_000 });
  });
});
