import { expect, test, type Page } from "@playwright/test";
import { choose, openSystem, settled, start } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** System › Crossover's small fixes of 25 Dec: #1943, #1956, #1962, #1970 item 1, #1972, #1973. */
const way = (page: Page, i: number) => page.locator("#panel-system .xo-way").nth(i);
const c1 = (page: Page) => way(page, 1).getByLabel("C1 capacitance");
const card = (page: Page, title: string) => page.locator("#panel-system .ui-card, .system-panel .ui-card").filter({ has: page.locator(".ui-card-title", { hasText: new RegExp(`^${title}$`) }) }).first();
const toast = (page: Page) => page.locator(".toast");
const build = (page: Page) => page.getByRole("button", { name: "Build crossover" }).click();

async function twoWay(page: Page, crossover: Record<string, unknown> = {}) {
  const { decodeStateAny, encodeState } = await import("../src/state.ts");
  const { setCrossover } = await import("../src/speaker.ts");
  await start(page, "/app/#" + encodeState(setCrossover((await decodeStateAny(TWO_WAY.slice(1)))!, crossover)));
  await openSystem(page);
}

test("Snap values: one undo while typing gives the old value back; a new part starts on the series (#1943)", async ({ page }) => {
  await twoWay(page, { snap: "E24" });
  await build(page);
  await expect(c1(page)).toHaveValue("18");
  await c1(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("21.3");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(c1(page)).toHaveValue("18");
  await expect(toast(page)).toHaveCount(0);
  await way(page, 0).getByRole("button", { name: "Add part…" }).click();
  await page.getByRole("menuitem", { name: "Shelf in line" }).click();
  // 4 Ω isn't an E24 value: 3.9 is.
  await expect(way(page, 0).getByLabel(/^Z\d resistance$/)).toHaveValue("3.9");
});

test("Snap all leaves a locked part, and the line counts the rows that would change (#1943)", async ({ page }) => {
  await twoWay(page);
  await build(page);
  await expect(c1(page)).toHaveValue("17.5");
  await way(page, 1).getByRole("button", { name: "Lock C1" }).click();
  await openSystem(page, "Parts");
  const list = card(page, "Parts list");
  await choose(list, "Snap values", "E24");
  const marked = list.locator(".parts-value > small", { hasText: "(exact" });
  await expect(marked.first()).toBeVisible();
  const n = await marked.count();
  await expect(list.getByText(n === 1 ? "1 value isn't on E24 yet." : `${n} values aren't on E24 yet.`)).toBeVisible();
  await list.getByRole("button", { name: "Snap all to E24" }).click();
  await expect(marked).toHaveCount(0);
  await expect(list.getByText(/on E24 yet/)).toHaveCount(0);
  await openSystem(page, "Ways");
  await expect(c1(page)).toHaveValue("17.5");
});

test("Help lists Goal once, with its choices (#1956)", async ({ page }) => {
  await twoWay(page);
  await page.getByRole("button", { name: "More for Crossover" }).click();
  await page.getByRole("menuitem", { name: "Help" }).click();
  const sheet = page.getByRole("dialog", { name: "Crossover" });
  await expect(sheet.locator("dt", { hasText: /^Goal$/ })).toHaveCount(1);
  await expect(sheet.locator("dd").filter({ hasText: "What the tune aims for." })).toContainText("Textbook only: The filter type's parts as they are, no tuning");
});

test("DSP export: a subwoofer's low-pass alone is there to download; EQ for another box says so (#1962)", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { setRole } = await import("../src/speaker.ts");
  const sub = setRole({ ...DEFAULT_STATE, eq: [], highPass: { ...DEFAULT_STATE.highPass, on: false }, lowPass: { on: true, type: "linkwitz-riley", order: 4, freq: 80 } }, 0, "subwoofer");
  if (typeof sub === "string") throw new Error(sub);
  const row = page.locator("#panel-system .ui-section").filter({ has: page.locator(".ui-section-title", { hasText: /^DSP export$/ }) }).first();
  const open = async (s: typeof sub) => {
    await page.goto("about:blank");
    await start(page, "/app/#" + encodeState(s));
    await openSystem(page);
    if (!(await row.evaluate((d) => (d as HTMLDetailsElement).open))) await row.locator("summary").click();
  };
  await open(sub);
  await expect(row).toContainText("The low-pass as biquads.");
  await expect(row.locator("summary")).toContainText("Equalizer APO");
  await expect(row.getByRole("button", { name: "Download" })).toBeEnabled();
  // The second box isn't the one in the speaker.
  await open({ ...sub, lowPass: { ...sub.lowPass, on: false }, eq: [{ id: "e1", on: true, target: sub.designs[1]!.id, type: "peak", freq: 45, gain_db: -3, q: 2 }] });
  await expect(row).toContainText("The EQ above is for another box, not the one in the speaker.");
  await expect(row.getByRole("button", { name: "Download" })).toBeDisabled();
});

test("the baffle step's Step is the one set, also after a tune and a reload (#1972)", async ({ page }) => {
  test.slow();
  await twoWay(page, { goal: "balanced", minZ: 1 });
  const step = card(page, "Crossover").getByLabel("Step", { exact: true });
  await page.getByRole("switch", { name: "Baffle step (BSC)" }).click();
  await step.fill("3.5");
  await build(page);
  await expect(page.getByText(/^Tuned for Balanced: /)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Tune parts" }).click();
  await expect(page.getByText(/^(Parts tuned|Nothing better found) for Balanced/).first()).toBeVisible({ timeout: 30_000 });
  await expect(step).toHaveValue("3.5");
  await settled(page);
  const { decodeStateAny } = await import("../src/state.ts");
  await expect.poll(async () => ((await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!.speaker.crossover.step as { db: number } | undefined)?.db, { timeout: 20_000 }).toBe(3.5);
  const url = page.url();
  await page.goto("about:blank");
  await start(page, url);
  await openSystem(page);
  await expect(step).toHaveValue("3.5");
});

test("Build crossover under the Lowest impedance: the line says so, and one Undo takes it all back (#1973)", async ({ page }) => {
  test.slow();
  await twoWay(page, { goal: "balanced", minZ: 8 });
  const parts = way(page, 1).locator(".xo-part");
  const before = await parts.count();
  await build(page);
  await expect(page.getByText(/^Tuned for Balanced: .* · lowest impedance [\d.]+ Ω, under your 8 Ω · \d+ parts\.$/)).toBeVisible({ timeout: 45_000 });
  await expect(toast(page)).toContainText("Crossover built and tuned for Balanced.");
  await page.waitForTimeout(450); // past the toast's double-click guard
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(parts).toHaveCount(before);
});

test("Schematic: a Zobel's symbol is clear of the value before it (#1970 item 1)", async ({ page }) => {
  const { decodeStateAny, encodeState } = await import("../src/state.ts");
  const { setWaysXo } = await import("../src/speaker.ts");
  const s = setWaysXo((await decodeStateAny(TWO_WAY.slice(1)))!, [
    { network: [{ pos: "series", kind: "L", L: 1, rL: 0.4 }, { pos: "shunt", kind: "C", C: 17.5 }, { pos: "shunt", kind: "RC", R: 6.8, C: 10 }] },
    { network: [{ pos: "series", kind: "C", C: 8.2 }, { pos: "shunt", kind: "L", L: 0.27, rL: 0.2 }, { pos: "shunt", kind: "RC", R: 6.8, C: 1.5 }] },
  ]);
  await start(page, "/app/#" + encodeState(s));
  await openSystem(page);
  const charts = page.getByRole("tablist", { name: "Controls" }).getByRole("tab", { name: "Charts" });
  if (await charts.isVisible()) await charts.click();
  const drawings = page.locator('figure[data-chart="system-schematic"] svg.xo-schematic').locator("visible=true");
  await expect(drawings).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const [value, box] = await drawings.nth(i).evaluate((svg) => {
      const at = (el: Element) => el.getBoundingClientRect();
      const g = [...svg.querySelectorAll(".xo-sch-part")];
      return [at(g[1]!.querySelector(".xo-sch-value")!).right, at(g[2]!.querySelector("rect[stroke-dasharray]")!).left];
    });
    expect(box!, `way ${i}`).toBeGreaterThanOrEqual(value!);
  }
});
