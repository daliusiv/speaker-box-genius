import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The graphite theme's computed colours and weights on the running app: the rules reach the real
 * screens (cascade included), where the contrast tests only read the tokens.
 */

test.beforeEach(({}, info) => test.skip(info.project.name === "phone", "desktop only"));

/** Open the app on the Boxes tab (the start dialog closed), fonts loaded. */
async function boxes(page: Page) {
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  await page.locator("#panel-boxes .bx-card").first().waitFor();
}

test("cards, charts and fold rows use the graphite surfaces", async ({ page }) => {
  await boxes(page);
  await expect(page.locator("figure.chart").first()).toHaveCSS("background-color", "rgb(21, 26, 35)");
  const vented = page.locator('#panel-boxes .bx-card[data-kind="vented"]');
  await expect(vented).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(vented).toHaveCSS("border-top-color", "rgb(47, 57, 71)");
  await expect(vented.locator(".ui-card-head").first()).toHaveCSS("background-color", "rgb(36, 44, 56)");
  await vented.getByText("Port", { exact: true }).click();
  await expect(vented.locator(".ui-section[open] > .ui-section-body").first()).toHaveCSS("background-color", "rgb(31, 38, 49)");
});

test("buttons, the main button and picker fields", async ({ page }) => {
  await boxes(page);
  const button = page.locator(".top .new-btn");
  await expect(button).toHaveCSS("background-color", "rgb(42, 52, 65)");
  await expect(button).toHaveCSS("border-top-color", "rgb(70, 82, 100)");
  await expect(button).toHaveCSS("font-weight", "500");
  await page.locator(".speaker-bar .add").click();
  const primary = page.locator('dialog[open] .ui-button[data-variant="primary"]').first();
  await expect(primary).toHaveCSS("background-color", "rgb(30, 108, 120)");
  await expect(primary).toHaveCSS("color", "rgb(241, 245, 248)");
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /Driver/ }).first().click();
  const picker = page.locator("#panel-driver .ui-field-button").first();
  await expect(picker).toHaveCSS("background-color", "rgb(17, 22, 30)");
  await expect(picker).toHaveCSS("font-weight", "400");
});

test("selected way tab, chips and switches use the teal tint", async ({ page }) => {
  await boxes(page);
  const tab = page.locator(".way-tab.on").first();
  await expect(tab).toHaveCSS("background-color", "rgb(29, 56, 65)");
  await expect(tab).toHaveCSS("border-top-color", "rgb(63, 141, 152)");
  const choice = page.locator('.ui-segmented[data-variant="pill"] button[aria-checked="true"]').first();
  await expect(choice).toHaveCSS("color", "rgb(143, 220, 228)");
  await expect(choice).toHaveCSS("font-weight", "500");
});

test("summary emphasis", async ({ page }) => {
  await boxes(page);
  await expect(page.locator(".summary .summary-f3").first()).toHaveCSS("font-weight", "600");
});

test("curves are 2.5 px, axis numbers use the label tone", async ({ page }) => {
  await boxes(page);
  await expect(page.locator('figure.chart .chart-body path[data-base-sw="2.5"]').first()).toBeAttached();
  await expect(page.locator('figure.chart .chart-body path[data-base-sw="2"]:not(.handle-mark)')).toHaveCount(0);
  await expect(page.locator("figure.chart .tick").first()).toHaveCSS("fill", "rgb(183, 192, 204)");
});

/** How far the slider's fill is from where its value stands, in percent of the track. */
const fillError = (slider: Locator) =>
  slider.evaluate((el: HTMLInputElement) => {
    const at = ((el.valueAsNumber - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100;
    return Math.abs(parseFloat(getComputedStyle(el).getPropertyValue("--fill")) - at);
  });

test("the slider fill follows the value", async ({ page }) => {
  await boxes(page);
  const slider = page.locator(".drive-bar .ui-slider").first();
  // From 100 W: at the 1 W it opens with, one key step (0.01 of a decade) is less than the 0.1 W the drive rounds to.
  for (let i = 0; i < 5; i++) await slider.press("PageUp");
  await expect(slider).toHaveValue("2");
  expect(await fillError(slider)).toBeLessThan(0.1);
  const before = await slider.inputValue();
  await slider.press("ArrowRight");
  await expect(slider).not.toHaveValue(before);
  await expect.poll(() => fillError(slider)).toBeLessThan(0.1);
});
