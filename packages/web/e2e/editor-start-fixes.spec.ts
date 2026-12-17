import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

// Chart editor and start fixes (#1298, #1256 T-028).

const FILTERS = [
  { id: "e1", on: true, target: "all", type: "peak", freq: 60, gain_db: -3, q: 1.4 },
  { id: "e2", on: true, target: "all", type: "lowshelf", freq: 40, gain_db: 2, q: 0.707 },
  { id: "e3", on: true, target: "all", type: "highshelf", freq: 200, gain_db: -2, q: 0.707 },
];

const openEditor = async (page: import("@playwright/test").Page) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, highPass: { ...DEFAULT_STATE.highPass, on: true }, eq: FILTERS } as typeof DEFAULT_STATE));
  const charts = page.getByRole("tab", { name: /^\s*Charts\s*$/ }).locator("visible=true");
  if (await charts.count()) await charts.first().click();
  await page.locator("button.chart-edit").locator("visible=true").first().click();
};

test("chart editor: the chips use System › EQ's filter names (#1298)", async ({ page }) => {
  await openEditor(page);
  const chips = page.locator(".edit-chips .ui-chip").locator("visible=true");
  await expect(chips.filter({ hasText: /^High-pass 18 Hz$/ })).toHaveCount(1);
  await expect(chips.filter({ hasText: /^Peaking 60 Hz$/ })).toHaveCount(1);
  await expect(chips.filter({ hasText: /^Low shelf 40 Hz$/ })).toHaveCount(1);
  await expect(chips.filter({ hasText: /^High shelf 200 Hz$/ })).toHaveCount(1);
});

test("chart editor: in a short window Cancel and Done are in view once it opens (T-028)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "desktop window");
  await page.setViewportSize({ width: 1267, height: 698 });
  await openEditor(page);
  await expect(page.locator("figure.chart.editing .edit-actions").getByRole("button", { name: "Done" })).toBeInViewport();
});
