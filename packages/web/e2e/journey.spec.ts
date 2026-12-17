import { expect, test } from "@playwright/test";
import { start, pickView } from "./nav.ts";

// #915: the next-step line. The suite hides it (playwright.config.ts); here the browser is fresh.
test.use({ storageState: { cookies: [], origins: [] } });

test("the next-step line starts at your power, then sends an over-limit design to Checks", async ({ page }, info) => {
  await start(page);
  const line = page.locator(".journey-line");
  const go = line.locator(".journey-go");

  // Step 2: the demo is at 1 W; the button sets the rated power.
  await expect(go).toHaveText(/Step 2 of 6\s*See it at your power: set the drive to the rated 250 W/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/shots/915-built-step2-${info.project.name}.png` });
  await go.click();

  // Step 3: something is over its limit at 250 W; the button opens Checks.
  await expect(go).toHaveText(/Step 3 of 6\s*Protect the driver: open the fix in Checks/);
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/shots/915-built-step3-${info.project.name}.png` });
  await go.click();
  const checks = page.locator(".ck-panel").or(page.getByRole("dialog", { name: /Checks/ })).first();
  await expect(checks).toBeVisible();
});

test("a browser that hid the steps, or shared once, has no line", async ({ page }) => {
  await start(page);
  const line = page.locator(".journey-line");
  await expect(line).toBeVisible();
  await line.getByRole("button", { name: "Steps" }).click();
  await page.getByRole("menuitem", { name: "Hide the steps" }).click();
  await expect(line).toHaveCount(0);
  await page.reload();
  await page.keyboard.press("Escape");
  await expect(page.locator(".layout")).toBeVisible();
  await expect(line).toHaveCount(0);
});

test("the line is on the lowest way's view only, not on System or Build", async ({ page }) => {
  await start(page);
  await expect(page.locator(".journey-line")).toBeVisible();
  await pickView(page, "System");
  await expect(page.locator(".journey-line")).toHaveCount(0);
  await pickView(page, "Build");
  await expect(page.locator(".journey-line")).toHaveCount(0);
});

test("with a box safe at the drive: choose the box (Boxes), build, then share", async ({ page }, info) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, power: 10 }));
  const go = page.locator(".journey-go");
  await expect(go).toHaveText(/Step 4 of 6\s*Choose the box to build/);
  await go.click();
  // Picked on a box card ("Use this box in the speaker"), on the woofer's Boxes tab.
  await expect(page.locator("#panel-boxes")).toBeVisible();
  await page.locator("#panel-boxes").getByRole("button", { name: "Use this box in the speaker" }).first().click();
  if (info.project.name === "phone") await page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ }).click();
  await expect(go).toHaveText(/Step 5 of 6\s*Build the cabinet/);
  await go.click();
  if (info.project.name !== "phone") await expect(page.locator("#panel-build")).toBeVisible();
  // Back on the way: built and chosen, so sharing is next.
  await pickView(page, 0);
  if (info.project.name === "phone") await page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ }).click();
  await expect(go).toHaveText(/Step 6 of 6\s*Share or export/);
  await go.click();
  await expect(page.getByRole("dialog", { name: /Share/ })).toBeVisible();
});
