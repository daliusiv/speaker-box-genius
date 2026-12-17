import { expect, test, type Page } from "@playwright/test";
import { openSystem, start } from "./nav.ts";

/** #1133 lines 2–4 on System: Match levels says what it did (with Undo); a shallow null's Show. */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

test.skip(({ isMobile }) => isMobile, "desktop layout: the side panel and the charts side by side");

async function twoWay(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}
const level = (page: Page, way: number) => page.locator("#panel-system .xo-way").nth(way).getByLabel("Level");

test("Match levels names each way's change in a toast, and its Undo takes the levels back", async ({ page }) => {
  await twoWay(page);
  const before = [await level(page, 0).inputValue(), await level(page, 1).inputValue()];
  await page.locator("#panel-system").getByRole("button", { name: "Match levels" }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText(/^Levels (matched: .+ dB\.|already matched\.)/);
  const text = (await toast.textContent()) ?? "";
  if (text.includes("Levels matched")) {
    await expect.poll(async () => [await level(page, 0).inputValue(), await level(page, 1).inputValue()]).not.toEqual(before);
    await toast.getByRole("button", { name: "Undo" }).click({ delay: 450 });
    await expect.poll(async () => [await level(page, 0).inputValue(), await level(page, 1).inputValue()]).toEqual(before);
  }
});

test("a shallow reverse null's Show goes to the upper way's Acoustic offset", async ({ page }) => {
  await twoWay(page);
  // An offset far off makes the null shallow.
  const way = page.locator("#panel-system .xo-way").nth(1);
  const alignment = way.locator("summary", { hasText: "Alignment" });
  const offset = way.getByLabel(/Acoustic offset/);
  // The offset sits in the way's Alignment fold (#1345 item 7).
  await alignment.click();
  await offset.fill("150");
  await offset.press("Enter");
  await offset.blur();
  const fig = page.locator('figure[data-chart="system-spl"]');
  await fig.locator(".ui-segmented button").filter({ hasText: "Reverse nulls" }).click();
  await expect(fig.getByText("Shallow: check the offset or polarity")).toBeVisible();
  // Folded again: Show opens the fold at the offset.
  await alignment.click();
  await expect(offset).toBeHidden();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await fig.locator(".xo-nulls").getByRole("button", { name: "Show" }).click();
  await expect(offset).toBeFocused();
});
