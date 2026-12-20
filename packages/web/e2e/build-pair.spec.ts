import { expect, test } from "@playwright/test";
import { openBuild, openSystem, settled, start } from "./nav.ts";

/** The demo's two-way speaker (from e2e/ui-cleanup.spec.ts): a cabinet to cut and parts to buy. */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

test("Build a pair (#1127): Speakers 2 doubles the cut list's Qty and the parts list's values", async ({ page }) => {
  // The tweeter gets a 17.4 µF capacitor in line: a part to buy.
  const { decodeStateAny, encodeState } = await import("../src/state.ts");
  const st = (await decodeStateAny(TWO_WAY))!;
  const ways = st.speaker.ways.map((w, i) => (i === 1 ? { ...w, network: [{ pos: "series" as const, kind: "C" as const, C: 17.4 }] } : w));
  await start(page, "/app/#" + encodeState({ ...st, speaker: { ...st.speaker, ways } }));
  await openBuild(page);
  const box = page.locator("#panel-build .ui-card").filter({ has: page.locator(".ui-card-title", { hasText: /^Box$/ }) }).first();
  const speakers = box.getByRole("radiogroup", { name: "Speakers" });
  await expect(speakers.getByRole("radio", { name: "1", exact: true })).toBeChecked();
  // The cut list: on a phone its own screen (bottom bar → Cut list).
  const cutTab = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  const showCut = async () => {
    if (await cutTab.isVisible()) await cutTab.click();
  };
  await showCut();
  const qty = page.locator(".cut-table:not(.views-table) tbody tr").first().locator("td.num").first();
  const one = Number(await qty.textContent());
  await expect(page.locator(".build-spec")).not.toContainText("speakers");

  await openBuild(page);
  await speakers.getByRole("radio", { name: "2", exact: true }).click();
  await expect(speakers.getByRole("radio", { name: "2", exact: true })).toBeChecked();
  await showCut();
  await expect(qty).toHaveText(String(one * 2));
  await expect(page.locator(".build-spec")).toHaveText(/ · 2 speakers$/);

  await openSystem(page, "Parts");
  await settled(page);
  await expect(page.locator(".parts-list .parts-value").first()).toHaveText(/^2 × 17\.4\sµF/);
});
