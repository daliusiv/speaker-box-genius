import { expect, test, type Page } from "@playwright/test";
import { openSystem, start, systemChart } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** Tuning the parts that are there (#590, #591): Tune parts, the lock on a part, and the card's Target. */
const panel = (page: Page) => page.locator("#panel-system");
const c1 = (page: Page) => panel(page).locator(".xo-way").nth(1).getByLabel("C1 capacitance");
const button = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });
const line = (page: Page) => panel(page).getByText(/^(Parts tuned|Nothing better found) for /);
const toast = (page: Page) => page.locator(".toast");
const c1Lock = (page: Page, name: "Lock C1" | "Unlock C1") => panel(page).locator(".xo-way").nth(1).getByRole("button", { name, exact: true });
async function goal(page: Page, name: string) {
  await panel(page).getByRole("button", { name: /^Goal: / }).click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).click();
}
async function open(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await button(page, "Build crossover").click();
  await expect(c1(page)).toHaveValue("17.5");
}

test("Tune parts tunes what is there around a locked part; Before tune is kept, no hint asks to build again, one Undo takes it back", async ({ page }) => {
  await open(page);
  await expect(button(page, "Tune parts")).toBeDisabled();
  await expect(button(page, "Tune parts")).toHaveAttribute("title", "Pick a goal other than Textbook only first");
  await goal(page, "Balanced");
  await c1Lock(page, "Lock C1").click();
  await expect(c1Lock(page, "Unlock C1")).toHaveAttribute("aria-pressed", "true");
  const others = panel(page).locator(".xo-way").nth(1).getByLabel("L1 inductance");
  const l1 = await others.inputValue();
  await button(page, "Tune parts").click();
  await expect(line(page)).toHaveText(/^Parts tuned for Balanced: on axis ±[\d.]+ → ±[\d.]+ dB · .* parts\.$/, { timeout: 30_000 });
  await expect(toast(page)).toContainText(/^Parts tuned for Balanced\..*The parts from before are the variant Before tune\./);
  await expect(c1(page)).toHaveValue("17.5");
  await expect(others).not.toHaveValue(l1);
  await expect(c1Lock(page, "Unlock C1")).toHaveCount(1);
  await expect(panel(page).getByRole("button", { name: /^Variant: / })).toBeVisible();
  // Building again would replace these parts, so a changed setting doesn't ask for it.
  await goal(page, "Flattest");
  await expect(panel(page).getByText(/Build crossover to/)).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(panel(page).getByRole("button", { name: /^Goal: / })).toHaveAccessibleName("Goal: Balanced");
});

test("a part locked while Tune parts runs ends the run: the lock and every part stay", async ({ page }) => {
  await open(page);
  await goal(page, "Balanced");
  // Both presses in one go, so the tune can't finish between them.
  await panel(page).evaluate((el) => {
    const press = (name: string, at: ParentNode = el) => [...at.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name)!.click();
    press("Tune parts");
    return new Promise<void>((done) => requestAnimationFrame(() => (press("Lock C1", el.querySelectorAll(".xo-way")[1]!), done())));
  });
  await expect(c1Lock(page, "Unlock C1")).toHaveCount(1);
  await expect(button(page, "Tune parts")).toBeEnabled();
  // Longer than the tune takes: no answer comes in later.
  await page.waitForTimeout(6000);
  await expect(c1(page)).toHaveValue("17.5");
  await expect(c1Lock(page, "Unlock C1")).toHaveCount(1);
  await expect(line(page)).toHaveCount(0);
});

test("the L-pad's resistors have no lock; with every part locked Tune parts says so", async ({ page }) => {
  await open(page);
  await goal(page, "Balanced");
  const level = panel(page).locator(".xo-way").nth(1).getByLabel("Level", { exact: true });
  await panel(page).locator(".xo-way").nth(1).locator("summary", { hasText: "Alignment" }).click();
  await level.fill("-6");
  await expect(panel(page).locator(".xo-way").nth(1).getByLabel("R2 resistance")).toBeVisible();
  const locks = panel(page).getByRole("button", { name: /^Lock / });
  const parts = await panel(page).locator(".xo-part").count();
  const free = await locks.count();
  expect(free).toBe(parts - 2);
  for (let n = free; n > 0; n--) await locks.first().click();
  await expect(button(page, "Tune parts")).toBeDisabled();
  await expect(button(page, "Tune parts")).toHaveAttribute("title", "Every part is locked");
});

test("Target: the row says what is aimed at, both tunes wait for a band an octave wide, Targets draws the line; a link keeps it", async ({ page }) => {
  await open(page);
  await goal(page, "Balanced");
  const fold = panel(page).locator("details", { has: page.getByLabel("Judged from") });
  await expect(fold.locator("summary")).toContainText(/Flat · \d+ Hz–15 kHz/);
  await fold.locator("summary").click();
  await fold.getByLabel("Tilt").fill("-1");
  await expect(fold.locator("summary")).toContainText("−1 dB/oct · ");
  await fold.getByLabel("Judged from").fill("1000");
  await fold.getByLabel("Judged to").fill("1500");
  for (const name of ["Build crossover", "Tune parts"]) {
    await expect(button(page, name)).toBeDisabled();
    await expect(button(page, name)).toHaveAttribute("title", "Judged to must be at least an octave above Judged from");
  }
  await fold.getByLabel("Judged to").fill("");
  await fold.getByLabel("Judged from").fill("250");
  await expect(button(page, "Tune parts")).toBeEnabled();
  // Text that isn't a value holds both too.
  await fold.getByLabel("Tilt").fill("-9");
  await expect(button(page, "Tune parts")).toBeDisabled();
  await fold.getByLabel("Tilt").fill("-1");
  // Loaded before the poll: the first import can take longer than a poll waits.
  const { decodeStateAny } = await import("../src/state.ts");
  await expect.poll(async () => {
    const c = (await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!.speaker.crossover;
    return [c.tilt, c.judge];
  }).toEqual([-1, [250, null]]);
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await tab.isVisible()) await tab.click();
  await systemChart(page, "Response");
  const spl = page.locator('figure[data-chart="system-spl"]');
  await spl.getByRole("button", { name: "Target slopes" }).click();
  await expect(spl.getByText("Target", { exact: true }).first()).toBeAttached();
});
