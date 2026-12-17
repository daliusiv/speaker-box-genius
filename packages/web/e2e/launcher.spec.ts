import { expect, test } from "@playwright/test";
import { choose } from "./nav.ts";

/** A first visit: the Start a new project launcher opens by itself. */
async function firstVisit(page: import("@playwright/test").Page) {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/");
  const dialog = page.getByRole("dialog", { name: "Start a new project" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("Launcher: a tap on its empty space closes it like the backdrop, keeping the demo", async ({ page }) => {
  const dialog = await firstVisit(page);
  const tiles = dialog.locator(".assist-launch");
  const t = (await tiles.boundingBox())!;
  const d = (await dialog.boundingBox())!;
  // Below the tiles, inside the launcher (on a phone the launcher fills the screen).
  const y = Math.min(t.y + t.height + 40, d.y + d.height - 10);
  await page.mouse.click(t.x + t.width / 2, y);
  await expect(dialog).toBeHidden();
  await expect(page.locator('figure[data-chart="response"] svg[role=img]')).toBeVisible();
});

test("Launcher: a tap on a tile's text picks the tile, not the empty space", async ({ page }) => {
  const dialog = await firstVisit(page);
  await dialog.getByText("Find the best driver for my box or space").click();
  await expect(page.getByRole("dialog", { name: "Design assistant" })).toBeVisible();
});

test("A goal link from the landing page (#assistant:home) opens the assistant on Limits for that goal, without the launcher", async ({ page }) => {
  await page.goto("/app/#assistant:home");
  const dialog = page.getByRole("dialog", { name: "Design assistant" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('ol.assist-steps [aria-current="step"]')).toHaveText(/Limits/);
  // Back on Goal, Home is the one chosen (Car is the usual first goal).
  await dialog.locator("ol.assist-steps").getByRole("button", { name: /Goal/ }).click();
  await expect(dialog.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(dialog.locator('[aria-pressed="true"]')).toContainText(/Home/);
});

test("An unknown goal (#assistant:xyz) is not a goal link: the app opens as for a plain address", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => localStorage.setItem("sbg.visited", "1"));
  await page.goto("/app/#assistant:xyz");
  await expect(page.getByRole("dialog", { name: "Design assistant" })).toBeHidden();
});

test("#1115: the results say where \"within its limits\" ends, and opening a box over a limit says so with Show", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "one viewport is enough");
  test.slow();
  // Made-up 12–15" subwoofers (the e2e server has no database): two built for 800 W, two that aren't.
  const subs = [
    { size_in: 15, fs: 28, qts: 0.38, qes: 0.41, qms: 6, vas_l: 120, re: 3.2, sd_cm2: 855, xmax_mm: 22, pe_w: 2000, le_mh: 1.5 },
    { size_in: 12, fs: 30, qts: 0.4, qes: 0.43, qms: 6, vas_l: 50, re: 3.2, sd_cm2: 522, xmax_mm: 20, pe_w: 1600, le_mh: 1.5 },
    { size_in: 15, fs: 32, qts: 0.42, qes: 0.47, qms: 4.5, vas_l: 110, re: 3.4, sd_cm2: 855, xmax_mm: 6, pe_w: 300, le_mh: 1.5 },
    { size_in: 12, fs: 34, qts: 0.42, qes: 0.47, qms: 4.5, vas_l: 45, re: 3.4, sd_cm2: 522, xmax_mm: 5, pe_w: 250, le_mh: 1.5 },
  ].map(({ size_in, ...ts }, i) => ({ id: `test-brand/sub-${i + 1}`, brand: "Test Brand", model: `Sub ${i + 1}`, size_in, ts }));
  const index = {
    generated: "2026-01-01T00:00:00.000Z",
    brands: { "test-brand": { name: "Test Brand" } },
    drivers: subs.map(({ id, brand, model, size_in, ts }) => ({ id, brand, model, type: "subwoofer", ohms: 4, size_in, ...ts, status: "community", source: "datasheet" })),
    passiveRadiators: [],
  };
  const shard = { drivers: Object.fromEntries(subs.map(({ id, brand, model, ts }) => [id, { brand, model, nominal_ohms: 4, ts }])), passiveRadiators: {} };
  await page.route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.route("**/db/test-brand.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard) }));
  await page.goto("/app/#assistant:home");
  const dialog = page.getByRole("dialog", { name: "Design assistant" });
  // The 5 Dec session's limits: at 800 W few designs are within their limits.
  await dialog.getByLabel("Max box", { exact: true }).fill("150");
  await dialog.getByLabel("Amp power", { exact: true }).fill("800");
  await choose(dialog, "Size from", "12″");
  await choose(dialog, "Size to", "15″");
  await dialog.getByRole("button", { name: "Show matching drivers" }).click();
  const heading = dialog.locator(".assist-results > .ui-subheading");
  await expect(heading).toHaveText("Over a limit at 800 W", { timeout: 90_000 });
  await expect(heading).toHaveCount(1);
  // Every card before it is within its limits; the one after it is not.
  const next = heading.locator("xpath=following-sibling::div[contains(@class,'assist-card')][1]");
  await expect(next).toContainText(/At 800 W it goes past/);
  for (const card of await heading.locator("xpath=preceding-sibling::div[contains(@class,'assist-card')]").all()) await expect(card).toContainText(/Within its limits at 800 W/);
  await next.getByRole("button", { name: "Open", exact: true }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText(/box is over a limit at 800 W\./);
  // Show works once the toast's guard against a double click (400 ms) has passed.
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page.locator("aside.ck-panel, dialog.ck-sheet").locator("visible=true").first()).toBeVisible();
});
