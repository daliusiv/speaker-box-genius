import { expect, test, type Page } from "@playwright/test";
import { pickView } from "./nav.ts";

/** A database index the size of the real one (~1,900 drivers), so the picker has as much to build. */
function bigIndex(n = 1900) {
  const drivers = Array.from({ length: n }, (_, i) => ({
    id: `test-brand/w${i}`,
    brand: "Test Brand",
    model: `W${i}`,
    type: "woofer",
    ohms: i % 2 ? 4 : 8,
    size_in: 6 + (i % 10),
    fs: 20 + (i % 60),
    qts: 0.3 + (i % 20) / 100,
    qes: 0.35 + (i % 20) / 100,
    vas_l: 20 + (i % 100),
    xmax_mm: 4 + (i % 12),
    pe_w: 100 + (i % 10) * 50,
    sd_cm2: 130 + (i % 400),
    status: "community",
    source: "datasheet",
  }));
  return { generated: "2026-01-01T00:00:00.000Z", brands: { "test-brand": { name: "Test Brand" } }, drivers, passiveRadiators: [] };
}

/** Open the app on the Driver tab with the big index, the start dialog closed, fonts loaded. */
async function open(page: Page) {
  const index = JSON.stringify(bigIndex());
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: index }));
  // The made-up drivers have no data file, so picking one ends in "Couldn't load that driver." Dismiss
  // it here: left to Playwright, an alert that lands as the test ends fails it ("session closed").
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("tab", { name: /Driver/ }).first().click();
  const button = page.locator("#panel-driver .ui-field-button").first();
  await expect(button).toBeEnabled();
  return { button, dialog: page.getByRole("dialog", { name: "Driver database" }) };
}

test("Driver picker: a second quick tap doesn't pick a row; a later tap does", async ({ page }) => {
  const { button, dialog } = await open(page);
  // Two quick taps on the same spot, as when the first seemed to do nothing.
  const at = (await button.boundingBox())!;
  await button.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(dialog.locator("tbody tr").first()).toBeVisible();
  await expect(dialog.locator(".lib-loading")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  // A real tap on a row still picks it (the dialog closes).
  await page.waitForTimeout(300);
  await dialog.locator("tbody tr").nth(2).click();
  await expect(dialog).toBeHidden();
});

test("Driver picker: the button says the picked driver is loading until its file is in", async ({ page }) => {
  const { button, dialog } = await open(page);
  // Hold the brand's file back, as on a slow connection.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/db/test-brand.json*", async (r) => {
    await held;
    await r.fulfill({ status: 404, body: "" });
  });
  await button.click();
  await expect(dialog.locator("tbody tr").first()).toBeVisible();
  await page.waitForTimeout(300);
  await dialog.locator("tbody tr").nth(2).click();
  await expect(dialog).toBeHidden();
  const loading = page.locator("#panel-driver .ui-field-button[aria-busy='true']");
  await expect(loading).toContainText(/Loading W\d+…/);
  release();
  await expect(loading).toHaveCount(0);
  await expect(button).toBeEnabled();
});

test("Driver picker: on a slow phone the dialog shows at once, with a progress bar until the rows are in", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  const { button, dialog } = await open(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  // The progress bar can come and go between two looks from here (the built app is quick), so the
  // page itself notes that it showed.
  await page.evaluate(() => {
    const w = window as unknown as { sawLoading?: boolean };
    new MutationObserver(() => {
      if (document.querySelector(".lib-loading")) w.sawLoading = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await button.click();
  await expect(dialog.getByRole("searchbox", { name: "Search" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sawLoading?: boolean }).sawLoading === true)).toBe(true);
  await expect(dialog.locator(".lib-loading")).toHaveCount(0, { timeout: 30_000 });
  // Only the first rows are built; the count still covers the whole list.
  await expect(dialog.locator("tbody tr")).toHaveCount(60);
  await expect(dialog.locator(".lib-status")).toContainText("1900 of 1900");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
});

test("Driver picker: more rows load as the list scrolls, and search reaches rows not drawn yet", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  const { button, dialog } = await open(page);
  await button.click();
  await expect(dialog.locator("tbody tr")).toHaveCount(60);
  const table = dialog.locator(".lib-table");
  for (let i = 0; i < 30 && (await dialog.locator("tbody tr").count()) < 1900; i++) {
    await table.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.waitForTimeout(50);
  }
  await expect(dialog.locator("tbody tr")).toHaveCount(1900);
  await expect(dialog.locator(".lib-more")).toHaveCount(0);
  // A new search starts again at the top, with the first rows only, and finds the last driver.
  await dialog.getByRole("searchbox", { name: "Search" }).fill("w1899");
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await expect(dialog.locator("tbody tr").first()).toContainText("W1899");
  await dialog.getByRole("searchbox", { name: "Search" }).fill("");
  await expect(dialog.locator("tbody tr")).toHaveCount(60);
});

test("Driver picker: arrowing down past the drawn rows draws more", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard: desktop");
  const { button, dialog } = await open(page);
  await button.click();
  await expect(dialog.locator("tbody tr")).toHaveCount(60);
  const search = dialog.getByRole("searchbox", { name: "Search" });
  for (let i = 0; i < 58; i++) await search.press("ArrowDown");
  await expect(dialog.locator("tbody tr")).toHaveCount(260);
  await expect(dialog.locator("tr.cursor-row")).toHaveCount(1);
  await expect(dialog.locator('tr[data-i="58"]')).toHaveClass(/cursor-row/);
});

test("Driver picker on a tweeter way opens on tweeters; a search counts the others; the chip shows all", async ({ page }, info) => {

  const { addWay, newWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const index = bigIndex(40);
  const extra = (id: string, model: string, type: string) => ({ ...index.drivers[0]!, id: `test-brand/${id}`, model, type, size_in: 1, fs: 900, sd_cm2: 7 });
  index.drivers.push(extra("t29", "T29 dome", "tweeter"), extra("t26", "T26 dome", "tweeter"), extra("fr29", "FR29 cone", "full-range"));
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  const two = addWay(DEFAULT_STATE, "tweeter", newWay({ driverName: "Test tweeter", ts: { ...DEFAULT_STATE.ts, fs: 700, qms: 2, qes: 0.6, vas_l: 0.05, re: 5.6, sd_cm2: 7 } }));
  if (typeof two === "string") throw new Error(two);
  await page.goto("/app/#" + encodeState(two.state));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, /Tweeter/);
  await page.getByRole("tab", { name: /^Driver/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Driver database" });
  await page.locator("#panel-driver .ui-field-button").first().click();
  await expect(dialog.locator("tbody tr")).toHaveCount(2);
  await expect(dialog.locator(".lib-status")).toContainText("2 of 43");
  if (process.env.SHOTS) await page.screenshot({ path: `/home/claude/tweeter-picker-${info.project.name}.png` });
  // The preset is the way's, not the person's own filtering: no Clear button.
  await expect(dialog.getByRole("button", { name: "Clear search and filters" })).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("29");
  // T29 here; W29 (a woofer) and FR29 (a full-range) are behind the preset.
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await dialog.getByRole("button", { name: "+2 in other types" }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(3);
  await expect(dialog.locator("tbody")).toContainText("FR29 cone");
  await dialog.getByRole("searchbox").fill("");
  await expect(dialog.locator(".lib-status")).toContainText("43 of 43");
  // Woofer way: every driver, no chip.
  await dialog.getByRole("button", { name: "Close" }).click();
  await pickView(page, /Woofer|Driver/);
  await page.getByRole("tab", { name: /^Driver/ }).first().click();
  await page.locator("#panel-driver .ui-field-button").first().click();
  await expect(dialog.locator(".lib-status")).toContainText("43 of 43");
  await expect(dialog.getByRole("button", { name: /types: show all/ })).toHaveCount(0);
});

test("Driver picker: Sort by and Brand are menu buttons named with their choice (#1468, from #1483 nit 2)", async ({ page }, info) => {
  const { button, dialog } = await open(page);
  await button.click();
  await expect(dialog).toBeVisible();
  const filters = dialog.getByRole("button", { name: /^Filters/ });
  if ((await filters.getAttribute("aria-expanded")) !== "true") await filters.click();
  // Sort by is a phone field; wider, the column heads sort.
  const sort = dialog.getByRole("button", { name: /^Sort by: \S/ });
  if (info.project.name === "phone") {
    await expect(sort).toBeVisible();
    await expect(sort).toHaveAttribute("aria-haspopup", /menu|dialog/);
  } else await expect(sort).toBeHidden();
  const brand = dialog.getByRole("button", { name: "Brand: All" });
  await expect(brand).toBeVisible();
  await expect(brand).toHaveAttribute("aria-haspopup", /menu|dialog/);
});

test("Find similar drivers: the box the F3 and Max SPL changes come from is a menu button named with its choice (#1468, from #1483 nit 2)", async ({ page }) => {
  const { dialog } = await open(page);
  await page.locator("#panel-driver").getByRole("button", { name: "More for Driver" }).click();
  await page.getByRole("menuitem", { name: "Find similar drivers" }).click();
  await expect(dialog).toBeVisible();
  // The "in" before it is aria-hidden: the field is named by itself, with the box it shows.
  const box = dialog.locator(".lib-similar-box").getByRole("button", { name: /^Box the F3 and Max SPL changes come from: \S/ });
  await expect(box).toBeVisible();
  await expect(box).toHaveAttribute("aria-haspopup", /menu|dialog/);
});
