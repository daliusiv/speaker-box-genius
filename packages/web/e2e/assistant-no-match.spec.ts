import { expect, test } from "@playwright/test";

/** #1257 T-053: the assistant's no-match advice names the brand filter. */
test("Design assistant: no match with a brand filter suggests more brands", async ({ page }) => {
  const subs = [0, 1].map((i) => ({ id: `test-brand/sub-${i}`, brand: "Test Brand", model: `Sub 4-${i}`, size_in: 4, ts: { fs: 32, qts: 0.42, qes: 0.47, qms: 4.5, vas_l: 40, re: 3.4, sd_cm2: 50, xmax_mm: 4, pe_w: 60, le_mh: 0.5 } }));
  const other = { id: "other/x", brand: "Other", model: "X 12", size_in: 12, ts: { fs: 25, qts: 0.4, qes: 0.45, qms: 4, vas_l: 80, re: 3.4, sd_cm2: 500, xmax_mm: 12, pe_w: 500, le_mh: 1.5 } };
  const all = [...subs, other];
  const index = {
    generated: "2026-01-01T00:00:00.000Z",
    brands: { "test-brand": { name: "Test Brand" }, other: { name: "Other" } },
    drivers: all.map(({ id, brand, model, size_in, ts }) => ({ id, brand, model, type: "subwoofer", ohms: 4, size_in, ...ts, status: "community", source: "datasheet" })),
    passiveRadiators: [],
  };
  const shard = (b: string) => ({ drivers: Object.fromEntries(all.filter((d) => d.id.startsWith(b)).map(({ id, brand, model, ts }) => [id, { brand, model, nominal_ohms: 4, ts }])), passiveRadiators: {} });
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.route("**/db/test-brand.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard("test-brand")) }));
  await page.route("**/db/other.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard("other")) }));
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByText("Find the best driver for my box or space").click();
  const dialog = page.getByRole("dialog", { name: "Design assistant" });
  await dialog.locator(".ui-tile").first().click();
  await dialog.getByText("Advanced & brand filters").click();
  await dialog.getByRole("button", { name: "Test Brand" }).click();
  await dialog.getByRole("button", { name: "Show matching drivers" }).click();
  await expect(dialog.locator(".ui-notice", { hasText: "Nothing in the database fits" })).toContainText("another driver size, more brands or a lower minimum load");
});
