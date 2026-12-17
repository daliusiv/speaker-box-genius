import { defineConfig, devices } from "@playwright/test";

/**
 * Visual regression for the UI kit (/ui/): Chromium on Linux only, so the stored screenshots
 * are Linux ones (`pnpm test:ui:update` rewrites them; commit the PNGs it changes).
 *
 * On CI the tests run against the built app (`vite preview`; the workflow builds it first): pages
 * load in one request instead of a few hundred unbundled modules, which took 40% off the run, and
 * it is the code that ships. Locally they run against the dev server, so no build is needed.
 */
// E2E_PORT lets parallel local runs (two worktrees) each start their own server (`E2E_PORT=4180 pnpm shots …`).
const PORT = Number(process.env.E2E_PORT) || 4179;

export default defineConfig({
  testDir: "e2e",
  // One baseline per screenshot, for Linux CI (no platform in the name).
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Fixed on CI: Playwright's default is half the cores, so a runner given fewer cores silently
  // ran one worker and took twice as long.
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      // Anti-aliasing differs a hair between machines; a real change moves far more pixels.
      maxDiffPixelRatio: 0.002,
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-GB",
    timezoneId: "UTC",
    // The next-step line (#915) is hidden for the suite, as for a browser that pressed "Hide the
    // steps"; journey.spec.ts opens the app without this note.
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: "sbg.journey-hidden", value: "1" }] }] },
    // The built app registers its service worker, whose requests page.route() can't answer (the
    // picker tests' own driver index then never arrives).
    serviceWorkers: "block",
  },
  projects: [
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: `pnpm exec vite ${process.env.CI ? "preview " : ""}--port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/ui/`,
    // A server already on the port may be another worktree's (its app, not this one's), so it is
    // used only when asked for (`E2E_REUSE=1`, e.g. your own `vite --port 4179` left running);
    // otherwise Playwright stops with "port already used" instead of testing the wrong code.
    reuseExistingServer: !process.env.CI && process.env.E2E_REUSE === "1",
    timeout: 60_000,
  },
});
