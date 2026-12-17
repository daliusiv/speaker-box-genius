/**
 * The guides' pictures of the app (site/img/, committed), from the built app with the guides' own
 * examples, so they can be retaken after a UI change:
 *
 *   pnpm build                        (or: build:db + web build + build:site)
 *   pnpm shots:guides [--chrome <path>] [--base http://localhost:4182] [--out <folder>] [--only ts-editor,winisd-charts]
 *
 * Serves packages/web/dist itself (vite preview) unless --base is given. A picture is an element of
 * the page at 2× (1.5× for the design assistant), so its numbers are the app's: when one changes,
 * the guide's caption and alt text have to follow.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { encodeSharedShort, USES, type AssistantBox, type AssistantGoal } from "../src/assistant.ts";
import { encodeStateShort } from "../src/state.ts";
import { EXAMPLES } from "../../../site/examples.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const web = fileURLToPath(new URL("..", import.meta.url));
const OUT = opt("--out") ?? fileURLToPath(new URL("../../../site/img/", import.meta.url));
const PORT = 4182;
const only = opt("--only")?.split(",");
const wanted = (...names: string[]) => !only || names.some((n) => only.includes(n));

const noToast = (page: Page) => page.locator(".toast-close").click({ timeout: 600 }).catch(() => {});

/** The app on a design (or the start screen), with the steps, notices and toasts out of the way. */
async function open(page: Page, base: string, hash: string, view = "") {
  // A blank page first: going to the same address with another # doesn't reload the app.
  await page.goto("about:blank");
  await page.goto(`${base}/app/${view}#${hash}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Steps" }).first().click({ timeout: 800 }).then(() => page.getByRole("menuitem", { name: "Hide the steps" }).click()).catch(() => {});
  await page.getByRole("button", { name: "Close", exact: true }).first().click({ timeout: 600 }).catch(() => {});
  await noToast(page);
}
const tab = async (page: Page, name: string) => {
  await page.locator("nav.speaker-bar").getByRole("tab", { name }).first().click();
  await page.locator(".layout[data-switching]").waitFor({ state: "detached" }).catch(() => {});
  await page.waitForTimeout(1000);
  await noToast(page);
};
/** The card whose heading is `title`. */
const card = (page: Page, title: string) => page.locator(".ui-card").filter({ has: page.getByRole("heading", { name: title, exact: true }) }).first();
/** Opens a fold row of a card by its title, if it's closed. */
const unfold = async (scope: Locator, title: string) => {
  const head = scope.locator("details.ui-section > summary").filter({ hasText: title }).first();
  if (!(await head.evaluate((h) => (h.parentElement as HTMLDetailsElement).open))) await head.click();
};
/** The whole element, with the mouse and the focus away from it. */
const shot = async (page: Page, el: Locator, name: string) => {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(400);
  await el.screenshot({ path: join(OUT, `${name}.png`), animations: "disabled" });
  console.log(name);
};

/** The side panel's cards and the response chart. */
async function panels(browser: Browser, base: string) {
  // Tall, so a whole card fits without its panel scrolling.
  const c = await browser.newContext({ viewport: { width: 1280, height: 1900 }, deviceScaleFactor: 2, colorScheme: "dark", locale: "en-GB", serviceWorkers: "block" });
  const p = await c.newPage();
  if (wanted("amp-matching-settings")) {
    await open(p, base, await encodeStateShort(EXAMPLES["amp-one"]!()), "?view=system");
    await p.getByRole("tab", { name: "Settings" }).first().click();
    const limits = card(p, "Limits");
    await unfold(limits, "Amplifier");
    await limits.getByText("From the amp's ratings").first().click();
    // The ratings the guide's text gives: 350 W into 4 Ω, 550 W into 2 Ω.
    for (const [name, w] of [["Rated", "350"], ["and", "550"]] as const) {
      const box = limits.getByLabel(name, { exact: true }).first();
      await box.fill(w);
      await box.press("Tab");
    }
    await p.waitForTimeout(500);
    await shot(p, limits, "amp-matching-settings");
  }
  if (wanted("shaped-cabinets-app")) {
    await open(p, base, await encodeStateShort(EXAMPLES["shape-tube"]!()));
    await tab(p, "Build");
    const box = card(p, "Box");
    for (const t of ["Outside size", "Inside parts", "Net volume"]) await unfold(box, t).catch(() => {});
    await p.waitForTimeout(500);
    await shot(p, box, "shaped-cabinets-app");
  }
  if (wanted("ts-editor")) {
    // The six values the guide pastes from Dayton's spec sheet; the rest is worked out.
    const typed = { ...EXAMPLES["ts-example"]!(), compare: null, ts: { fs: 35, qms: 1.87, qes: 0.4, vas_l: 37.378, re: 5.9, sd_cm2: 211.2 } };
    await open(p, base, await encodeStateShort(typed));
    await p.getByRole("tab", { name: "Driver", exact: true }).first().click();
    await p.getByRole("button", { name: /Edit T\/S/ }).first().click();
    await p.waitForTimeout(800);
    await shot(p, p.locator(".dv-ts").first(), "ts-editor");
  }
  if (wanted("winisd-charts")) {
    await open(p, base, await encodeStateShort(EXAMPLES["winisd-example"]!()));
    await shot(p, p.locator("figure.chart").first(), "winisd-charts");
  }
  await c.close();
}

/** The design assistant: its steps, and the lists the guide shows (worked out again here, as a shared link does). */
async function assistant(browser: Browser, base: string) {
  const goal = (use: "home" | "tower", more: Partial<AssistantGoal> = {}): AssistantGoal => ({ use, priority: "balanced", brands: [], ...USES[use].goal, ...more });
  const boxes = (use: "home" | "tower", extra: AssistantBox): AssistantBox[] => [...new Set([...USES[use].goal.boxes, extra])];
  const space = { width_cm: 45, height_cm: 40, depth_cm: 40, wall_mm: 18 };
  const lists: { name: string; goal: AssistantGoal; only?: AssistantBox; width: number }[] = [
    { name: "assistant-results", goal: goal("home"), width: 1280 },
    { name: "assistant-pr", goal: goal("home"), only: "pr", width: 1280 },
    { name: "assistant-space-results", goal: goal("home", { space }), only: "vented", width: 1000 },
    { name: "assistant-lines", goal: goal("tower", { boxes: boxes("tower", "line") }), only: "line", width: 1000 },
    { name: "assistant-bandpass", goal: goal("home", { boxes: boxes("home", "bandpass") }), only: "bandpass", width: 1000 },
  ];
  for (const l of lists) {
    if (!wanted(l.name)) continue;
    const c = await browser.newContext({ viewport: { width: l.width, height: 1100 }, deviceScaleFactor: 1.5, colorScheme: "dark", locale: "en-GB", serviceWorkers: "block" });
    const p = await c.newPage();
    await p.goto(`${base}/app/#assistant=${await encodeSharedShort({ goal: l.goal, only: l.only ?? "all" })}`);
    await p.getByRole("button", { name: "Share list" }).waitFor({ timeout: 240_000 });
    await p.locator(".assist-card-body").first().waitFor({ timeout: 240_000 });
    // Lines come after the boxes: wait until no search is running.
    await p.waitForFunction(() => !document.querySelector("dialog[open] [role=progressbar], dialog[open] progress"), null, { timeout: 240_000 });
    await p.waitForTimeout(800);
    await shot(p, p.locator("dialog[open]").first(), l.name);
    await c.close();
  }
  if (wanted("assistant-uses", "assistant-space")) {
    const c = await browser.newContext({ viewport: { width: 1000, height: 1100 }, deviceScaleFactor: 1.5, colorScheme: "dark", locale: "en-GB", serviceWorkers: "block" });
    const p = await c.newPage();
    await p.goto(`${base}/app/#assistant`);
    await p.getByText("Find the best driver for my box or space").first().click();
    await p.getByText("Home subwoofer").first().waitFor();
    await p.waitForTimeout(800);
    if (wanted("assistant-uses")) await shot(p, p.locator("dialog[open]").first(), "assistant-uses");
    if (wanted("assistant-space")) {
      await p.getByText("Home subwoofer").first().click();
      await p.getByText("My space").first().click();
      const size = { Width: space.width_cm, Height: space.height_cm, Depth: space.depth_cm, Walls: space.wall_mm };
      for (const [name, v] of Object.entries(size)) {
        const box = p.locator("dialog[open]").getByLabel(name, { exact: true }).first();
        await box.fill(String(v));
        await box.press("Tab");
      }
      await p.waitForTimeout(500);
      await shot(p, p.locator("dialog[open]").first(), "assistant-space");
    }
    await c.close();
  }
}

async function main() {
  let base = opt("--base");
  let server: ReturnType<typeof spawn> | null = null;
  if (!base) {
    server = spawn("pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: web, stdio: "ignore" });
    base = `http://localhost:${PORT}`;
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${base}/app/`).then((r) => r.ok).catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: opt("--chrome") });
  try {
    await panels(browser, base);
    await assistant(browser, base);
  } finally {
    await browser.close();
    server?.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
