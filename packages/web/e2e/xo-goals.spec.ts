import { expect, test, type Page } from "@playwright/test";
import { openSystem, pickView, settled, start } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** The Crossover card's goals: Build crossover tunes the starting point (#1237). */
const panel = (page: Page) => page.locator("#panel-system");
const c1 = (page: Page) => panel(page).locator(".xo-way").nth(1).getByLabel("C1 capacitance");
const line = (page: Page) => panel(page).getByText(/^Tuned for /);
const goal = (page: Page) => panel(page).getByRole("button", { name: /^Goal: / });
const changed = (page: Page) => panel(page).getByText("Settings changed: Build crossover to update.");
const toast = (page: Page) => page.locator(".toast");

async function pick(page: Page, name: string) {
  await goal(page).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
}
const press = (page: Page) => panel(page).getByRole("button", { name: "Build crossover" }).click();
async function open(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
}
async function state(page: Page) {
  const { decodeStateAny } = await import("../src/state.ts");
  return decodeStateAny(await page.evaluate(() => location.hash.slice(1)));
}
const xo = async (page: Page) => (await state(page))!.speaker.ways.map((w) => ({ n: w.network, l: w.level_db, i: w.invert }));

test("a project from before goals opens on Textbook only and builds what it always did: no tune, no line", async ({ page }) => {
  await open(page);
  await expect(goal(page)).toHaveAccessibleName("Goal: Textbook");
  await press(page);
  await expect(c1(page)).toHaveValue("17.5");
  await expect(line(page)).toHaveCount(0);
  await expect(panel(page).locator(".finder-progress")).toHaveCount(0);
  expect((await state(page))!.speaker.crossover.goal).toBeUndefined();
});

test("Build crossover tunes for the goal: the line, the toast, levels already matched, and one Undo takes it all back", async ({ page }) => {
  await open(page);
  // Textbook parts first, so there is something to go back to; then a goal: the parts stay until the next build.
  await press(page);
  await expect(c1(page)).toHaveValue("17.5");
  await expect.poll(async () => (await xo(page))[1]!.n.length).toBeGreaterThan(0);
  const before = await xo(page);
  await pick(page, "Balanced");
  await expect(c1(page)).toHaveValue("17.5");
  await expect(changed(page)).toBeVisible();
  await press(page);
  await expect(line(page)).toHaveText(/^Tuned for Balanced: on axis ±[\d.]+ → ±[\d.]+ dB · listening window ±[\d.]+ → ±[\d.]+ dB · lowest impedance [\d.]+ Ω · \d+ parts\.$/, { timeout: 15_000 });
  await expect(toast(page)).toContainText("Crossover built and tuned for Balanced.");
  await expect(c1(page)).not.toHaveValue("17.5");
  await expect(changed(page)).toHaveCount(0);
  // Tuned parts aren't "changed by hand".
  await expect(panel(page).getByText(/you've changed a part/)).toHaveCount(0);
  await expect.poll(() => xo(page)).not.toEqual(before);
  const tuned = await xo(page);
  await panel(page).getByRole("button", { name: "Match levels" }).click();
  await expect(toast(page)).toContainText("Levels already matched.");
  expect(await xo(page)).toEqual(tuned);
  // Parts, levels and polarity back in one step; Redo brings them and the line again.
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect(c1(page)).toHaveValue("17.5");
  await expect.poll(() => xo(page)).toEqual(before);
  await expect(goal(page)).toHaveAccessibleName("Goal: Balanced");
  await expect(line(page)).toHaveCount(0);
  await page.locator(".undo-redo").getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => xo(page)).toEqual(tuned);
  await expect(line(page)).toBeVisible();
});

test("the toast's Undo takes the build back; a link reopens with the goal and the tuned parts", async ({ page }) => {
  await open(page);
  await pick(page, "Flattest on axis");
  await panel(page).getByLabel("Lowest impedance").fill("4");
  await press(page);
  await expect(line(page)).toBeVisible({ timeout: 15_000 });
  await expect(toast(page)).toContainText("tuned for Flattest on axis");
  await expect.poll(async () => (await xo(page))[1]!.n.length).toBeGreaterThan(0);
  const tuned = await xo(page);
  await page.reload();
  await settled(page);
  await openSystem(page);
  await expect(goal(page)).toHaveAccessibleName("Goal: Flattest");
  await expect(panel(page).getByLabel("Lowest impedance")).toHaveValue("4");
  expect(await xo(page)).toEqual(tuned);
  await expect(panel(page).getByText(/you've changed a part/)).toHaveCount(0);
  // Built again from there, the toast takes it back to the parts of the link.
  await pick(page, "Easy on the amplifier");
  await press(page);
  await expect(toast(page)).toContainText("tuned for Easy on the amplifier", { timeout: 15_000 });
  await page.waitForTimeout(450);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => xo(page)).toEqual(tuned);
});

test("after a tune a changed setting waits for the next build, and says so; Zobels and the baffle step stay in", async ({ page }) => {
  await open(page);
  await pick(page, "Balanced");
  await press(page);
  await expect(line(page)).toBeVisible({ timeout: 15_000 });
  const tuned = await c1(page).inputValue();
  // Filter point: nothing moves but the hint.
  const point = panel(page).getByLabel("Crossover point");
  await point.fill("2000");
  await expect(changed(page)).toBeVisible();
  await expect(c1(page)).toHaveValue(tuned);
  await point.fill("");
  await expect(changed(page)).toHaveCount(0);
  // The switches wait too, and the next build has their parts.
  const zobels = panel(page).getByLabel("Zobels");
  const bsc = panel(page).getByLabel("Baffle step (BSC)");
  await zobels.click();
  await bsc.click();
  await expect(panel(page).getByText("Zobels and the baffle step are added when you build the crossover.")).toBeVisible();
  await expect(panel(page).getByLabel("Z1 resistance")).toHaveCount(0);
  await press(page);
  await expect(panel(page).getByLabel("Z1 resistance")).toHaveCount(1, { timeout: 15_000 });
  await expect(panel(page).getByLabel("B1 resistance")).toHaveCount(1);
  await expect(zobels).toBeChecked();
  await expect(bsc).toBeChecked();
  await expect(panel(page).getByLabel("Step", { exact: true })).toHaveValue("4");
  await expect(panel(page).getByText(/when you build the crossover/)).toHaveCount(0);
  // A part by hand: the line's figures no longer hold, so it goes.
  await c1(page).fill("10");
  await expect(line(page)).toHaveCount(0);
});

test("while it tunes the card is locked with a progress row; Stop keeps the best so far", async ({ page }) => {
  // The worker's first answer, then nothing more: as a long tune on a slow phone.
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, o?: WorkerOptions) {
        super(url, o);
        if (!String(url).includes("tuneWorker")) return;
        let n = 0;
        this.addEventListener("message", (e) => {
          const m = (e as MessageEvent).data as { best?: { improved: boolean }; done?: boolean };
          if (m.done || (m.best?.improved && n++ > 0)) e.stopImmediatePropagation();
        });
      }
    } as typeof Worker;
  });
  await open(page);
  await pick(page, "Wide sweet spot");
  await press(page);
  const row = panel(page).locator(".finder-progress");
  await expect(row).toContainText("Tuning for Wide sweet spot…");
  await expect(row).toContainText(/2 \/ 10 s/, { timeout: 5_000 });
  for (const name of ["Build crossover", "Match levels"]) await expect(panel(page).getByRole("button", { name })).toBeDisabled();
  await expect(goal(page)).toBeDisabled();
  for (const name of ["Crossover point", "Lowest impedance", "Zobels", "Baffle step (BSC)", "L-pad"]) await expect(panel(page).getByLabel(name)).toBeDisabled();
  await row.getByRole("button", { name: "Stop" }).click();
  await expect(line(page)).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(goal(page)).toBeEnabled();
  await expect(c1(page)).toBeVisible();
});

test("a tune that breaks leaves the textbook parts and says so; leaving the Ways tab ends one with nothing changed", async ({ page }) => {
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, o?: WorkerOptions) {
        super(url, o);
        const mode = (window as unknown as { tune?: string }).tune;
        if (String(url).includes("tuneWorker")) this.postMessage = (m: unknown) => (mode === "hang" ? undefined : super.postMessage(mode === "break" ? {} : m));
      }
    } as typeof Worker;
  });
  await open(page);
  await pick(page, "Balanced");
  await page.evaluate(() => ((window as unknown as { tune: string }).tune = "hang"));
  await press(page);
  await expect(panel(page).locator(".finder-progress")).toBeVisible();
  await pickView(page, "Tweeter");
  await expect(panel(page)).toHaveCount(0);
  await openSystem(page);
  await expect(panel(page).locator(".finder-progress")).toHaveCount(0);
  await expect(c1(page)).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as { tune: string }).tune = "break"));
  await press(page);
  await expect(toast(page)).toContainText("The tune didn't work: the crossover has the starting point's parts.");
  await expect(c1(page)).toHaveValue("17.5");
  // No setting changed: nothing says so.
  await expect(changed(page)).toHaveCount(0);
});

test("an Undo that takes the goal back while it tunes ends the tune: no parts for a goal the card no longer shows", async ({ page }) => {
  // The worker never answers: as a tune still running.
  await page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, o?: WorkerOptions) {
        super(url, o);
        if (String(url).includes("tuneWorker")) this.postMessage = () => undefined;
      }
    } as typeof Worker;
  });
  await open(page);
  await press(page);
  await expect(c1(page)).toHaveValue("17.5");
  await pick(page, "Balanced");
  await press(page);
  const row = panel(page).locator(".finder-progress");
  await expect(row).toBeVisible();
  // The card is locked, Undo isn't: it takes the goal back to Textbook.
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect(goal(page)).toHaveAccessibleName("Goal: Textbook");
  await expect(row).toHaveCount(0);
  await expect(goal(page)).toBeEnabled();
  await expect(c1(page)).toHaveValue("17.5");
  await expect(line(page)).toHaveCount(0);
});

test("#1898: while Lowest impedance holds a value that wasn't taken, Build crossover waits", async ({ page }) => {
  await open(page);
  const box = panel(page).getByLabel("Lowest impedance");
  const button = panel(page).getByRole("button", { name: "Build crossover" });
  await expect(button).toBeEnabled();
  for (const bad of ["100", "0", "abc"]) {
    await box.fill(bad);
    await expect(button).toBeDisabled();
    await box.fill("");
    await expect(button).toBeEnabled();
  }
  await box.fill("4");
  await expect(button).toBeEnabled();
});
