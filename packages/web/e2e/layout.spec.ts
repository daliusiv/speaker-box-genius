import { expect, test } from "@playwright/test";
import tokens from "../src/ui/tokens.json" with { type: "json" };
import { measure, type Scales } from "./measure.ts";
import { SURFACES } from "./surfaces.ts";

/**
 * The layout check (#935): every migrated screen at 390 px touch and 1280 px mouse keeps to the
 * token scales, lines its rows up on one right edge, spaces Stacks evenly, clips no text, never
 * overflows, gives every section the same room at its top and bottom, has at most 3 buttons in a phone row and one primary in view. Legacy screens join
 * as they migrate (`check` in surfaces.ts).
 */
const sizes = (o: Record<string, number | { default: number; touch: number }>) => Object.values(o).flatMap((v) => (typeof v === "number" ? [v] : [v.default, v.touch]));
// A select's end padding makes room for its chevron: space-2 + icon + space-1 (ui.css).
const chevron = sizes(tokens.size.icon).map((icon) => tokens.space["2"] + icon + tokens.space["1"]);
const scales: Scales = { space: [...Object.values(tokens.space), ...chevron], font: sizes(tokens.text), radius: Object.values(tokens.radius), section: { top: tokens.size["section-top"].default, bottom: tokens.size["section-bottom"].default } };

for (const [name, surface] of Object.entries(SURFACES)) {
  if (!surface.check) continue;
  test(`layout: ${name}`, async ({ page }, info) => {
    test.skip(surface.only !== undefined && surface.only !== info.project.name, `${surface.only} only`);
    // Build screens draw the 3D view as well: on a busy runner the page can take over 30 s.
    test.slow();
    const root = await surface.open(page);
    await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}" });
    const id = await root.evaluate((el) => {
      el.setAttribute("data-layout-root", "");
      return "[data-layout-root]";
    });
    expect(await page.evaluate(measure, { root: id, scales, demoRows: surface.demoRows, groups: surface.groups })).toEqual([]);
  });
}

// Build on wide screens (#996): Front | Side side by side and the cut list's sheet beside the table
// keep to the same rules at 1600 and 2560 px (desktop project only).
for (const [label, width] of [["wide", 1600], ["uhd", 2560]] as const) {
  for (const name of ["build", "build-views", "build-line", "build-ob"]) {
    test(`layout: ${name} at ${width} px (${label})`, async ({ page }, info) => {
      test.skip(info.project.name !== "desktop", "desktop only");
      test.slow();
      await page.setViewportSize({ width, height: 1200 });
      const root = await SURFACES[name]!.open(page);
      await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}" });
      await root.evaluate((el) => el.setAttribute("data-layout-root", ""));
      expect(await page.evaluate(measure, { root: "[data-layout-root]", scales, demoRows: SURFACES[name]!.demoRows, groups: SURFACES[name]!.groups })).toEqual([]);
      // The drawings stay within one screen's height.
      const tall = await page.locator(".build-views svg").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > innerHeight).length);
      expect(tall).toBe(0);
    });
  }
}

// A touch tablet (#1417): touch sizes inside the 336 px side panel. A viewport size alone keeps
// pointer: fine, so the block emulates touch.
test.describe("touch tablet 1280 × 800", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true });
  test("Boxes: no sideways scroll, a 336 px panel, touch-sized rows", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    await page.goto("/app/");
    await page.evaluate(() => document.fonts.ready);
    await page.getByText("Explore the live demo project").click();
    await page.locator('figure[data-chart="response"] svg[role=img]').first().waitFor();
    await page.locator(".layout > .panel").getByRole("tab", { name: /^\s*Boxes/ }).click();
    const r = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      column: getComputedStyle(document.querySelector(".layout")!).gridTemplateColumns.split(" ")[0],
      row: Math.round(document.querySelector("#panel-boxes .ui-field")!.getBoundingClientRect().height),
    }));
    expect(r).toEqual({ overflow: false, column: "336px", row: 44 });
  });
});

// A section's first and last row give up only their outer room (#1725): the gap to the row beside
// them stays, also when a long value wraps to two lines.
test("a wrapped value at a section's end keeps its gap to the row above", async ({ page }) => {
  const root = await SURFACES["build-prs"]!.open(page);
  const row = root.locator(".ui-section-body > .ui-value-row:last-child", { hasText: "PRs" });
  const r = await row.evaluate((el) => {
    const [box, value] = [el.getBoundingClientRect(), el.querySelector(".ui-value-row-value")!.getBoundingClientRect()];
    const full = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--size-row"));
    return { above: value.top - box.top, below: box.bottom - value.bottom, centred: (full - value.height) / 2, value: value.height };
  });
  expect(r.value).toBeGreaterThan(30); // two lines
  expect(Math.abs(r.above - r.centred)).toBeLessThanOrEqual(0.5);
  expect(r.below).toBeLessThanOrEqual(0.5);
});
