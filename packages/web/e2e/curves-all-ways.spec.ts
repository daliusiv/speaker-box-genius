import { expect, test, type Page } from "@playwright/test";
import { openSystem, phoneBar, settled, start } from "./nav.ts";

/**
 * A 3-way whose drivers all have traced datasheet curves: every way gets them, when the app gives
 * them the first time and after a reload, even when the files arrive together (#1716). Each arrival
 * used to start from the state of the last render, so the last one dropped the others.
 */
const WOOFER = "sb-acoustics/sb23nrxs45-8";
const MID = "sb-acoustics/sb15nrxc30-8";
const TWEETER = "sb-acoustics/sb26adc-c000-4";
const IDS = [WOOFER, MID, TWEETER];

async function record(id: string) {
  const { readFileSync } = await import("node:fs");
  return JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"));
}

/** The database as the bundle would serve it, its curve files held back until all three were asked for, then handed over in one go. */
async function serveDatabase(page: Page) {
  const { tracedHash, curvesFile } = await import("../../db-tools/src/tracedHash.ts");
  const drivers: unknown[] = [];
  const shard: Record<string, unknown> = {};
  const curves: Record<string, unknown> = {};
  for (const id of IDS) {
    const rec = await record(id);
    const hash = tracedHash(rec.traced);
    drivers.push({ id, brand: rec.brand, model: rec.model, type: rec.type, ohms: rec.nominal_ohms, size_in: rec.size_in, fs: rec.ts.fs, sd_cm2: rec.ts.sd_cm2, curves: { hash, has: ["frd", "zma"] } });
    const { traced, ...rest } = rec;
    shard[id] = { ...rest, traced: { url: traced.url, page: traced.page, retrieved: traced.retrieved, hash } };
    curves[id] = curvesFile(traced);
  }
  const index = { generated: "test", brands: {}, drivers, filesOnly: [], passiveRadiators: [] };
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.route("**/db/sb-acoustics.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ drivers: shard, passiveRadiators: {} }) }));
  // The tweeter's first: the last to arrive was the one that stayed.
  await page.addInitScript(
    ({ curves, order }) => {
      const real = window.fetch;
      const waiting = new Map<string, () => void>();
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const id = /\/db\/curves\/(.+)\.[0-9a-f]{12}\.json/.exec(url)?.[1];
        if (!id) return real(input, init);
        return new Promise((resolve) => {
          waiting.set(id, () => resolve({ ok: true, status: 200, json: () => Promise.resolve(curves[id]) } as Response));
          if (waiting.size === order.length) for (const k of order) waiting.get(k)!();
        });
      };
    },
    { curves, order: [TWEETER, MID, WOOFER] },
  );
}

/** System's response chart plays every way from its datasheet's curves. */
async function expectAllCurves(page: Page) {
  await openSystem(page, "Ways");
  const charts = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await charts.isVisible()) await charts.click();
  await settled(page);
  const legend = page.locator('figure[data-chart="system-spl"]');
  // The tweeter plays its file, which stops short of 20 kHz (without it the tweeter isn't drawn) ...
  await expect(legend.getByText("Tweeter · model only")).toHaveCount(1);
  // ... and the boxed ways have their files above the splice, not the box model alone.
  await expect(legend.getByText("Woofer · model only")).toHaveCount(0);
  await expect(legend.getByText("Mid · model only")).toHaveCount(0);
}

test("every way's datasheet curves stay when they arrive together: first open, reload, and reopened in the same tab by its link and from Recent", async ({ page }) => {
  test.slow();
  await serveDatabase(page);
  const { DEFAULT_STATE, encodeStateShort, decodeStateAny } = await import("../src/state.ts");
  const { addWay, canonical } = await import("../src/speaker.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { withDriver } = await import("../src/assistant.ts");
  const { newWayFields } = await import("../src/newWayFields.ts");
  const driver = async (id: string) => driverFromRecord(id, await record(id));
  let state = withDriver(DEFAULT_STATE, await driver(WOOFER));
  for (const [role, id, box] of [["mid", MID, "sealed"], ["tweeter", TWEETER, "none"]] as const) {
    const r = addWay(state, role, newWayFields(state, await driver(id), box, 1));
    if (typeof r === "string") throw new Error(r);
    state = r.state;
  }
  await start(page, "/app/#" + (await encodeStateShort(state)));
  await expectAllCurves(page);
  // Given to all three: the address names each way's curves.
  const sources = async () => {
    const s = await decodeStateAny(await page.evaluate(() => location.hash.slice(1)));
    return canonical(s!).speaker.ways.map((w) => w.source.db?.split("#")[0]);
  };
  await expect.poll(sources).toEqual(IDS);
  // A reload fetches them again by their reference.
  await page.reload();
  await settled(page);
  await expectAllCurves(page);
  // Another project in the same tab, then this one's link again: the curves are filled in once more.
  const link = await page.evaluate(() => location.hash);
  const other = "#" + (await encodeStateShort(DEFAULT_STATE));
  for (const hash of [other, link]) {
    await page.evaluate((h) => void (location.hash = h), hash);
    const toast = page.getByText("Opened the design from the link.");
    await expect(toast).toBeVisible();
    await expect(toast).toHaveCount(0, { timeout: 20_000 });
  }
  await expectAllCurves(page);
  // The same from Recent: another project in between, then this one's row. Its draft is written here: the app
  // keeps one only for a project changed since it opened, which the curves arriving do or don't count as, by timing.
  await page.evaluate((hash) => localStorage.setItem("sbg.drafts", JSON.stringify([{ id: "three-way", name: "Three ways' curves", savedAt: new Date().toISOString(), hash }])), link.slice(1));
  await page.evaluate((h) => void (location.hash = h), other);
  const back = page.getByText("Opened the design from the link.");
  await expect(back).toBeVisible();
  await expect(back).toHaveCount(0, { timeout: 20_000 });
  if (phoneBar(page)) {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /New project/ }).click();
  } else await page.getByRole("button", { name: "New project" }).first().click();
  const launcher = page.getByRole("dialog", { name: "Start a new project" });
  await launcher.getByRole("group", { name: "Recent projects" }).getByRole("button", { name: /Three ways' curves/ }).click();
  await expect(launcher).toBeHidden();
  await expectAllCurves(page);
  if (phoneBar(page)) return;
  await page.getByRole("button", { name: /^Checks:/ }).locator("visible=true").first().click();
  await expect(page.getByText("Mid has no crossover yet").locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("Load the way's FRD")).toHaveCount(0);
});
