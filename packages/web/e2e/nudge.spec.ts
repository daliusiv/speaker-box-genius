import { expect, test, type Page } from "@playwright/test";
import { nudge } from "../src/ui/nudge.ts";

/** Open the app with the start dialog closed, fonts loaded. */
async function open(page: Page) {
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
}

test("T/S editor: ↑ nudges a typed value, which stays typed; a calculated cell ignores the arrows", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard: desktop");
  await open(page);
  await page.getByRole("tab", { name: /Driver/ }).first().click();
  const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
  if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
  const ts = page.getByRole("region", { name: "T/S parameters" });
  const typed = ts.locator(".ui-compact[data-state=typed]");
  await expect(typed.first()).toBeVisible();
  const count = await typed.count();
  // Clear one typed cell so it's calculated, then nudge another.
  await typed.first().locator("input").fill("");
  await expect(ts.locator(".ui-compact[data-state=typed]")).toHaveCount(count - 1);
  const grey = ts.locator(".ui-compact[data-state=calculated] input").first();
  await grey.press("ArrowUp");
  await expect(grey).toHaveValue("");
  const cell = ts.locator(".ui-compact[data-state=typed]").first();
  const input = cell.locator("input");
  const before = Number(await input.inputValue());
  await input.press("ArrowUp");
  await expect(input).toHaveValue(String(nudge(before, 1)));
  await expect(cell).toHaveAttribute("data-state", "typed");
  await expect(ts.locator(".ui-compact[data-state=typed]")).toHaveCount(count - 1);
});

test("Help sheet: the keyboard tip shows on desktop, not on phones", async ({ page }, info) => {
  await open(page);
  await page.getByRole("tab", { name: /Driver/ }).first().click();
  await page.getByRole("button", { name: "More for Driver" }).click();
  await page.getByRole("menu", { name: "More for Driver" }).getByRole("menuitem", { name: "Help" }).click();
  await expect(page.getByRole("dialog", { name: "Driver" })).toBeVisible();
  const tip = page.locator(".ui-help-tip");
  if (info.project.name === "desktop") await expect(tip).toBeVisible();
  else await expect(tip).toBeHidden();
});

test("Number boxes: one click selects the number so typing replaces it; a second click places the caret; the unit focuses the box", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "mouse: desktop");
  await open(page);
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  const field = page.locator("#panel-boxes .ui-field .ui-number input").first();
  await expect(field).toBeVisible();
  const before = await field.inputValue();
  expect(before).not.toBe("");
  await field.click();
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, before.length]);
  await page.keyboard.type("7");
  await expect(field).toHaveValue("7");
  // Now focused: a click puts the caret where it lands, nothing selected.
  await field.click();
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe(0);
  await page.keyboard.press("Escape");
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  // A press on the unit inside the box focuses the input (and selects its number).
  const unit = page.locator("#panel-boxes .ui-field .ui-number:has(.ui-number-unit)").first();
  await unit.locator(".ui-number-unit").click();
  const inner = unit.locator("input");
  await expect(inner).toBeFocused();
  const v = await inner.inputValue();
  expect(await inner.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, v.length]);
});

test("T/S editor: Paste from datasheet reads the values; the cells are kit compact fields", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
  if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
  const ts = page.locator(".ts-editor").first();
  await expect(ts.locator(".ui-compact").first()).toBeVisible();
  await page.getByRole("button", { name: "T/S actions" }).locator("visible=true").first().click();
  await page.getByRole("menuitem", { name: "Paste from datasheet…" }).locator("visible=true").first().dispatchEvent("click");
  const text = page.getByRole("textbox", { name: "Datasheet text" });
  await expect(text).toBeVisible();
  await text.fill("Fs 31 Hz");
  await page.getByRole("button", { name: "Use these values" }).click();
  await expect(text).toBeHidden();
  await expect(ts.locator(".ui-compact", { hasText: "Fs" }).locator("input")).toHaveValue("31");
});

test("Power slider: the arrow keys move it from 1 W and back, a held key too; a click still sets it (#1681)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard: desktop");
  await open(page);
  const slider = page.getByRole("slider", { name: "Power" });
  await expect(slider).toHaveAttribute("aria-valuetext", /^1 W/);
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /^1\.1 W/);
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", /^1 W/);
  // Held: the key repeats before it comes up.
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /^1\.4 W/);
  // A key released during a drag leaves the drag smooth: the thumb never goes back.
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 8, y);
  await page.mouse.down();
  await page.keyboard.press("Shift");
  let at = -1;
  for (let x = 8; x <= 40; x += 2) {
    await page.mouse.move(box.x + x, y);
    const now = Number(await slider.inputValue());
    expect(now).toBeGreaterThanOrEqual(at);
    at = now;
  }
  await page.mouse.up();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(slider).toHaveAttribute("aria-valuetext", /^(9\d|1[01]\d)(\.\d)? W/);
});
