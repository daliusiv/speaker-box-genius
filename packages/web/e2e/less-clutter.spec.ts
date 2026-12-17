import { expect, test, type Page } from "@playwright/test";
import { settled, start, pickView } from "./nav.ts";

/** Less clutter (#1345): the fields that took over buttons still do what the buttons did. */
const TWO_WAY =
  "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

async function tweeterDriver(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await pickView(page, "Tweeter");
  await settled(page);
  const tabs = page.locator(".phone-tabs");
  if (await tabs.isVisible()) await tabs.getByRole("tab", { name: /Driver/ }).click();
  const card = page.locator("section.dv-card:visible").first();
  await card.waitFor();
  return card;
}

test("item 26: a way with no box has a Box field; Add a box… adds a sealed box and opens Boxes", async ({ page }, info) => {
  const card = await tweeterDriver(page);
  const box = card.getByRole("button", { name: "Box: None" });
  await expect(box).toBeVisible();
  await box.click();
  if (info.project.name === "phone") await expect(page.locator('dialog[aria-label="Box"]')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-8-${info.project.name}.png` });
  await expect(page.getByRole("menuitemradio", { name: "None" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitem", { name: "Add a box…" }).click();
  await expect(page.locator('.bx-card[data-kind="sealed"]').locator("visible=true")).toHaveCount(1);
  await expect(page.locator("section.dv-card:visible").getByRole("button", { name: "Box: None" })).toHaveCount(0);
});

test("item 17: the phone T/S sheet still opens from Edit T/S, as before", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await start(page);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  // A typed-in driver with nothing missing: the sheet stays closed until asked for.
  await expect(page.locator("dialog.dv-ts-sheet[open]")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit T/S", exact: true }).first().click();
  const sheet = page.locator("dialog.dv-ts-sheet[open]");
  await expect(sheet.locator(".ts-editor")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "About T/S parameters" })).toBeVisible();
});

test("item 17: on wide screens a typed-in driver's T/S editor stays closed until Edit T/S", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "wide screens");
  await start(page);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  await expect(page.locator(".dv-ts")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit T/S", exact: true }).first().click();
  await expect(page.locator(".dv-ts .ts-editor")).toBeVisible();
});
