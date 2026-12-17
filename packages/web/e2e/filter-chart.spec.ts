import { expect, test, type Page } from "@playwright/test";
import { settled, start, openSystem, systemChart, pickView } from "./nav.ts";

/** System's Filter chart (#1012): each way's electrical transfer, under Speaker response. */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

async function charts(page: Page) {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await tab.isVisible()) await tab.click();
}

async function twoWay(page: Page) {
  await page.goto("/app/" + TWO_WAY);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, "System");
  await settled(page);
  // A textbook network on each way, so the curves differ.
  const ways = page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ });
  if (await ways.isVisible()) await ways.click();
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  await settled(page);
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}

const filter = (page: Page) => page.locator('figure[data-chart="system-filter"]');
const solid = (page: Page) => filter(page).locator("svg path[fill=none]:not([stroke-dasharray]):not(.over-glow)");
const dashed = (page: Page) => filter(page).locator("svg path[stroke-dasharray]");

test("one way: no Filter chart", async ({ page }) => {
  await start(page);
  await openSystem(page);
  await charts(page);
  await expect(page.locator('figure[data-chart="system-spl"]')).toBeVisible();
  await expect(filter(page)).toHaveCount(0);
});

test("two ways: Filter sits under Speaker response, one curve per way; Phase and Targets add dashed curves; a muted way goes dashed", async ({ page }) => {
  await twoWay(page);
  // Mute the tweeter on its way card, then look at the charts.
  await page.locator(".xo-way").nth(1).getByRole("button", { name: /^Mute the / }).click();
  await charts(page);
  await systemChart(page, "Filter");
  // The schematic then VituixCAD's charts (#1021, #1273): Filter is the fifth slot.
  await expect(page.locator('.system-cell:not([hidden]) figure[data-chart="system-filter"]')).toHaveCount(1);
  expect(await page.locator('figure[data-chart="system-filter"]').evaluate((e) => getComputedStyle(e.parentElement!).order)).toBe("4");
  // Desktop: the title is a chart menu; phones pick the chart with the tabs, so the title is plain text (#1482).
  const pick = filter(page).getByRole("button", { name: "Chart: Filter" });
  if (page.viewportSize()!.width < 768) await expect(pick).toHaveCount(0);
  else await expect(pick).toBeVisible();
  await expect(solid(page)).toHaveCount(1);
  await expect(dashed(page)).toHaveCount(1);
  // Unmuted: two solid curves.
  const ways = page.locator(".phone-tabs").getByRole("tab", { name: /Ways/ });
  if (await ways.isVisible()) await ways.click();
  await page.locator(".xo-way").nth(1).getByRole("button", { name: /^Mute the / }).click();
  await charts(page);
  await expect(solid(page)).toHaveCount(2);
  await expect(dashed(page)).toHaveCount(0);
  await systemChart(page, "Filter");
  await filter(page).locator(".xo-chart-chips .ui-chip").filter({ hasText: "Phase" }).click();
  await expect(dashed(page)).toHaveCount(2);
  await expect(filter(page).getByText("180", { exact: true })).toBeVisible();
  await systemChart(page, "Response");
  await page.locator('figure[data-chart="system-spl"] .ui-segmented button').filter({ hasText: "Targets" }).click();
  await expect(dashed(page)).toHaveCount(4);
});

test("System at 1920: Charts per row as on a way's charts, one choice for both", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await twoWay(page);
  const at = (id: string) => page.locator(`[data-chart="${id}"]`).boundingBox();
  // The schematic and Response share the first row (#1273, then VituixCAD's order, #1021).
  let [spl, flt] = await Promise.all([at("system-schematic"), at("system-spl")]);
  expect(Math.round(spl!.y)).toBe(Math.round(flt!.y));
  expect(spl!.x).toBeLessThan(flt!.x);
  await page.getByRole("radio", { name: "One chart per row" }).click();
  [spl, flt] = await Promise.all([at("system-schematic"), at("system-spl")]);
  expect(flt!.y).toBeGreaterThan(spl!.y + spl!.height - 1);
  // The way's charts follow the same choice.
  await pickView(page, /Woofer/);
  await settled(page);
  await expect(page.getByRole("radio", { name: "One chart per row" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
