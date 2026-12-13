import { existsSync } from "node:fs";
import { chromium, defineConfig, devices } from "@playwright/test";

const DEFAULT_BASE_URL = "http://127.0.0.1:8788";
const configuredBaseUrl = process.env.E2E_BASE_URL?.trim();
const baseURL = configuredBaseUrl || DEFAULT_BASE_URL;

function resolveChromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROME_PATH) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }
  if (existsSync(chromium.executablePath())) {
    return undefined;
  }
  if (existsSync("/usr/bin/google-chrome")) {
    return "/usr/bin/google-chrome";
  }
  return undefined;
}

const executablePath = resolveChromiumExecutablePath();

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    locale: "ja-JP",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        launchOptions: executablePath ? { executablePath } : undefined,
      },
    },
  ],
  ...(configuredBaseUrl
    ? {}
    : {
        webServer: {
          command: "bun x opennextjs-cloudflare preview -- --port 8788 --ip 127.0.0.1",
          url: `${DEFAULT_BASE_URL}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          stdout: "pipe",
          stderr: "pipe",
        },
      }),
});
