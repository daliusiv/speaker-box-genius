import { expect, test, type Page } from "@playwright/test";
import { openSystem, start, systemChart } from "./nav.ts";
import { TWO_WAY } from "./surfaces.ts";

/** A chart's legend headings (its table is in the page at every width, shown on phones). */
const headings = (page: Page, chart: string) => page.locator(`figure[data-chart="${chart}"] table.legend thead th`).allTextContents();

test("Peak is only on the charts where it is read against a limit or a size", async ({ page }) => {
  await start(page);
  await page.locator('figure[data-chart="response"] table.legend').waitFor({ state: "attached" });
  for (const c of ["excursion", "port", "pr", "air", "delay"]) expect(await headings(page, c), c).toContain("Peak");
  for (const c of ["response", "maxspl", "pressure", "impedance", "power"]) expect(await headings(page, c), c).toEqual(["Enclosure"]);
});

test("the Response chart marks F3 with dots, without text", async ({ page }) => {
  await start(page);
  const chart = page.locator('figure[data-chart="response"]');
  await expect(chart.locator(".chart-point circle")).toHaveCount(3);
  await expect(chart.locator(".point-label")).toHaveCount(0);
});

test("the cone excursion chart's peaks are the summary's", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the summary lists the peaks on wide screens");
  await start(page);
  const rows = page.locator(".summary-scroll tbody tr");
  await expect(rows).toHaveCount(3);
  const summary = await rows.evaluateAll((trs) => trs.map((r) => (r as HTMLTableRowElement).cells[5]!.textContent!.trim().match(/^[\d.]+ mm/)![0]));
  const chart = await page.locator('figure[data-chart="excursion"] table.legend tbody tr').evaluateAll((trs) => trs.map((r) => r.querySelector("td .legend-val")!.textContent!.trim()));
  expect(chart).toEqual(summary);
});

test("PR excursion: the peak is red only when the summary's is, not for a deep-bass value it leaves out", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { deepSplitOf, limitsOf, runDesigns, solveDriver } = await import("../src/sim.ts");
  const pr = DEFAULT_STATE.designs.find((d) => d.kind === "pr")!;
  if (pr.kind !== "pr") throw new Error("no passive radiator design");
  // Xmax 10 mm: more than 10 mm in the deep bass (allowed there), less above it. 8 mm: past it above too.
  for (const [xmax_mm, over] of [[10, false], [8, true]] as const) {
    const st = { ...DEFAULT_STATE, power: 200, designs: [{ ...pr, vb_l: 20, addedMass_g: 50, params: { ...pr.params, xmax_mm } }] };
    const r = runDesigns(st, solveDriver(st))[0]!.result;
    const x = r.prGroups![0]!.excursionMm;
    expect(limitsOf(r, st.xmax_mm, false).xpr!.over).toBe(over);
    expect(x.some((v, i) => r.freq[i]! >= 20 && r.freq[i]! < deepSplitOf(r, false)! && v > xmax_mm)).toBe(true);
    await start(page, "/app/#" + encodeState(st));
    await page.reload();
    const cells = page.locator('figure[data-chart="pr"] table.legend tbody tr td:has(.legend-sub)');
    await cells.first().waitFor({ state: "attached" });
    await expect(cells).toHaveCount(1);
    if (over) await expect(cells).toHaveClass(/over/);
    else await expect(cells).not.toHaveClass(/over/);
  }
});

test("System: no Peak on the response; the excursion's leaves out the deep bass nothing is checked in", async ({ page }) => {
  await start(page, `/app/${TWO_WAY}`);
  await openSystem(page);
  await page.locator('figure[data-chart="system-x"] table.legend').waitFor({ state: "attached" });
  expect(await headings(page, "system-spl")).not.toContain("Peak");
  const at = await page.locator('figure[data-chart="system-x"] .legend-sub').allTextContents();
  expect(at.length).toBe(2);
  for (const t of at) expect(Number(t.match(/@ ([\d.]+) Hz/)![1]), t).toBeGreaterThanOrEqual(19.9);
});

test("#1719 item 5: System's impedance chart draws its Minimum label above the bottom axis", async ({ page }) => {
  // The default woofer with a new tweeter and no crossover yet: its minimum sits just above the axis.
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { addWay, newWay } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await openSystem(page);
  await systemChart(page, "Impedance");
  const chart = page.locator('figure[data-chart="system-z"]');
  const label = chart.locator(".point-label", { hasText: /^Minimum / });
  await expect(label).toHaveCount(1);
  const { bottom, axis } = await label.evaluate((t) => {
    const svg = (t as SVGTextElement).ownerSVGElement!;
    const b = (t as SVGTextElement).getBBox();
    return { bottom: b.y + b.height, axis: Number(svg.querySelector("line.grid")!.getAttribute("y2")) };
  });
  // The text's box, descenders and all, ends on or above the axis (the plot's bottom edge).
  expect(bottom).toBeLessThanOrEqual(axis + 1);
});
