import { expect, test, type Page } from "@playwright/test";
import { openBuild, openSystem } from "./nav.ts";

/**
 * Compact density (#1417): the sizes the tokens and kit give, on the demo project. Mouse numbers on
 * `desktop` (1280 × 900), touch numbers on `phone` (390 × 844, pointer: coarse).
 */

async function demo(page: Page) {
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').first().waitFor();
}

/** A phone shows one of Charts / Driver / Boxes at a time; wide screens show the panel beside the charts. */
async function panel(page: Page, tab: "Boxes" | "Driver" | "Charts") {
  const phoneTab = page.locator(".phone-tabs").getByRole("tab", { name: new RegExp(tab) });
  if (await phoneTab.isVisible()) return phoneTab.click();
  if (tab !== "Charts") await page.locator(".layout > .panel").getByRole("tab", { name: new RegExp(`^\\s*${tab}`) }).click();
}

const height = async (page: Page, selector: string) => (await page.locator(selector).locator("visible=true").first().boundingBox())!.height;
const px = (page: Page, selector: string, prop: string) => page.locator(selector).locator("visible=true").first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

const touch = (name: string) => name === "phone";

test("density: fields, rows, readouts, folds, card heads, labels and the input column", async ({ page }, info) => {
  const t = touch(info.project.name);
  await demo(page);
  await panel(page, "Boxes");
  const sealed = '#panel-boxes .bx-card[data-kind="sealed"]';
  await page.locator(sealed).waitFor();
  expect(Math.round(await height(page, `${sealed} .ui-number`))).toBe(t ? 34 : 29);
  expect(Math.round(await height(page, `${sealed} .ui-field:has(.ui-number)`))).toBe(t ? 44 : 35);
  expect(Math.round(await height(page, `${sealed} .ui-readout`))).toBe(t ? 44 : 35);
  expect(Math.round(await height(page, `${sealed} .ui-section > summary`))).toBe(t ? 44 : 35);
  expect(Math.round(await height(page, `${sealed} .ui-card-head`))).toBe(t ? 44 : 35);
  expect(await px(page, `${sealed} .ui-field-label`, "font-size")).toBe(t ? "14px" : "13px");
  expect(await px(page, `${sealed} .ui-section-title`, "font-size")).toBe("14px");
  const column = await page.locator(`${sealed} .ui-field:has(.ui-number) .ui-number`).first().boundingBox();
  expect(Math.round(column!.width)).toBe(t ? 136 : 120);
  // The side panel's column (its scroll box reaches 4 px past it on each side for focus rings).
  const [col, inner] = await page.locator(".layout").evaluate((l) => {
    const cs = getComputedStyle(l);
    return [cs.gridTemplateColumns.split(" ")[0], l.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)];
  });
  if (t) expect(Math.round((await page.locator(".layout > .panel").boundingBox())!.width)).toBe(Math.round(inner));
  else expect(col).toBe("336px");
});

test("density: the stepper looks 29 / 34 px; its − and + still take taps 21 px above and below the middle", async ({ page }, info) => {
  const t = touch(info.project.name);
  await demo(page);
  await panel(page, "Boxes");
  const ported = page.locator('#panel-boxes .bx-card[data-kind="vented"]');
  await ported.getByText("Port", { exact: true }).click();
  const stepper = ported.locator(".ui-stepper").first();
  await stepper.scrollIntoViewIfNeeded();
  expect(Math.round((await stepper.boundingBox())!.height)).toBe(t ? 34 : 29);
  if (!t) return;
  const misses = await stepper.evaluate((s) => {
    const out: string[] = [];
    for (const b of s.querySelectorAll("button")) {
      const r = b.getBoundingClientRect();
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !b.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!b.contains(hit) && !shared)) out.push(`${b.getAttribute("aria-label")} ${dy}`);
      }
    }
    return out;
  });
  expect(misses).toEqual([]);
});

test("density: chart heads hold chips: the Edit toggle and the Relative | dB SPL pill", async ({ page }, info) => {
  const t = touch(info.project.name);
  await demo(page);
  await panel(page, "Charts");
  const head = page.locator('figure[data-chart="response"] .ui-card-head').first();
  const edit = head.getByRole("button", { name: "Edit" });
  await expect(edit).toHaveAttribute("aria-pressed", "false");
  expect(Math.round((await edit.boundingBox())!.height)).toBe(t ? 32 : 24);
  const pill = head.getByRole("radiogroup", { name: "SPL scale" });
  // The pill matches the header's dropdown pill on touch: 34 px (#1502).
  expect(Math.round((await pill.boundingBox())!.height)).toBe(t ? 34 : 24);
  await expect(pill.getByRole("radio", { name: "Relative" })).toBeVisible();
  await expect(pill.getByRole("radio", { name: "dB SPL" })).toBeVisible();
  // The card head around them is one row.
  expect(Math.round((await head.boundingBox())!.height)).toBe(t ? 44 : 35);
});

test("density: a small button is 29 px with a mouse, 32 px on touch", async ({ page }, info) => {
  const t = touch(info.project.name);
  await demo(page);
  // Phones share from the header's Menu (no Share card after the charts, #1485).
  if (t) {
    await page.locator("header.top").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
  } else await page.getByRole("button", { name: /^Share/ }).first().click();
  expect(Math.round(await height(page, 'dialog.ui-sheet[open] .ui-button[data-size="sm"]'))).toBe(t ? 32 : 29);
});

test("density: the results table is 13 px with 24 px rows (wide screens)", async ({ page }, info) => {
  test.skip(touch(info.project.name), "phones show their own table");
  await demo(page);
  const table = page.locator(".summary-scroll table");
  await expect(table).toHaveAttribute("data-density", "tight");
  // The first row has 8 px more above it (under the titles' hairline).
  const row = table.locator("tbody tr").nth(1);
  expect(Math.round((await row.boundingBox())!.height)).toBe(24);
  expect(await row.locator("td").first().evaluate((el) => getComputedStyle(el).fontSize)).toBe("13px");
});

test("density: the Share window sits on whole pixels", async ({ page }, info) => {
  test.skip(touch(info.project.name), "phones show it full width");
  await demo(page);
  // A width that centres the window on a half pixel.
  await page.setViewportSize({ width: 1281, height: 901 });
  await page.getByRole("button", { name: /^Share/ }).first().click();
  const sheet = page.locator("dialog.ui-sheet[open]");
  await sheet.waitFor();
  await expect.poll(async () => {
    const b = (await sheet.boundingBox())!;
    return [b.x % 1, b.y % 1];
  }).toEqual([0, 0]);
});

test("density: System's fold rows; Build's Views head holds a pill", async ({ page }, info) => {
  const t = touch(info.project.name);
  await demo(page);
  await openSystem(page);
  expect(Math.round(await height(page, ".ui-card .ui-section > summary"))).toBe(t ? 44 : 35);
  await openBuild(page);
  const phoneViews = page.locator(".phone-tabs").getByRole("tab", { name: /Views/ });
  if (await phoneViews.isVisible()) await phoneViews.click();
  const views = page.locator(".build-views .ui-card-head").first();
  await views.scrollIntoViewIfNeeded();
  expect(Math.round((await views.getByRole("radiogroup", { name: "View" }).boundingBox())!.height)).toBe(t ? 32 : 24);
  expect(Math.round((await views.boundingBox())!.height)).toBe(t ? 44 : 35);
});
