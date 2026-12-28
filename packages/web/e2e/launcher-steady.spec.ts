import { expect, test } from "@playwright/test";

// Start a new project at about 768 px wide, where it is centred and its first tile's text can wrap
// to one more line once the driver count arrives (#1847, #1848). Desktop only: phones fill the screen.

/** 1,950 made-up drivers, so the first tile says "1,900+". */
const index = {
  generated: "2026-01-01T00:00:00.000Z",
  brands: { "test-brand": { name: "Test Brand" } },
  drivers: Array.from({ length: 1950 }, (_, i) => ({ id: `test-brand/w-${i}`, brand: "Test Brand", model: `W ${i}`, type: "woofer", ohms: 8, size_in: 6.5, fs: 40, qts: 0.4, qes: 0.45, qms: 4, vas_l: 20, re: 6, sd_cm2: 130, xmax_mm: 5, pe_w: 60, le_mh: 0.5, status: "community", source: "datasheet" })),
  passiveRadiators: [],
};

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "phones fill the screen");
});

test("#1848: Start a new project doesn't move when the driver count arrives (768 px wide)", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 901 });
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/db/index.json*", async (r) => {
    await held;
    await r.fulfill({ contentType: "application/json", body: JSON.stringify(index) });
  });
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  const dialog = page.getByRole("dialog", { name: "Start a new project" });
  const first = dialog.locator(".ui-tile").first();
  await expect(first).toContainText("then search the drivers");
  const before = (await dialog.boundingBox())!;
  release();
  await expect(first).toContainText("then search 1,900+ drivers");
  const after = (await dialog.boundingBox())!;
  expect(after.y).toBe(before.y);
  expect(after.height).toBe(before.height);
});

test("#1847: Start a new project sits on whole pixels", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 901 });
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  const dialog = page.getByRole("dialog", { name: "Start a new project" });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => dialog.evaluate((d) => { const r = d.getBoundingClientRect(); return [r.left % 1, r.top % 1]; }))
    .toEqual([0, 0]);
  // Any height: a narrower window gives another centred top.
  await page.setViewportSize({ width: 900, height: 803 });
  await expect
    .poll(() => dialog.evaluate((d) => { const r = d.getBoundingClientRect(); return [r.left % 1, r.top % 1]; }))
    .toEqual([0, 0]);
});
