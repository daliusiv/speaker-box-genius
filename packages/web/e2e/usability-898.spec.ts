import { expect, test } from "@playwright/test";
import { openBuild, openSystem, settled, start, pickView } from "./nav.ts";

// Regressions from the 1 Dec usability session (#898).

test("#904: the side panel starts at its top on a new view, not at the last one's scroll", async ({ page }, info) => {
  // Phones scroll the page, not the panel.
  test.skip(info.project.name === "phone");
  await start(page);
  await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  const panel = page.locator(".layout > .panel");
  await panel.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  expect(await panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
  await openSystem(page);
  await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(page.locator("#panel-system summary", { hasText: "High-pass" })).toBeInViewport();
  // And on to Build from a scrolled System.
  await panel.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await openBuild(page);
  await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBe(0);
  // Back to the way: its panel starts at the top too.
  await panel.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await pickView(page, 0);
  await settled(page);
  await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBe(0);
});

test("#908: the drive slider is announced as the drive, not its log value", async ({ page }, info) => {
  // Phones have a chip and a sheet in place of the slider.
  test.skip(info.project.name === "phone");
  await start(page);
  const slider = page.locator(".drive-bar input[type=range]");
  await expect(slider).toHaveAttribute("aria-valuetext", "1 W");
  await page.locator(".drive-bar button", { hasText: /^\s*Rated/ }).click();
  await expect(slider).toHaveAttribute("aria-valuetext", /^\d+ W$/);
  await expect(slider).not.toHaveAttribute("aria-valuetext", "1 W");
});
