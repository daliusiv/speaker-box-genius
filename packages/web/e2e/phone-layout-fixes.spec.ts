import { expect, test, type Locator, type Page } from "@playwright/test";
import { openBuild, openSystem, pickView, settled, start, waySwitch } from "./nav.ts";

// Items 12 and 23 of the layout check (#1725), and the summary table's cut column (#1864).

const openExample = async (page: Page, name: string) => {
  const { encodeState } = await import("../src/state.ts");
  const { EXAMPLES } = await import("../../../site/examples.ts");
  await start(page, "/app/#" + encodeState(EXAMPLES[name]!()));
};
const phoneTab = (page: Page, name: RegExp) => page.locator(".phone-tabs").getByRole("tab", { name });
/** Where an element's own text starts. */
const textLeft = (el: Locator) =>
  el.evaluate((e) => {
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let n = walk.nextNode();
    while (n && !n.textContent!.trim()) n = walk.nextNode();
    const r = document.createRange();
    r.selectNodeContents(n!);
    return r.getBoundingClientRect().left;
  });

test("phone: 15 px between the header and the first card, whatever the screen (#1725 item 12)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await openExample(page, "two-way");
  const gap = () =>
    page.evaluate(() => {
      scrollTo(0, 0);
      const first = [...document.querySelectorAll(".layout > .panel, .layout > .charts")].find((e) => e.checkVisibility())!;
      return Math.round(first.getBoundingClientRect().top - document.querySelector(".layout > .top")!.getBoundingClientRect().bottom);
    });
  for (const tab of ["Ways", "Parts"] as const) {
    await openSystem(page, tab);
    expect(await gap(), tab).toBe(15);
  }
  await openBuild(page);
  expect(await gap(), "Cabinet").toBe(15);
  await phoneTab(page, /Cut list/).click();
  expect(await gap(), "Cut list").toBe(15);
  await pickView(page, 0);
  await settled(page);
  await phoneTab(page, /Driver/).click();
  expect(await gap(), "Driver").toBe(15);
});

test("phone: the schematic and the crossover line start under the title; the view menu's rows at one edge (#1725 item 23)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await openExample(page, "two-way");
  await openSystem(page, "Ways");
  await phoneTab(page, /Charts/).click();
  const sch = page.locator('figure[data-chart="system-schematic"]');
  const title = await textLeft(sch.locator(".chart-head"));
  for (const badge of await sch.locator(".way-badge").all()) expect(Math.abs((await badge.boundingBox())!.x - title)).toBeLessThanOrEqual(1);

  await waySwitch(page).click();
  const lefts = await Promise.all((await page.locator(".way-switch .ui-menu-item-label, .way-switch .ui-menu-item:not(:has(.ui-menu-item-label))").all()).map(textLeft));
  expect(lefts.length).toBeGreaterThanOrEqual(6);
  expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");

  await pickView(page, 0);
  await settled(page);
  await phoneTab(page, /Charts/).click();
  const chart = page.locator('figure[data-chart="response"]');
  expect(Math.abs((await textLeft(chart.locator(".chart-parts-hint"))) - (await textLeft(chart.locator("figcaption"))))).toBeLessThanOrEqual(1);
});

test("summary: every column shows whole when Peak cone has a second value (#1864)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await page.setViewportSize({ width: 1366, height: 768 });
  await openExample(page, "baffle-eq3");
  const box = page.locator(".summary-scroll");
  await expect(box.locator("td .deep-note").first()).toBeVisible();
  await expect(box.locator("thead th").last()).toHaveText("Air HD2");
  expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);

  // Peak port's own note ("at the flares") fits as it is: the columns stay where they were.
  await openExample(page, "ts-example");
  await expect(box.locator("td .deep-note", { hasText: "at the flares" }).first()).toBeVisible();
  await expect(box.locator("td .deep-note[title]")).toHaveCount(0);
  await expect(box.locator("tbody td").first()).toHaveCSS("padding-left", "24px");
});
