import { expect, test } from "@playwright/test";
import { openAddWaySheet, openSystem, start } from "./nav.ts";

// Small fixes on the summary table and the charts (#1509, #1508, #905, #1256 T-040 / T-091).

const charts = async (page: import("@playwright/test").Page) => {
  const c = page.getByRole("tab", { name: /^\s*Charts\s*$/ }).locator("visible=true");
  if (await c.count()) await c.first().click();
};

test("summary: a long box name ends in an ellipsis instead of taking the table's width (T-091)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const designs = DEFAULT_STATE.designs.map((d, i) => (i === 0 ? { ...d, name: "x".repeat(120) } : d));
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, designs } as typeof DEFAULT_STATE));
  const th = page.locator(".summary-scroll tbody th").first();
  await expect(th).toBeVisible();
  expect((await th.boundingBox())!.width).toBeLessThanOrEqual(16 * 16 + 1);
  await expect(page.locator(".summary-scroll thead th", { hasText: "Peak cone" })).toBeVisible();
});

test("summary: a bandpass lists the front chamber first, as its card does (T-040)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("bandpass", []), id: "bp", frontVb_l: 25, vb_l: 20 };
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, designs: [d] } as typeof DEFAULT_STATE));
  await charts(page);
  await expect(page.locator(".summary-scroll tbody tr").first().locator("td").first()).toHaveText(/^25(\.0)? L \+ 20(\.0)? L$/);
});

test("summary: the deep-bass note's marker sits beside its text, not over the value (#1509)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  const { encodeState } = await import("../src/state.ts");
  const { EXAMPLES } = await import("../../../site/examples.ts");
  await start(page, "/app/#" + encodeState(EXAMPLES["baffle-eq3"]!()));
  const mark = page.locator(".summary .deep-note .ck-mark").first();
  await expect(mark).toBeVisible();
  expect(await mark.evaluate((m) => getComputedStyle(m).position)).not.toBe("absolute");
});

test("summary: a marker scrolled out of the table doesn't widen the page, so Add a way fits an unfolded phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "touch: a wider page zooms out and takes the window with it");
  await page.setViewportSize({ width: 783, height: 567 });
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const designs = [{ ...DEFAULT_STATE.designs[0]!, name: "Sealed box with a long name" }];
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, power: 50000, designs } as typeof DEFAULT_STATE));
  const table = page.locator(".summary-scroll");
  await expect(table.locator("td > .ck-mark").first()).toBeAttached();
  // The table itself is wider than its card: the case that let the marker out.
  expect(await table.evaluate((t) => t.scrollWidth - t.clientWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(783);
  await openAddWaySheet(page);
  const box = (await page.locator("dialog.add-way").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(783);
  expect(box.y + box.height).toBeLessThanOrEqual(567);
  const body = page.locator("dialog.add-way .ui-sheet-body");
  await body.evaluate((b) => b.scrollTo(0, b.scrollHeight));
  await expect(body.getByRole("radio", { name: /^Super-tweeter/ })).toBeInViewport();
});

test("phone charts: every y label of Air distortion is inside the chart (#1508)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await start(page);
  await charts(page);
  await page.getByRole("tab", { name: /Air dist/ }).locator("visible=true").first().click();
  const fig = page.locator("figure.chart").filter({ hasText: /Air distortion/ }).locator("visible=true").first();
  const svg = fig.locator("svg[role=img]");
  const left = (await svg.boundingBox())!.x;
  const ticks = await svg.locator("text.tick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
  expect(ticks.length).toBeGreaterThan(3);
  for (const x of ticks) expect(x).toBeGreaterThanOrEqual(left - 0.5);
});

test("System: a woofer-only speaker's charts run 10–500 Hz (#905)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await start(page);
  await openSystem(page, "Ways");
  const response = page.locator('figure.chart[data-chart="system-spl"]').first();
  await expect(response).toBeVisible();
  const labels = await response.locator("svg[role=img] text").allTextContents();
  expect(labels).not.toContain("1k");
  expect(labels).not.toContain("5");
});

test("System: a sub and woofer's charts run 10–500 Hz, their forum image keeps the whole range (#905)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  // The image draws each chart from its serialized SVG: keep those to read their labels.
  await page.addInitScript(() => {
    const w = window as unknown as { svgs: string[] };
    w.svgs = [];
    const real = XMLSerializer.prototype.serializeToString;
    XMLSerializer.prototype.serializeToString = function (node) {
      const out = real.call(this, node);
      w.svgs.push(out);
      return out;
    };
  });
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay } = await import("../src/speaker.ts");
  const added = addWay(DEFAULT_STATE, "subwoofer");
  if (typeof added === "string") throw new Error(added);
  await start(page, "/app/#" + encodeState(added.state));
  await openSystem(page, "Ways");
  const labels = page.locator('figure.chart[data-chart="system-spl"]').first().locator("svg[role=img] text");
  await expect(labels.filter({ hasText: /^100$/ })).toHaveCount(1);
  expect(await labels.allTextContents()).not.toContain("1k");
  await page.locator("header .share-button").click();
  await expect(page.locator(".share-window img").first()).toBeVisible({ timeout: 30000 });
  const drawn = await page.evaluate(() => (window as unknown as { svgs: string[] }).svgs);
  // Response, Impedance, Excursion and Power & DI: every one reaches 1 kHz.
  expect(drawn.length).toBeGreaterThan(1);
  expect(drawn.filter((x) => !/>1k</.test(x))).toHaveLength(0);
  // The charts on the page are back to the bass band.
  expect(await labels.allTextContents()).not.toContain("1k");
});
