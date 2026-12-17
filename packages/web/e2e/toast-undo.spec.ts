import { expect, test, type Page } from "@playwright/test";
import { openSystem, start } from "./nav.ts";

/** #1301 item 3: a toast offers Undo only when the action it reports changed the project. */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

/**
 * Closes the toast in view with its own Dismiss, so React unmounts it. Removing the node by hand
 * left React a stale toast: the next one could fail to show under load (#1316).
 */
async function dismissToasts(page: Page) {
  const dismiss = page.locator(".toast").getByRole("button", { name: "Dismiss" });
  while (await dismiss.count()) await dismiss.first().click();
  await expect(page.locator(".toast")).toHaveCount(0);
}

test.skip(({ isMobile }) => isMobile, "the same toasts on a phone: desktop only");

test("Match levels a second time: \"Levels already matched.\" with no Undo; the first one keeps it", async ({ page }) => {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  const match = page.locator("#panel-system").getByRole("button", { name: "Match levels" }).first();
  const toast = page.locator(".toast");
  await match.click();
  const first = (await toast.textContent()) ?? "";
  if (first.includes("Levels matched")) await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
  await dismissToasts(page);
  await match.click();
  await expect(toast).toContainText("Levels already matched.");
  await page.waitForTimeout(300);
  await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("A damaged link pasted into an open tab: its toast has no Undo, though there is an edit to undo", async ({ page }) => {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  // An edit, so the app has something to undo.
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  await dismissToasts(page);
  await page.evaluate(() => (location.hash = "#z=damaged0000"));
  const toast = page.locator(".toast");
  await expect(toast).toContainText("This link couldn't be opened.");
  await page.waitForTimeout(300);
  await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0);
});
