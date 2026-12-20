import { expect, test } from "@playwright/test";
import { hotDemo, pickView, settled, start } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** Phones: the summary's table is tidier (#1400); the view switcher's own tests are in bottom-switcher.spec.ts. */
const phoneOnly = (name: string) => test.skip(name !== "phone", "phones only");

test("Widening the window measures the Speaker bar", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator("nav.speaker-bar")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--speaker-bar-h"))).not.toBe("");
});

test("All OK is a button that opens Checks", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  const ok = page.locator(".summary-line").getByRole("button", { name: "Checks: all OK" });
  await expect(ok).toBeVisible();
  await expect(page.locator(".summary-line")).not.toContainText("all OK");
  await ok.click();
  await expect(page.locator("dialog.ck-sheet")).toBeVisible();
});

test("With open checks the badge shows, not the circle", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await hotDemo(page);
  await expect(page.locator(".summary-checks")).toBeVisible();
  await expect(page.getByRole("button", { name: "Checks: all OK" })).toHaveCount(0);
});

test("The count reads N boxes to screen readers", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  await expect(page.locator(".summary-count").getByRole("img", { name: "3 boxes" })).toBeVisible();
});

test("A way with no box reads No box, not a count", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page, `/app/${TWO_WAY}`);
  await pickView(page, "Tweeter");
  await settled(page);
  await expect(page.locator(".summary-count")).toHaveText(/^No box/);
  await expect(page.locator(".summary-count").getByRole("img")).toHaveCount(0);
});

test("The open table fits the card", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  const summary = page.locator(".summary").first();
  await summary.locator(".summary-fold").click();
  await summary.locator("tr.summary-row").nth(2).click();
  expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const stats = summary.locator(".ui-stats");
  await expect(stats).toHaveCount(1);
  const labels = await stats.locator("dt").allTextContents();
  for (const l of ["Fb", "F6", "F10", "Cone", "PR"]) expect(labels).toContain(l);
  // The details row's cell is the table's first, but its values are in regular weight, as the kit's Stats.
  expect(await summary.locator("tr.summary-details > td").evaluate((el) => getComputedStyle(el).fontWeight)).toBe("400");

  // A stuffed sealed box at a high drive: still fits, and its details start with "Built".
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const st = { ...DEFAULT_STATE, power: 250, designs: DEFAULT_STATE.designs.map((d) => (d.kind === "sealed" ? { ...d, stuffing: { mode: "custom" as const, gL: 0, gain_pct: 15, qa: 30 } } : d)) };
  await page.goto("about:blank");
  await start(page, "/app/#" + encodeState(st));
  const s2 = page.locator(".summary").first();
  await s2.locator(".summary-fold").click();
  await s2.locator("tr.summary-row", { hasText: "Sealed" }).click();
  expect(await s2.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(s2.locator(".ui-stats dt").first()).toHaveText("Built");

  // F3 from the peak ("Hz (from peak)") and a bandpass's two tunings: each value wraps inside its column.
  const bp = newDesign("bandpass", DEFAULT_STATE.designs);
  const st3 = { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, f3From: "peak" as const }, designs: [...DEFAULT_STATE.designs, bp] };
  await page.goto("about:blank");
  await start(page, "/app/#" + encodeState(st3));
  const s3 = page.locator(".summary").first();
  await s3.locator(".summary-fold").click();
  for (const row of ["Ported", "Bandpass"]) {
    await s3.locator("tr.summary-row", { hasText: row }).click();
    const dds = s3.locator(".ui-stats dd");
    await expect(dds.first()).toBeVisible();
    const wide = await dds.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    expect(wide, row).toEqual([]);
  }
});

test("One layout gap between the header and the charts", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await start(page);
  const gap = await page.locator(".layout").evaluate((el) => parseFloat(getComputedStyle(el).rowGap));
  const top = (await page.locator(".layout > .top").boundingBox())!;
  const charts = (await page.locator(".layout > .charts").boundingBox())!;
  expect(charts.y - (top.y + top.height)).toBeCloseTo(gap, 0);
});

test("A limit icon jumps to its chart", async ({ page }, info) => {
  phoneOnly(info.project.name);
  await hotDemo(page);
  const summary = page.locator(".summary").first();
  await summary.locator(".summary-fold").click();
  const icon = summary.locator("tr.summary-row .ui-button[data-tone=over]").first();
  await expect(icon).toBeVisible();
  const name = (await icon.getAttribute("aria-label"))!;
  // The limit's own chart (LIMIT_CHART in sim.ts), from the icon's name.
  const chart = name.startsWith("PR Xmax") ? "pr" : name.startsWith("Xmax") ? "excursion" : name.startsWith("Port speed") ? "port" : name.startsWith("Air distortion") ? "air" : null;
  expect(chart, `a limit icon named "${name}"`).not.toBeNull();
  await icon.click();
  await expect(summary.locator(".ui-stats")).toHaveCount(0);
  // It jumped: that chart is shown, scrolled into view and flashed (#1431).
  const figure = page.locator(`figure[data-chart="${chart}"]`);
  await expect(figure).toBeInViewport();
  await expect(figure).toHaveClass(/\bflash\b/);
});

test("Summary table: the Limits column's warning marks line up with its OK ticks on the right edge (#1468, from #1544 nit 3)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the phone summary table");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  // 70 W: Sealed is OK, Ported and PR show a warning (an icon-only button).
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, power: 70 }));
  const summary = page.locator(".summary").first();
  await summary.locator(".summary-fold").click();
  const table = summary.locator("table.summary-table");
  // A screen reader hears a box's name with each of its values (#1431).
  await expect(table.getByRole("rowheader")).toHaveText(["Sealed", "Ported", "PR"]);
  const ok = table.locator("tbody tr td:last-child .ui-ok svg").first();
  const warn = table.locator("tbody tr td:last-child button.ui-button svg").first();
  await expect(ok).toBeVisible();
  await expect(warn).toBeVisible();
  const cell = (await table.locator("tbody tr td:last-child").first().boundingBox())!;
  const a = (await ok.boundingBox())!;
  const b = (await warn.boundingBox())!;
  // Both icons end on the column's right edge (the cell's padding aside), not the button's.
  expect(Math.abs(a.x + a.width - (b.x + b.width))).toBeLessThanOrEqual(1);
  expect(a.x + a.width).toBeLessThanOrEqual(cell.x + cell.width + 0.5);
});
