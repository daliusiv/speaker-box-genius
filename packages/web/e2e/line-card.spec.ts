import { expect, test } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/** The Transmission line card (#940, Less clutter #1345 items 40, 54–56): a Preset dropdown, Fb you type, Compare types and Find best line under it. */
test("transmission line card: Preset dropdown, Fb rescales the line, Compare types and Find best line, Hornresp import", async ({ page }, info) => {
  const card = await SURFACES["boxes-line"]!.open(page);
  await expect(card.getByRole("group", { name: "Presets" })).toHaveCount(0);
  await expect(card.getByRole("heading", { name: "Which type suits this driver?" })).toHaveCount(0);
  await expect(card.getByLabel("Tune to")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Set line length" })).toHaveCount(0);

  // Preset: every type with its line; picking one shows its name until a value changes, then Custom.
  const preset = card.getByRole("button", { name: /^Preset: / });
  await preset.click();
  await expect(page.getByRole("menuitemradio")).toHaveText([/^Classic TL/, /^TQWT/, /^Offset TL/, /^MLTL/, /^Front horn/]);
  if (info.project.name === "phone") {
    // On a phone the five presets sit in the dropdown window, all in view (its list doesn't scroll at 390 × 844).
    const win = page.locator('dialog[aria-label="Preset"]');
    await expect(win.getByRole("menuitemradio")).toHaveCount(5);
    expect(await win.locator(".ui-select-window-list").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  }
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-3-${info.project.name}.png` });
  await page.getByRole("menuitemradio", { name: /^TQWT/ }).click();
  await expect(preset).toHaveAccessibleName("Preset: TQWT");
  await card.getByLabel("Driver at").fill("20");
  await expect(preset).toHaveAccessibleName("Preset: Custom");

  // Fb is the tuning you type: Enter rescales the line (its volume follows).
  const volume = card.locator(".ui-readout", { hasText: "Volume" }).locator("output");
  const before = await volume.textContent();
  const fb = card.getByLabel("Fb", { exact: true });
  await fb.fill("28");
  await fb.press("Enter");
  await expect(volume).not.toHaveText(before!);

  // Two full-width buttons under Fb; Find best line opens Smoothest and Deepest.
  await expect(card.getByRole("button", { name: "Compare types" })).toBeEnabled();
  const compare = await card.getByRole("button", { name: "Compare types" }).boundingBox();
  const best = card.getByRole("button", { name: "Find best line" });
  const bestBox = await best.boundingBox();
  expect(Math.abs(compare!.width - bestBox!.width)).toBeLessThan(2);
  expect(bestBox!.y).toBeGreaterThan(compare!.y);
  await best.click();
  await expect(page.getByRole("menuitem")).toHaveText([/^Smoothest/, /^Deepest/]);
  await page.keyboard.press("Escape");

  await card.locator("summary", { hasText: "Hornresp" }).click();
  await card.getByRole("radio", { name: "Import" }).click();
  await expect(card.getByRole("textbox", { name: "Hornresp record" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Read record" })).toBeDisabled();
});
