import { expect, test, type Page } from "@playwright/test";
import { openSystem, settled, start, pickView } from "./nav.ts";

/**
 * The way's Driver card has System's "Response" row (#1126): the same chip and the same sheet, so a
 * user looking for FRD / ZMA where the driver is finds them. One-way projects have no row.
 */
const TWO_WAY =
  "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

/** A way's tab on the Speaker bar, its Driver card showing (on a phone, the bottom bar's Driver). */
async function driverCard(page: Page, way: RegExp) {
  await pickView(page, way);
  await settled(page);
  return showDriver(page);
}

/** The Driver card of the way showing: its tab under Controls (on a phone, the bottom bar's), when it has one. */
async function showDriver(page: Page) {
  // A way with no box has only the Driver panel: no tabs to pick from.
  const tab = page.locator(".phone-tabs").or(page.getByRole("tablist", { name: "Controls" })).getByRole("tab", { name: /^\s*Driver/ }).locator("visible=true");
  if (await tab.count()) await tab.first().click();
  const card = page.locator("section.dv-card:visible").first();
  await card.waitFor();
  return card;
}

// The Response field (#1345 items 5, 25): its value is the source; a click opens the response data window.
const responseRow = (scope: ReturnType<Page["locator"]>) => scope.locator(".ui-field").filter({ has: scope.page().locator(".ui-field-label", { hasText: /^Response$/ }) });
const responseValue = (row: ReturnType<Page["locator"]>) => row.locator(".ui-field-button-value");

async function systemChips(page: Page) {
  await openSystem(page, "Ways");
  await settled(page);
  const ways = page.locator("#panel-system .xo-way");
  await ways.first().waitFor();
  return ways.evaluateAll((els) =>
    els.map((el) => {
      const row = [...el.querySelectorAll(".ui-field")].find((r) => r.querySelector(".ui-field-label")?.textContent?.trim() === "Response");
      return row?.querySelector(".ui-field-button-value")?.textContent?.trim() ?? "";
    }),
  );
}

/** A small FRD: flat 85 dB, zero phase, 20 Hz to 20 kHz. */
const FRD = Array.from({ length: 61 }, (_, i) => `${(20 * 1000 ** (i / 60)).toFixed(2)} 85 0`).join("\n");

test("a 2-way: each way's Driver card has System's Response row, and its sheet is System's", async ({ page }) => {
  await start(page, `/app/${TWO_WAY}`);
  const before = await systemChips(page);
  expect(before).toHaveLength(2);
  expect(before.every((c) => c.length > 0)).toBe(true);

  for (const [i, way] of [/Woofer/, /Tweeter/].entries()) {
    const row = responseRow(await driverCard(page, way));
    await expect(row).toHaveCount(1);
    await expect(responseValue(row)).toHaveText(before[i]!);
    await expect(row.getByRole("button", { name: /^Response:/ })).toBeVisible();
  }

  // Under Used as (and Box, on a way with no box).
  const card = await driverCard(page, /Tweeter/);
  const labels = (await card.locator(".ui-field-label").allTextContents()).map((l) => l.trim()).filter((l) => l !== "Box");
  expect(labels[labels.indexOf("Used as") + 1]).toBe("Response");

  // The same sheet as System's Response field: load an FRD there and System's field follows.
  await responseRow(card).getByRole("button", { name: /^Response:/ }).click();
  const sheet = page.getByRole("dialog", { name: "Tweeter · response data" });
  await sheet.waitFor();
  // Simulated, joined to the loaded FRD above the splice. Picked here, since a tweeter with traced
  // datasheet curves in the database starts as Datasheet (#1374).
  await sheet.getByRole("radio", { name: /^Simulated From this way.s box/ }).click();
  await sheet.locator(".way-source-file").first().locator("input[type=file]").setInputFiles({ name: "tweeter.frd", mimeType: "text/plain", buffer: Buffer.from(FRD) });
  await expect(sheet.locator(".way-source-file").first()).toContainText("tweeter.frd");
  await sheet.getByRole("button", { name: "Use this" }).click();
  await expect(sheet).toBeHidden();
  // The closed field shows the short name; its tooltip and the window have the full one (#1725 item 27).
  await expect(responseValue(responseRow(card))).toHaveText("Sim + data");
  await expect(responseRow(card).getByRole("button", { name: /^Response:/ })).toHaveAttribute("title", "Simulated + datasheet");

  const after = await systemChips(page);
  expect(after).toEqual([before[0], "Sim + data"]);
});

test("a one-way project: no Response row in the Driver card", async ({ page }) => {
  await start(page);
  const card = await showDriver(page);
  await expect(card.locator(".ui-field-label", { hasText: /^Used as$/ })).toHaveCount(1);
  await expect(responseRow(card)).toHaveCount(0);
});
