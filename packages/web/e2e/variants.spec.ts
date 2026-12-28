import { expect, test, type Page } from "@playwright/test";
import { openSystem, phoneBar, start, systemChart } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** Crossover variants (#587): the Variant row, the card's ⋯ menu, Compare on the charts, and the Share window's switch. */
const card = (page: Page) => page.locator("#panel-system .system-panel > .ui-card, #panel-system .ui-card").filter({ has: page.getByRole("button", { name: "Build crossover" }) }).first();
const c1 = (page: Page) => page.locator("#panel-system .xo-way").nth(1).getByLabel("C1 capacitance");
const row = (page: Page) => card(page).getByRole("button", { name: /^Variant: / });
const toast = (page: Page) => page.locator(".toast");
const build = (page: Page) => card(page).getByRole("button", { name: "Build crossover" }).click();
async function more(page: Page, item: string) {
  await card(page).getByRole("button", { name: "More for Crossover" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}
async function pick(page: Page, name: string) {
  await row(page).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
}
async function toCharts(page: Page) {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await tab.isVisible()) await tab.click();
}
async function open(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await build(page);
  await expect(c1(page)).toHaveValue("17.5");
}

test("save, change a part, go back and delete: the parts follow, each step undone in one", async ({ page }) => {
  await open(page);
  await expect(row(page)).toHaveCount(0);
  await more(page, "Save as new variant");
  await expect(toast(page)).toContainText("Variant 1 is saved. Changes now go to Variant 2.");
  await expect(row(page)).toHaveAccessibleName("Variant: Variant 2");
  await c1(page).fill("33");
  await pick(page, "Variant 1");
  await expect(c1(page)).toHaveValue("17.5");
  await expect(row(page)).toHaveAccessibleName("Variant: Variant 1");
  await pick(page, "Variant 2");
  await expect(c1(page)).toHaveValue("33");
  await more(page, "Delete this variant");
  await expect(toast(page)).toContainText("Variant 2 deleted. Variant 1 is in use.");
  await expect(c1(page)).toHaveValue("17.5");
  await expect(row(page)).toHaveCount(0);
  await page.waitForTimeout(450); // past the toast's double-click guard
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(c1(page)).toHaveValue("33");
});

test("Textbook only: a build over changed parts says where they went; the changed-parts hint goes on after Save as new variant", async ({ page }) => {
  await open(page);
  const hint = card(page).getByText(/you've changed a part/);
  const filter = async (name: string) => {
    await card(page).getByRole("button", { name: /^Filter type: / }).click();
    await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  };
  await more(page, "Save as new variant");
  await c1(page).fill("33");
  await filter("LR2");
  await expect(hint).toBeVisible();
  // LR2 turns the polarity round: that toast names Before tune too.
  await build(page);
  await expect(toast(page)).toContainText(/^Polarity set for LR2: .*\. The parts from before are the variant Before tune\./);
  await pick(page, "Before tune");
  await expect(c1(page)).toHaveValue("33");
});

test("parts changed by hand before Save as new variant or a build: the hint about them goes with them, to the new variant and to Before tune", async ({ page }) => {
  await open(page);
  const hint = card(page).getByText(/^Parts are for LR4 at .*you've changed a part/);
  await c1(page).fill("33");
  await card(page).getByRole("button", { name: /^Filter type: / }).click();
  await page.getByRole("menuitemradio", { name: /^LR2/ }).click();
  await expect(hint).toBeVisible();
  await more(page, "Save as new variant");
  await expect(row(page)).toHaveAccessibleName("Variant: Variant 2");
  await expect(hint).toBeVisible();
  await build(page);
  await expect(hint).toHaveCount(0);
  await pick(page, "Before tune");
  await expect(c1(page)).toHaveValue("33");
  await expect(hint).toBeVisible();
  // Built from Before tune: the new parts are a variant of their own, and Before tune keeps its hint.
  await build(page);
  await expect(row(page)).toHaveAccessibleName("Variant: Variant 3");
  await expect(hint).toHaveCount(0);
  await pick(page, "Before tune");
  await expect(hint).toBeVisible();
});

test("parts nobody knows the filter of (changed before a reload) get no hint from older parts of the same name", async ({ page }) => {
  test.slow(); // a reload and five builds
  await open(page);
  const { decodeStateAny } = await import("../src/state.ts");
  const hint = card(page).getByText(/^Parts are for /);
  const filter = async (name: string) => {
    await card(page).getByRole("button", { name: /^Filter type: / }).click();
    await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  };
  await c1(page).fill("33");
  await c1(page).press("Enter");
  await expect.poll(async () => JSON.stringify((await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!.speaker.ways[1]!.network)).toContain('"C":33');
  await page.reload();
  await openSystem(page);
  await expect(c1(page)).toHaveValue("33");
  await filter("LR2");
  await expect(hint).toHaveCount(0);
  // A reused name: Variant 2 is built, deleted, and made again from the unknown parts.
  await more(page, "Save as new variant");
  await build(page);
  await more(page, "Delete this variant");
  await expect(c1(page)).toHaveValue("33");
  await filter("LR4");
  await more(page, "Save as new variant");
  await expect(row(page)).toHaveAccessibleName("Variant: Variant 2");
  await expect(c1(page)).toHaveValue("33");
  await expect(hint).toHaveCount(0);
  // Before tune: first parts made for LR2, then the unknown ones.
  await filter("LR2");
  await build(page);
  await c1(page).fill("20");
  await build(page);
  await pick(page, "Variant 1");
  await filter("LR4");
  await build(page);
  await pick(page, "Before tune");
  await expect(c1(page)).toHaveValue("33");
  await expect(hint).toHaveCount(0);
});

test("a tune keeps the parts from before: the toast, the row, Before tune dashed on both charts; Undo takes it all back", async ({ page }) => {
  await open(page);
  await card(page).getByRole("button", { name: /^Goal: / }).click();
  await page.getByRole("menuitemradio", { name: /^Balanced/ }).click();
  await build(page);
  await expect(toast(page)).toContainText("The parts from before are the variant Before tune.", { timeout: 30_000 });
  await row(page).click();
  await expect(page.getByRole("menuitemradio")).toHaveText([/^Variant 1LR4 at .* · \d+ parts$/, /^Before tuneLR4 at .* · \d+ parts$/]);
  await page.keyboard.press("Escape");
  const spl = page.locator('figure[data-chart="system-spl"]');
  await toCharts(page);
  await systemChart(page, "Response");
  await expect(spl.getByRole("button", { name: "Compare: Before tune" })).toBeVisible();
  await expect(spl.locator('path[stroke-dasharray="7 5"]')).toHaveCount(1);
  await spl.getByRole("button", { name: /^Compare/ }).click();
  await page.getByRole("menuitemradio", { name: /^None/ }).click();
  await expect(spl.locator('path[stroke-dasharray="7 5"]')).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(spl.getByRole("button", { name: /^Compare/ })).toHaveCount(0);
  await openSystem(page);
  await expect(c1(page)).toHaveValue("17.5");
  await expect(row(page)).toHaveCount(0);
});

test("a shared link has the crossover in use; with the switch on, the others too", async ({ page }) => {
  const { decodeStateAny } = await import("../src/state.ts");
  await open(page);
  await more(page, "Save as new variant");
  if (phoneBar(page)) {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
  } else await page.locator("header .share-button").click();
  const link = page.getByLabel("Link to this design");
  const kept = async () => (await decodeStateAny((await link.inputValue()).split("#")[1]!))!.speaker.variants;
  await expect(link).toHaveValue(/#/);
  expect(await kept()).toBeUndefined();
  // What the switch does is a line under it: the window has no Help (#1955).
  await expect(page.getByText("On, the link carries the saved variants and Before tune too, and gets longer.")).toBeVisible();
  await page.getByRole("switch", { name: "Include the other variants" }).click();
  await expect.poll(async () => (await kept())?.saved.length).toBe(1);
});

/** The card's hint about parts changed by hand. */
const changed = (page: Page) => card(page).getByText(/you've changed a part/);
async function filter(page: Page, name: string) {
  await card(page).getByRole("button", { name: /^Filter type: / }).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
  await expect(card(page).getByRole("button", { name: new RegExp(`^Filter type: ${name}`) })).toBeVisible();
}
const undo = async (page: Page) => {
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("Control+z");
};
/** The two-way after a build, as a project: `edit` changes it before it is opened. */
async function link(page: Page, edit: (s: import("../src/state.ts").AppState) => import("../src/state.ts").AppState): Promise<string> {
  const { decodeStateAny, encodeState } = await import("../src/state.ts");
  await expect.poll(async () => (await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))?.speaker.ways[1]!.network.length ?? 0).toBeGreaterThan(0);
  return "#" + encodeState(edit((await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!));
}

test("the changed-parts hint goes back with Undo to what those parts were made for (#1947)", async ({ page }) => {
  await open(page);
  await c1(page).fill("33");
  await c1(page).press("Enter");
  await filter(page, "LR2");
  await expect(changed(page)).toHaveText(/^Parts are for LR4 at /);
  await build(page);
  await expect(changed(page)).toHaveCount(0);
  await undo(page);
  await expect(c1(page)).toHaveValue("33");
  await expect(changed(page)).toHaveText(/^Parts are for LR4 at /);
  // Back at the filter type they were made for: nothing to say.
  await filter(page, "LR4");
  await expect(changed(page)).toHaveCount(0);
});

test("parts nobody knows the filter of get no hint after Tune parts and an edit either (#1947)", async ({ page }) => {
  test.slow(); // the app opens twice, and a tune
  await open(page);
  const { setWayXo } = await import("../src/speaker.ts");
  const own = await link(page, (s) => setWayXo(s, 1, { network: s.speaker.ways[1]!.network.map((p, k) => (k === 0 ? { ...p, C: 33 } : p)) }));
  await page.goto("about:blank");
  await start(page, "/app/" + own);
  await openSystem(page);
  await expect(c1(page)).toHaveValue("33");
  await card(page).getByRole("button", { name: /^Goal: / }).click();
  await page.getByRole("menuitemradio", { name: /^Balanced/ }).click();
  await card(page).getByRole("button", { name: "Tune parts" }).click();
  await expect(toast(page)).toContainText("Parts tuned for Balanced.", { timeout: 30_000 });
  await c1(page).fill("47");
  await c1(page).press("Enter");
  await expect(c1(page)).toHaveValue("47");
  await filter(page, "LR2");
  await page.waitForTimeout(500); // a hint would be there by now
  await expect(changed(page)).toHaveCount(0);
});

test("Textbook only: a build whose polarity stays says where the parts from before went (#1947)", async ({ page }) => {
  await open(page);
  await c1(page).fill("33");
  await build(page);
  await expect(c1(page)).toHaveValue("17.5");
  await expect(toast(page)).toContainText(/^The parts from before are the variant Before tune\./);
});

test("a locked resistor keeps its lock with a resistor across after it (#1947)", async ({ page }) => {
  await open(page);
  const { setWayXo } = await import("../src/speaker.ts");
  const own = await link(page, (s) => setWayXo(s, 1, { network: [...s.speaker.ways[1]!.network, { pos: "series", kind: "R", R: 3.3, lock: true }, { pos: "shunt", kind: "R", R: 12 }] }));
  await page.goto("about:blank");
  await start(page, "/app/" + own);
  await openSystem(page);
  const tweeter = page.locator("#panel-system .xo-way").nth(1);
  await expect(tweeter.getByRole("button", { name: "Unlock R1", exact: true })).toBeVisible();
  await expect(tweeter.getByRole("button", { name: "Lock R2", exact: true })).toBeVisible();
});

/** Parts changed by hand, then built again: Response compares with Before tune. */
async function comparing(page: Page) {
  await open(page);
  await c1(page).fill("33");
  await build(page);
  await expect(row(page)).toBeVisible();
}

test("another project opened starts with Compare at None (#1947)", async ({ page }) => {
  await comparing(page);
  // The address follows a moment after the build: a link taken before that has no Before tune.
  const { decodeStateAny } = await import("../src/state.ts");
  await expect.poll(async () => !!(await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))?.speaker.variants?.before).toBe(true);
  const other = await link(page, (s) => ({ ...s, power: 2 }));
  await toCharts(page);
  await systemChart(page, "Response");
  const spl = page.locator('figure[data-chart="system-spl"]');
  await expect(spl.getByRole("button", { name: "Compare: Before tune" })).toBeVisible();
  await page.evaluate((h) => void (location.hash = h), other);
  await expect(spl).toHaveCount(0); // it opens at its first way
  await openSystem(page);
  await toCharts(page);
  await systemChart(page, "Response");
  await expect(spl.getByRole("button", { name: "Compare: None" })).toBeVisible();
  await expect(spl.locator('path[stroke-dasharray="7 5"]')).toHaveCount(0);
});

test("the forum image has the compared variant's curves (#1947)", async ({ page }) => {
  // The image draws each chart from its serialized SVG: keep those to look for the dashes.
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
  await comparing(page);
  if (phoneBar(page)) {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
  } else await page.locator("header .share-button").click();
  await expect(page.locator(".share-window img").first()).toBeVisible({ timeout: 30_000 });
  const dashed = await page.evaluate(() => (window as unknown as { svgs: string[] }).svgs.filter((x) => /7 5|7px, 5px/.test(x)).length);
  expect(dashed, "Response and Impedance").toBe(2);
});

test("four variants saved: the menu says why there can't be a fifth (#1947)", async ({ page }) => {
  await open(page);
  for (let k = 0; k < 4; k++) await more(page, "Save as new variant");
  await card(page).getByRole("button", { name: "More for Crossover" }).click();
  const item = page.getByRole("menuitem", { name: /^Save as new variant/ });
  await expect(item).toBeDisabled();
  await expect(item.getByText("4 are saved: delete one first")).toBeVisible();
});
