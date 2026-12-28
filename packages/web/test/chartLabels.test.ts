// #1719 item 5: the impedance chart's "Minimum 2.9 Ω" was cut in half by the bottom axis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointLabelLeft, pointLabelY } from "../src/chartLabels.ts";

test("a point's label sits below its dot, above it where the bottom axis would cut the text", () => {
  const bottom = 300;
  assert.equal(pointLabelY(100, 0, 1, bottom), 114);
  assert.equal(pointLabelY(100, 1, 1, bottom), 127);
  for (const k of [1, 1.6]) for (const i of [0, 1]) for (let y = 0; y <= bottom; y++) {
    const at = pointLabelY(y, i, k, bottom);
    assert.ok(at + 3 * k <= bottom, `dot at ${y}, label ${i}, scale ${k}: baseline ${at}`);
    assert.ok(at < y || at >= y + 14 * k, "clear of the dot");
  }
  // Above, the text clears a curve that rises beside the dot, unless that is a peak far up.
  assert.equal(pointLabelY(295, 0, 1, bottom, 270), 262);
  assert.equal(pointLabelY(295, 0, 1, bottom, 100), 287);
  assert.equal(pointLabelY(100, 0, 1, bottom, 90), 114);
});

test("#1970 item 2: a label goes left of its dot only where the plot's right edge would cut it", () => {
  assert.equal(pointLabelLeft(100, 80, 300), false);
  assert.equal(pointLabelLeft(220, 80, 300), false);
  assert.equal(pointLabelLeft(221, 80, 300), true);
  assert.equal(pointLabelLeft(300, 80, 300), true);
});
