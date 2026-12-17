import { expect, test, type Page } from "@playwright/test";
import { settled, systemChart, pickView } from "./nav.ts";

/** System's six chart slots (#1021): the schematic (#1273), then VituixCAD's order; title menus from 768 px, the tabs on phones (#1482). */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

async function systemCharts(page: Page) {
  await page.goto("/app/" + TWO_WAY);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, "System");
  await settled(page);
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ });
  if (await tab.isVisible()) await tab.click();
}

/** The charts in the six slots, in slot order (on a phone the ones under the tabs are hidden until picked, #1345 item 21; charts in no slot get order 6, #1497). */
const shown = (page: Page) =>
  page.locator(".system-charts .system-cell > [data-chart]").evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute("data-chart"), order: Number(getComputedStyle(e.parentElement!).order) })).filter((x) => x.order >= 0 && x.order < 6).sort((a, b) => a.order - b.order).map((x) => x.id),
  );

const SIX = ["system-schematic", "system-spl", "system-gd", "system-spin", "system-filter", "system-z"];

test("System shows the schematic and VituixCAD's charts in order; from 768 px a title menu swaps two charts and the pick is remembered", async ({ page }) => {
  await systemCharts(page);
  await expect.poll(() => shown(page)).toEqual(SIX);
  // Every title is a menu from 768 px; on phones the titles are plain text and the tabs pick the chart (#1482).
  const phone = page.viewportSize()!.width < 768;
  await expect(page.locator(".system-charts .system-cell:not([hidden]) .chart-pick")).toHaveCount(phone ? 0 : 6);
  if (phone) return;
  // Group delay's slot → Impedance: the two swap.
  await systemChart(page, "Group delay");
  await page.locator('figure[data-chart="system-gd"]').getByRole("button", { name: "Chart: Group delay" }).click();
  await page.getByRole("menuitemradio", { name: /Impedance/ }).or(page.getByRole("menuitem", { name: /Impedance/ })).first().click();
  const swapped = ["system-schematic", "system-spl", "system-z", "system-spin", "system-filter", "system-gd"];
  await expect.poll(() => shown(page)).toEqual(swapped);
  // Directivity vertical replaces a slot (not shown before).
  await systemChart(page, "Filter");
  await page.locator('figure[data-chart="system-filter"]').getByRole("button", { name: /Chart:/ }).click();
  await page.getByRole("menuitemradio", { name: /Directivity vertical/ }).or(page.getByRole("menuitem", { name: /Directivity vertical/ })).first().click();
  await expect.poll(() => shown(page)).toEqual(["system-schematic", "system-spl", "system-z", "system-spin", "system-dir-ver", "system-gd"]);
  await page.reload();
  await systemCharts(page);
  await expect.poll(() => shown(page)).toEqual(["system-schematic", "system-spl", "system-z", "system-spin", "system-dir-ver", "system-gd"]);
});

test("phones: System's charts and a way's charts both have plain titles; the tabs pick the chart (#1482)", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await systemCharts(page);
  await expect(page.locator(".system-charts [data-chart]").first()).toBeVisible();
  await expect(page.locator(".system-charts .chart-pick").filter({ visible: true })).toHaveCount(0);
  await pickView(page, /Woofer/);
  await settled(page);
  await expect(page.locator("#panel-charts .chart-pick, .chart-grid .chart-pick").filter({ visible: true })).toHaveCount(0);
});
