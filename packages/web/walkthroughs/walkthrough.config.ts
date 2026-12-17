import { defineConfig, devices } from "@playwright/test";

/**
 * Walkthroughs: scripted tours of the built app that screenshot every step for a reviewer (Claude
 * or Dalius) to look at, instead of clicking through the dev preview by hand. Not tests and not
 * run on CI: a step passes when its screenshot shows what its `expect` line says, judged by eye.
 * `pnpm walkthrough` builds nothing; build first (see scripts/walkthrough.ts).
 *
 * Browsers start fresh (no hidden next-step line), as a first visit does. Desktop matches
 * Dalius's laptop (1366 wide at DPR 1.25); phone is 390 with touch.
 */
const PORT = 4181;

export default defineConfig({
  testDir: ".",
  testMatch: "*.walk.ts",
  outputDir: "../walkthrough-out/.pw",
  fullyParallel: true,
  retries: 0,
  workers: process.env.WALK_WORKERS ? Number(process.env.WALK_WORKERS) : 2,
  timeout: 120_000,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-GB",
    timezoneId: "Europe/London",
    serviceWorkers: "block",
    actionTimeout: 15_000,
    ...(process.env.WALK_CHROME ? { launchOptions: { executablePath: process.env.WALK_CHROME } } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1.25 } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  ],
  webServer: {
    // The built app (dist), as the preview Worker serves it.
    command: `pnpm exec vite preview --port ${PORT} --strictPort`,
    cwd: "..",
    url: `http://localhost:${PORT}/app/`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
