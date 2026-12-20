import { test } from "node:test";
import assert from "node:assert/strict";
import { chart } from "./chart.ts";

const base = { label: "Cone excursion", unit: "mm", aria: "Excursion", series: [{ points: [[10, 20], [20, 12], [50, 4], [100, 1]] as [number, number][], style: "line" as const }], yMin: 0, yMax: 15 };

test("chart: a limit is one dashed level with its label, at its own height", () => {
  const svg = chart({ ...base, limit: { y: 6, label: "Xmax 6 mm" }, height: 300 });
  // 12 px above and 28 px below the plot: 6 of 15 up from the bottom.
  assert.match(svg, /<path class="lim" d="M46 168\.0H622"\/>/);
  assert.match(svg, /<text class="lim"[^>]* text-anchor="end">Xmax 6 mm<\/text>/);
  assert.doesNotMatch(chart(base), /class="lim"/);
});

test("chart: a curve past the top of the scale is cut there, not drawn outside", () => {
  const ys = [...(/<path class="line" d="([^"]*)"/.exec(chart(base))![1]!).matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => Number(m[2]));
  assert.equal(ys.length, 3);
  assert.ok(Math.min(...ys) >= 12);
});
