import { expect, test, type Page } from "@playwright/test";
import { openBuild, openSystem, phoneBar, settled, start, systemChart } from "./nav.ts";
import { SURFACES } from "./surfaces.ts";

/** Six small fixes on Boxes, the charts and the Power bar (#1706, #1970, #1988, #1991, #1997, #1998). */

/** SHOT_DIR=<dir>: the before / after pictures for the PR. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}-${phoneBar(page) ? "phone" : "desktop"}.png` });
};
const phoneTab = (page: Page, name: RegExp) => page.locator(".phone-tabs").getByRole("tab", { name });
type State = import("../src/state.ts").AppState;
const open = async (page: Page, s: State) => start(page, "/app/#" + (await import("../src/state.ts")).encodeState(s));

/** The app test's list: the starting boxes and a 6th order bandpass, over Xmax below the floor (its ported box had no "at the flares" note, so it is left out here). */
async function withBandpass(patch: Partial<State> = {}): Promise<State> {
  const { DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  const bp = { ...newDesign("bandpass", []), id: "bp", name: "Bandpass", order: "6p", vb_l: 16.7, frontVb_l: 16.7 } as State["designs"][number];
  return { ...DEFAULT_STATE, power: 200, designs: [...DEFAULT_STATE.designs.filter((d) => d.kind !== "vented"), bp], ...patch };
}

test("summary: no column cut off with a bandpass in the list", async ({ page }) => {
  test.skip(phoneBar(page), "the phone's table is another one");
  await page.setViewportSize({ width: 1278, height: 768 });
  await open(page, await withBandpass());
  await settled(page);
  const box = page.locator(".summary-scroll");
  await expect(box.locator("tbody tr", { hasText: "Bandpass" })).toContainText(/16\.7 L \+\s*16\.7 L/);
  await shot(page, "2-summary");
  const cut = () => box.evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(await cut()).toBeLessThanOrEqual(0);
  const lines = (n: number) => box.locator("tbody tr", { hasText: "Bandpass" }).locator("td").nth(n).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set(Array.from(r.getClientRects(), (x) => Math.round(x.top))).size; });

  // With room, each stays on one line.
  await page.setViewportSize({ width: 1700, height: 900 });
  await expect.poll(async () => [await lines(0), await lines(1)]).toEqual([1, 1]);
  expect(await cut()).toBeLessThanOrEqual(0);

  // 40 px short of that, whatever the fonts' widths are: they wrap, and nothing is cut.
  await box.evaluate((e) => {
    const table = e.querySelector("table")!;
    table.style.width = "max-content";
    const whole = table.getBoundingClientRect().width;
    table.style.width = "";
    (e as HTMLElement).style.width = `${Math.floor(whole) - 40}px`;
  });
  expect([await lines(0), await lines(1)]).toEqual([2, 2]);
  expect(await cut()).toBeLessThanOrEqual(0);
});

/** How far an SVG text sticks out of its chart on the left (px). */
const cutLeft = (page: Page, chart: string) =>
  page.locator(`figure[data-chart="${chart}"] svg .unit-label`).first().evaluate((e) => e.closest("svg")!.getBoundingClientRect().left - e.getBoundingClientRect().left);

test("System › Cone excursion with several ways: the unit reads '% Xmax', whole", async ({ page }) => {
  const { threeWay } = await import("../test/tuneSpeakers.ts");
  await open(page, threeWay().state);
  await openSystem(page);
  await settled(page);
  if (phoneBar(page)) {
    await phoneTab(page, /Charts/).click();
    await systemChart(page, "Cone excursion");
  } else {
    await page.locator('figure[data-chart="system-gd"]').getByRole("button", { name: "Chart: Group delay" }).click();
    await page.getByRole("menuitemradio", { name: /Cone excursion/ }).click();
  }
  const unit = page.locator('figure[data-chart="system-x"] svg .unit-label').first();
  await expect(unit).toHaveText("% Xmax");
  await unit.scrollIntoViewIfNeeded();
  await shot(page, "5-unit");
  expect(await cutLeft(page, "system-x")).toBeLessThanOrEqual(0);
  // The line beside it keeps clear of it.
  const ends = (await unit.boundingBox())!;
  const detail = (await page.locator('figure[data-chart="system-x"] svg .chart-detail').boundingBox())!;
  expect(detail.x - (ends.x + ends.width)).toBeGreaterThan(3);
});

test("Power bar on touch at 783 px: a 5-digit drive shows whole in its field", async ({ page }) => {
  test.skip(!phoneBar(page), "touch only");
  await page.setViewportSize({ width: 783, height: 900 });
  const { DEFAULT_STATE } = await import("../src/state.ts");
  await open(page, { ...DEFAULT_STATE, power: 10000 });
  const field = page.getByRole("textbox", { name: "Drive (W)" });
  await expect(field).toHaveValue("10000");
  await shot(page, "6-power");
  expect(await field.evaluate((e: HTMLInputElement) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test("a line's volume in System's and Build's Box rows is the Boxes table's: less its drivers", async ({ page }) => {
  const { DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  const s = { ...DEFAULT_STATE, designs: [{ ...newDesign("line", []), id: "b" }] };
  await open(page, { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: "b" })) } });
  await settled(page);
  const { lineVolume, shownVbOf } = await import("../src/sim.ts");
  const d = s.designs[0] as Extract<State["designs"][number], { kind: "line" }>;
  const [less, all] = [shownVbOf(s, d), lineVolume(d)].map((v) => `${Math.round(v * 10) / 10} L`);
  expect(less).not.toBe(all);
  await openSystem(page);
  const row = page.locator("#panel-system").getByText(/^Transmission line .* L/).first();
  await row.scrollIntoViewIfNeeded();
  await shot(page, "1-system");
  await expect.soft(row).toContainText(` ${less}`);
  await openBuild(page);
  await shot(page, "1-build");
  await expect(page.locator("#panel-build")).not.toContainText(all!);
});

test("Size this bandpass: a second press changes nothing; with two drivers the box is sized again", async ({ page }) => {
  test.skip(phoneBar(page), "same on a phone");
  test.slow();
  const { readFileSync } = await import("node:fs");
  const { driverFromRecord } = await import("../src/library.ts");
  const { withDriver } = await import("../src/assistant.ts");
  const { decodeStateAny, DEFAULT_STATE, newDesign } = await import("../src/state.ts");
  const id = "bc-speakers/15ps76";
  const drv = driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8")));
  const bp = { ...newDesign("bandpass", []), id: "bp", name: "Bandpass", order: "6p", vb_l: 75, frontVb_l: 75 } as State["designs"][number];
  await open(page, { ...withDriver(DEFAULT_STATE, drv), drive: "watts", power: 400, designs: [bp] });
  const tunings = async () => {
    const s = await decodeStateAny(new URL(page.url()).hash);
    const d = s!.designs[0] as Extract<State["designs"][number], { kind: "bandpass" }>;
    return [d.rear.targetFb, d.front.targetFb].map((v) => Math.round(v * 10) / 10);
  };
  const toast = page.locator(".toast").filter({ hasText: /^Sized “Bandpass”/ });
  const press = async () => {
    await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
    await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
    await page.getByRole("button", { name: /Size this bandpass/ }).click();
    await expect(toast).toBeVisible();
    await page.waitForTimeout(600);
  };
  await press();
  const first = await tunings();
  await press();
  expect(await tunings()).toEqual(first);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  await page.getByRole("button", { name: "More: Number of drivers" }).locator("visible=true").first().click();
  await press();
  await shot(page, "4-sized");
  const two = await tunings();
  expect(two).not.toEqual(first);
  await press();
  expect(await tunings()).toEqual(two);
});

test("Compare types: the Cone excursion tooltip says what its figure is", async ({ page }) => {
  test.skip(phoneBar(page), "the phone's cards have no column titles");
  test.setTimeout(90_000);
  const card = await SURFACES["boxes-line"]!.open(page);
  await card.getByRole("button", { name: "Compare types" }).click();
  const dialog = page.getByRole("dialog", { name: "Compare types" });
  await expect(dialog.getByTitle("Peak cone excursion at this power, as in the summary table")).toBeVisible({ timeout: 60_000 });
});
