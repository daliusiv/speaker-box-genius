import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, type Locator, type Page } from "@playwright/test";
import { flagFacts, readPage } from "../scripts/walkthroughChecks.ts";

/**
 * The walkthrough fixture. `walk.step(label, expect)` screenshots the page (or one element) and
 * records what the reviewer should see there, plus any console errors, page errors and failed
 * requests since the previous step, and the plain breakage the page itself shows (checks). Each test writes `steps.json` next to its screenshots in
 * walkthrough-out/<file>/<test>/<project>/; scripts/walkthrough.ts turns them into one page.
 */
export interface Step {
  n: number;
  label: string;
  /** What should be on the screenshot: the reviewer's pass / fail line. */
  expect: string;
  /** Checklist line it covers, as "#811: <start of the line>". */
  item?: string;
  shot: string;
  errors: string[];
  /** Plain breakage found in the page itself (scripts/walkthroughChecks.ts): NaN, sideways scroll, cut-off text. */
  checks?: string[];
}

export interface WalkOptions {
  /** Screenshot only this element (e.g. a sheet) instead of the viewport. */
  of?: Locator;
  /** The whole scrolling page, not just the viewport. */
  full?: boolean;
  item?: string;
}

export const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "walkthrough-out");

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

class Walk {
  steps: Step[] = [];
  private pending: string[] = [];
  constructor(
    private page: Page,
    readonly dir: string,
  ) {
    mkdirSync(dir, { recursive: true });
    page.on("console", (m) => {
      // A failed load is reported by requestfailed below with its URL; outside hosts (telemetry,
      // fonts) are expected to fail in a sandbox.
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) this.pending.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => this.pending.push(`page error: ${e.message}`));
    page.on("requestfailed", (r) => {
      const url = r.url();
      // Telemetry and fonts from elsewhere are expected to fail offline.
      if (!url.startsWith("http://localhost")) return;
      this.pending.push(`request failed: ${url.replace(/^http:\/\/localhost:\d+/, "")} (${r.failure()?.errorText})`);
    });
  }

  async step(label: string, expect: string, opts: WalkOptions = {}) {
    // Let renders and chart redraws settle before the picture.
    await this.page.waitForTimeout(400);
    // System's directivity work runs in a worker: wait for its "Working out…" lines to go.
    await this.page.getByText(/Working out the speaker in every direction/).first().waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
    const n = this.steps.length + 1;
    const shot = `${String(n).padStart(2, "0")}-${slug(label)}.png`;
    const path = join(this.dir, shot);
    const facts = opts.of ? await opts.of.evaluate(readPage) : await this.page.evaluate(readPage, null);
    const checks = flagFacts(facts, isPhone(this.page));
    if (opts.of) await opts.of.screenshot({ path });
    else await this.page.screenshot({ path, fullPage: !!opts.full });
    this.steps.push({ n, label, expect, item: opts.item, shot, errors: this.pending.splice(0), ...(checks.length ? { checks } : {}) });
  }

  /** Errors after the last step still count (an action that broke the page at the end). */
  save(status: string, error?: string) {
    if (this.pending.length) this.steps.push({ n: this.steps.length + 1, label: "(after the last step)", expect: "No errors", shot: "", errors: this.pending.splice(0) });
    writeFileSync(join(this.dir, "steps.json"), JSON.stringify({ status, error, steps: this.steps }, null, 2));
  }
}

export const test = base.extend<{ walk: Walk }>({
  walk: async ({ page }, use, info) => {
    const file = info.titlePath[0]!.replace(/\.walk\.ts$/, "");
    const walk = new Walk(page, join(OUT, file, slug(info.title), info.project.name));
    await use(walk);
    // A step that couldn't run (a selector moved, the app threw) is itself a finding: keep a
    // picture of where it stopped.
    if (info.status !== info.expectedStatus) {
      await page.screenshot({ path: join(walk.dir, "zz-stopped-here.png") }).catch(() => {});
    }
    walk.save(info.status ?? "unknown", info.error?.message?.split("\n")[0]);
  },
});

/** Open the app with the start dialog closed (or a link's design). */
export async function open(page: Page, hash = "") {
  await page.goto("/app/" + hash);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
}

/** After a Speaker bar tap the screens follow on a deferred render (#739). */
export async function settled(page: Page) {
  await page.locator(".layout[data-switching]").waitFor({ state: "detached" });
}

export async function speakerTab(page: Page, name: string | RegExp) {
  // Under 768 px the Speaker bar is the view switcher in the bottom bar (#1456): its row whose name starts with `name`.
  if ((page.viewportSize()?.width ?? 1000) < 768) {
    await page.locator("nav.phone-nav .way-switch > .ui-button").click();
    await page.locator(".way-switch").getByRole("menuitemradio", { name: typeof name === "string" ? new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : name }).first().click();
    await settled(page);
    return;
  }
  await page.locator("nav.speaker-bar").getByRole("tab", { name }).first().click();
  await settled(page);
}

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1000) < 600;

/** The demo's two-way speaker (as e2e/surfaces.ts): woofer + tweeter, no crossover parts yet. */
export const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";
