import { expect, test, type Page } from "@playwright/test";
import { choose, openSystem, settled, start } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** Snap values (#586): a series on the Parts list; typed and built values land on it, the rest on Snap all. */
const list = (page: Page) => page.locator(".system-panel").filter({ has: page.locator(".ui-card-title", { hasText: "Parts list" }) });
const way = (page: Page, i: number) => page.locator("#panel-system .xo-way").nth(i);
const c1 = (page: Page) => way(page, 1).getByLabel("C1 capacitance");
const toast = (page: Page) => page.locator(".toast");
async function speaker(page: Page) {
  const { decodeStateAny } = await import("../src/state.ts");
  return (await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!.speaker;
}
/** The textbook parts in, then a series picked. */
async function open(page: Page, series: string) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await page.getByRole("button", { name: "Build crossover" }).click();
  await expect(c1(page)).toHaveValue("17.5");
  await openSystem(page, "Parts");
  await choose(list(page), "Snap values", series);
}

test("picking a series keeps every value: the list counts what is off it, Snap all moves them in one step", async ({ page }) => {
  await open(page, "E24");
  const before = (await speaker(page)).ways.map((w) => w.network);
  await expect(list(page).getByText(/^\d+ values aren't on E24 yet\.$/)).toBeVisible();
  await expect(list(page).locator(".parts-value small").first()).toHaveText(/\(exact /);
  await list(page).getByRole("button", { name: "Snap all to E24" }).click();
  await expect(list(page).getByRole("button", { name: "Snap all to E24" })).toHaveCount(0);
  await expect(list(page).getByText(/on E24 yet/)).toHaveCount(0);
  await expect.poll(async () => JSON.stringify((await speaker(page)).ways.map((w) => w.network))).not.toBe(JSON.stringify(before));
  await page.keyboard.press("ControlOrMeta+z");
  await expect(list(page).getByRole("button", { name: "Snap all to E24" })).toBeVisible();
  await expect.poll(async () => (await speaker(page)).ways.map((w) => w.network)).toEqual(before);
  expect((await speaker(page)).crossover.snap).toBe("E24");
});

test("a typed value lands on the series when its field is left, said with Undo; the arrows walk the series; off keeps it as typed", async ({ page }) => {
  await open(page, "E24");
  await openSystem(page, "Ways");
  // Digit by digit nothing jumps.
  await c1(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("17.4", { delay: 30 });
  await expect(c1(page)).toHaveValue("17.4");
  await page.keyboard.press("Tab");
  await expect(c1(page)).toHaveValue("18");
  await expect(toast(page)).toContainText("C1 snapped to 18 µF (E24, typed 17.4 µF).");
  await page.waitForTimeout(450); // past the toast's double-click guard
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(c1(page)).toHaveValue("17.4");
  await c1(page).click();
  await page.keyboard.press("ArrowUp");
  await expect(c1(page)).toHaveValue("18");
  await page.keyboard.press("ArrowUp");
  await expect(c1(page)).toHaveValue("20");
  await c1(page).fill("5.5");
  await page.keyboard.press("Enter");
  await expect(c1(page)).toHaveValue("5.6");
  // A coil has sizes of its own.
  const l1 = way(page, 1).getByLabel(/^L\d inductance$/).first();
  await l1.fill("0.93");
  await l1.blur();
  await expect(l1).toHaveValue("0.9");
  await expect(toast(page)).toContainText(/^L\d snapped to 0\.9 mH \(typed 0\.93 mH\)\./);

  await openSystem(page, "Parts");
  await choose(list(page), "Snap values", "Off");
  await openSystem(page, "Ways");
  await c1(page).fill("17.4");
  await c1(page).blur();
  await expect(c1(page)).toHaveValue("17.4");
});

test("Build crossover writes series values, and a link opens with the series and the same parts", async ({ page }) => {
  await open(page, "E12");
  await openSystem(page, "Ways");
  await page.getByRole("button", { name: "Build crossover" }).click();
  await expect(c1(page)).toHaveValue("18");
  await way(page, 1).getByRole("button", { name: /^More for / }).click();
  await expect(page.getByRole("menuitem", { name: "Snap all to E12" })).toBeVisible();
  await page.keyboard.press("Escape");
  await settled(page);
  // The address follows the build a moment later. (The first read loads the app's decoder, which can take longer than a poll waits.)
  await speaker(page);
  await expect.poll(async () => (await speaker(page)).ways[1]!.network.find((p) => p.C)?.C).toBe(18);
  const was = await speaker(page);
  const url = page.url();
  await page.goto("about:blank");
  await start(page, url);
  await openSystem(page, "Parts");
  await expect(list(page).getByRole("button", { name: "Snap values: E12" })).toBeVisible();
  await expect(list(page).getByText(/on E12 yet/)).toHaveCount(0);
  expect((await speaker(page)).ways.map((w) => w.network)).toEqual(was.ways.map((w) => w.network));
});
