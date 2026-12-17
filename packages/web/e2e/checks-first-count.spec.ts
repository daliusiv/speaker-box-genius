import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

/** A 2-way with System findings (the link from usability-1133.spec.ts). */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

/**
 * #1301 item 5: opening a multi-way project, the Checks badge showed 1 for about 5 s, then 3 (System's
 * findings came from a worker). Every count the badge shows is the settled one.
 */
test("Checks: a multi-way project opened shows its full count from the first frame", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the badge is in the speaker bar on desktop");
    // Every count the badge shows, from the first render on.
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { seenCounts: string[] }).seenCounts = seen;
    new MutationObserver(() => {
      const n = document.querySelector(".speaker-bar .ck-badge .n")?.textContent ?? "";
      if (n && seen[seen.length - 1] !== n) seen.push(n);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await start(page, "/app/" + TWO_WAY);
  const badge = page.locator(".speaker-bar .ck-badge .n");
  await expect(badge).toBeVisible();
  // The worker's result would have landed by now (it came about 1.5 s after the first count here).
  await page.waitForTimeout(5000);
  const settled = await badge.textContent();
  expect(await page.evaluate(() => (window as unknown as { seenCounts: string[] }).seenCounts)).toEqual([settled]);
});
