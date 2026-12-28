import { expect, test, type Page } from "@playwright/test";
import { openAddWaySheet, phoneBar, pickView, settled, start, waySwitch } from "./nav.ts";
import { SURFACES, TWO_WAY } from "./surfaces.ts";

/** Six small fixes on a way's page, its dropdowns and the Speaker bar (#1653, #1706, #1720, #1721, #1905). */

/** SHOT_DIR=<dir>: the before / after pictures for the PR. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}-${phoneBar(page) ? "phone" : "desktop"}.png` });
};

test("Power: a 5-digit drive shows whole in its field", async ({ page }) => {
  test.skip(phoneBar(page), "the phone's drive is a chip");
  await page.setViewportSize({ width: 1366, height: 768 });
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, power: 10000 }));
  const field = page.getByRole("textbox", { name: "Drive (W)" });
  await expect(field).toHaveValue("10000");
  await shot(page, "1-power");
  expect(await field.evaluate((e: HTMLInputElement) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test("a transmission line's volume is the same on the way's button, the phone's summary line and the Boxes table", async ({ page }) => {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const s = { ...DEFAULT_STATE, designs: [{ ...newDesign("line", []), id: "b" }] };
  await start(page, "/app/#" + encodeState({ ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: "b" })) } }));
  const summary = page.locator(".summary").first();
  if (phoneBar(page)) await summary.locator(".summary-fold").click();
  const vb = (await summary.locator("tbody tr").first().innerText()).match(/[\d.]+/)![0];
  await shot(page, "2-line");
  if (phoneBar(page)) {
    await expect(summary.locator(".summary-driver")).toContainText(` ${vb} L`);
    await waySwitch(page).click();
    await expect(page.locator(".way-switch").getByRole("menuitemradio").first()).toContainText(` ${vb} L`);
  } else await expect(page.locator("nav.speaker-bar").getByRole("tab").first()).toContainText(` ${vb} L`);
});

test("T/S editor: a tweeter's worked-out Vas fits its cell", async ({ page }) => {
  const { threeWay } = await import("../test/tuneSpeakers.ts");
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(threeWay().state));
  await pickView(page, "Tweeter");
  await settled(page);
  // A tweeter with no box has one panel: a title, no Driver tab, except in the phone's bottom bar.
  if (phoneBar(page)) await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).locator("visible=true").first();
  if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
  const vas = page.locator(".ts-editor").first().getByRole("textbox", { name: /^Vas/ });
  await vas.scrollIntoViewIfNeeded();
  await shot(page, "3-vas");
  await expect(vas).toHaveAttribute("placeholder", "0.008");
});

test("a dropdown opened with a click: the arrow keys move from the ticked choice", async ({ page }) => {
  test.skip(phoneBar(page), "a mouse and a keyboard");
  const card = await SURFACES["boxes-line"]!.open(page);
  const field = card.getByRole("button", { name: /^Type: / });
  const names = async () => (await page.getByRole("menuitemradio").allInnerTexts()).map((t) => t.split("\n")[0]!);
  for (const [key, step] of [["ArrowDown", 1], ["ArrowUp", -1]] as const) {
    await field.click();
    const ticked = await page.locator("[role=menuitemradio]").evaluateAll((els) => els.findIndex((e) => e.getAttribute("aria-checked") === "true"));
    const all = await names();
    await page.keyboard.press(key);
    await shot(page, `4-${key}`);
    const focused = await page.locator("[role=menuitemradio]").evaluateAll((els) => els.indexOf(document.activeElement as HTMLElement));
    expect(focused, `${key} from "${all[ticked]}"`).toBe((ticked + step + all.length) % all.length);
    await page.keyboard.press("Escape");
  }
});

test("System and Build open at their top from the Speaker bar; between two ways the page stays where it is", async ({ page }) => {
  await start(page, `/app/${TWO_WAY}`);
  const y = () => page.evaluate(() => Math.round(scrollY));
  const down = async () => {
    await page.evaluate(() => window.scrollTo({ top: 900 }));
    await expect.poll(y).toBeGreaterThan(500);
  };
  await pickView(page, "System");
  await settled(page);
  await down();
  await pickView(page, "Build");
  await settled(page);
  await shot(page, "5-build");
  await expect.poll(y).toBe(0);
  await pickView(page, 0);
  await settled(page);
  await down();
  const at = await y();
  await pickView(page, 1);
  await settled(page);
  await expect.poll(y).toBeGreaterThan(at / 2);
});

test("the toast after Add a way points at the switcher", async ({ page }) => {
  const { readFileSync } = await import("node:fs");
  // One tweeter as the whole database: CI's UI job builds the app without `pnpm build:db`.
  const { traced: _t, files: _f, ...rec } = JSON.parse(readFileSync(new URL("../../../drivers/sb-acoustics/sb26adc-c000-4.json", import.meta.url), "utf8"));
  const id = "sb-acoustics/sb26adc-c000-4";
  const index = { generated: "test", brands: {}, filesOnly: [], passiveRadiators: [], drivers: [{ id, brand: rec.brand, model: rec.model, type: rec.type, ohms: rec.nominal_ohms, size_in: rec.size_in, fs: rec.ts.fs, sd_cm2: rec.ts.sd_cm2 }] };
  await page.context().route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.context().route("**/db/sb-acoustics.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ drivers: { [id]: rec }, passiveRadiators: {} }) }));
  await start(page);
  await openAddWaySheet(page);
  const sheet = page.locator("dialog.add-way");
  await sheet.getByRole("radio", { name: /^Tweeter/ }).check();
  await sheet.getByRole("button", { name: "Next" }).click();
  await sheet.getByRole("button", { name: /^Choose a / }).click();
  const row = page.locator("dialog[open]").last().locator("tbody tr").first();
  await row.waitFor();
  // Past the list's tap guard (a tap as the rows appear doesn't pick).
  await page.waitForTimeout(500);
  await row.click();
  await sheet.getByRole("button", { name: "Add tweeter" }).click();
  await expect(page.getByText(/^Added the tweeter/)).toBeVisible();
  await shot(page, "6-toast");
  await expect(page.getByText(/^Added the tweeter/)).toContainText(phoneBar(page) ? "Pick a way below to switch." : "Pick a way above to switch.");
});
