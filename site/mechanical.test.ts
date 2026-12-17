import { test } from "node:test";
import assert from "node:assert/strict";
import { mechanicalSection } from "./drivers.ts";

test("driver page: the Mechanical table lists only the published sizes", () => {
  assert.equal(mechanicalSection(undefined), "");
  assert.equal(mechanicalSection({}), "");
  const html = mechanicalSection({ frame_od_mm: 265, cutout_mm: 228.9, depth_mm: 116.8, depth_overall_mm: 128.1, flange_mm: 3.56, magnet_od_mm: 120, bolt_holes: 6, bolt_hole_mm: 5.3, bolt_circle_mm: 250, vented_pole: true, materials: { cone: "paper" } });
  assert.match(html, /<h2 id="mechanical">Mechanical<\/h2>/);
  assert.match(html, /<td>Frame<\/td><td class="n">⌀ 265 mm<\/td>/);
  assert.match(html, /<td>Mounting holes<\/td><td class="n">6 × ⌀ 5\.3 mm on ⌀ 250 mm<\/td>/);
  assert.match(html, /<td>Flange<\/td><td class="n">3\.56 mm<\/td>/);
  assert.match(html, /<td>Vented pole<\/td><td class="n">Yes<\/td>/);
  assert.doesNotMatch(html, /Weight|Rear mount/);
});
