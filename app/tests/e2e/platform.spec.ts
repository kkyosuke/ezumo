import { expect, test } from "@playwright/test";

test.describe("platform core on local workerd preview + D1", () => {
  test("renders SP 9:16 home screen with security headers and U1 readability", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["x-frame-options"]).toBe("DENY");
    expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

    await expect(page.getByRole("heading", { name: "描いた絵がそのまま力士になる" })).toBeVisible();

    const layoutCheck = await page.evaluate(() => {
      const noHorizontalOverflow =
        document.documentElement.scrollWidth <= document.documentElement.clientWidth;
      const textElements = Array.from(
        document.querySelectorAll("h1, h2, h3, p, span, a, button, div"),
      );
      let minFontPx = Infinity;
      for (const el of textElements) {
        if (!el.textContent?.trim()) continue;
        const size = Number.parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(size) && size < minFontPx) {
          minFontPx = size;
        }
      }
      return { noHorizontalOverflow, minFontPx };
    });

    expect(layoutCheck.noHorizontalOverflow).toBe(true);
    expect(layoutCheck.minFontPx).toBeGreaterThanOrEqual(12);
  });

  test("enforces Better Auth route allowlist and does not mint cookies on guest visits", async ({
    request,
    context,
  }) => {
    const anonDirect = await request.post("/api/auth/sign-in/anonymous");
    expect(anonDirect.status()).toBe(403);
    expect(anonDirect.headers()["cache-control"]).toContain("no-store");

    const unlisted = await request.post("/api/auth/sign-up/email");
    expect(unlisted.status()).toBe(404);

    const wrongMethod = await request.post("/api/auth/get-session");
    expect(wrongMethod.status()).toBe(405);

    const sessionRes = await request.get("/api/auth/get-session");
    expect(sessionRes.status()).toBe(200);
    expect(sessionRes.headers()["cache-control"]).toContain("no-store");
    expect(await sessionRes.json()).toBeNull();

    const cookies = await context.cookies();
    expect(cookies.length).toBe(0);
  });

  test("returns real 404 on unknown routes", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-route");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();
  });
});
