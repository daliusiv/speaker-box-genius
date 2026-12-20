import { expect, test, type Page } from "@playwright/test";
import { openBuild, openSystem, settled, start, pickView } from "./nav.ts";

// #913: the box in the speaker is picked for every way that has boxes to pick from, a mid's chamber included.

/** The demo woofer plus a midrange built as a chamber in its box, with two sealed boxes (6 L in the speaker, 12 L to compare). */
async function twoWayWithMidBoxes(page: Page, phone: boolean) {
  // A way with a chamber simulates both boxes: over 30 s on a busy runner (#926's ui-visual, 1 Dec).
  test.slow();
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const { setChamber } = await import("../src/cabinet.ts");
  const r = addWay(DEFAULT_STATE, "mid", newWay({ designs: [{ ...newDesign("sealed", []), id: "m1", name: "Sealed", vb_l: 6 }, { ...newDesign("sealed", []), id: "m2", name: "Sealed 2", vb_l: 12 }] }));
  if (typeof r === "string") throw new Error(r);
  const c = setChamber(r.state, 1, 0);
  if (typeof c === "string") throw new Error(c);
  await start(page, "/app/#" + encodeState(c));
  await pickView(page, "Mid");
  await settled(page);
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  else await page.getByRole("tab", { name: /^\s*Boxes/ }).locator("visible=true").first().click();
  await expect(page.locator("#panel-boxes .bx-card")).toHaveCount(2);
}

test("a mid's chamber: its box is picked on its Boxes tab and on System's way card; Build shows it and links back (#913)", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await twoWayWithMidBoxes(page, phone);

  // The way's Boxes tab: the box in the speaker says so; the other one has the button that puts it there.
  const cards = page.locator("#panel-boxes .bx-card");
  await expect(cards.nth(0).getByText("In the speaker", { exact: true })).toBeVisible();
  await expect(cards.nth(1).getByRole("button", { name: "Use this box in the speaker" })).toBeVisible();

  await openSystem(page);
  const mid = page.locator("section.xo-way").last();
  const box = mid.getByRole("button", { name: /^Box:/ });
  await expect(box).toContainText("Sealed");
  await box.click();
  // On a phone the boxes open in the dropdown window; every row carries its volume.
  if (phone) await expect(page.locator('dialog[aria-label="Box"]')).toBeVisible();
  for (const t of await page.getByRole("menuitemradio").locator(".ui-menu-item-detail").allTextContents()) expect(t).toMatch(/\d+(\.\d)? L/);
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-6-${info.project.name}.png` });
  await page.getByRole("menuitemradio", { name: /Sealed 2/ }).click();
  await expect(box).toContainText("Sealed 2");

  // Build: text, not a menu; the link opens the mid's Boxes tab.
  await openBuild(page);
  const wayRow = (name: string) => page.locator("#panel-build details.ui-section").filter({ has: page.locator("summary", { hasText: name }) });
  const woofer = wayRow("Woofer");
  const midRow = wayRow("Mid");
  await woofer.locator("summary").click();
  await expect(woofer.getByRole("button", { name: /^Open the woofer's box/ })).toBeVisible();
  await midRow.locator("summary").click();
  const midBox = midRow.getByRole("button", { name: /^Open the mid's box/ });
  await expect(midBox).toHaveAccessibleName(/Sealed 12/);
  // No sideways scroll with the extra row.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/shots/913-build-${info.project.name}.png` });
  await midBox.click();
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1).getByText("In the speaker", { exact: true })).toBeVisible();

  // Picked on a box card: one undo step back.
  await cards.nth(0).getByRole("button", { name: "Use this box in the speaker" }).click();
  await expect(cards.nth(0).getByText("In the speaker", { exact: true })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cards.nth(1).getByText("In the speaker", { exact: true })).toBeVisible();
});

test("the way's Driver tab picks no box: Used as is in the Driver card, no In the speaker card", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the Driver tab's cards, desktop");
  await twoWayWithMidBoxes(page, false);
  await page.getByRole("tab", { name: /^\s*Driver/ }).locator("visible=true").first().click();
  const panel = page.locator(".layout > .panel");
  await expect(panel.getByRole("button", { name: /^Box in the speaker/ })).toHaveCount(0);
  await expect(panel.locator(".ui-card-title", { hasText: /^In the speaker$/ })).toHaveCount(0);
  await expect(panel.locator(".dv-card").getByRole("button", { name: /^Used as/ })).toContainText("Mid");
});

test("2.5-way: the first woofer's box row sits under a divider", async ({ page }, info) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "woofer", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await openSystem(page);
  const second = page.locator("section.xo-way").nth(1);
  await second.getByRole("button", { name: /^Box:/ }).click();
  const list = info.project.name === "phone" ? page.locator('dialog[aria-label="Box"]') : page.getByRole("menu", { name: "Box" });
  await expect(list.locator("hr.ui-menu-sep")).toHaveCount(1);
  await expect(list.locator("hr.ui-menu-sep + [role=menuitemradio]")).toContainText(/'s box$/);
});
