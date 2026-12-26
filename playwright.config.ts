import { defineConfig, devices } from "@playwright/test";

const port = 4322;
const turnstilePort = 4326;
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${port}`;
const turnstileBaseURL =
  process.env.PLAYWRIGHT_TURNSTILE_BASE_URL ??
  `http://127.0.0.1:${turnstilePort}`;
const reuseExistingServer = !process.env.CI;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `pnpm exec astro preview --host 127.0.0.1 --port ${port}`,
      url: baseURL,
      reuseExistingServer,
      timeout: 120_000,
    },
    {
      command: `pnpm exec wrangler dev -c dist/server/wrangler.json --var TURNSTILE_SITEKEY:1x00000000000000000000AA --port ${turnstilePort} --ip 127.0.0.1`,
      url: turnstileBaseURL,
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
});
