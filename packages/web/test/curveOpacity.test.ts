import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPARE_DASH, curveOpacity } from "../src/palette.ts";

// LogChart's curve opacity rule (#1481 nit 1): faded, the compare driver's dash stays at 0.6 while
// other dashes and thin parts recede to 0.28; unfaded, thin parts are 0.75 and the rest full.
test("curve opacity: the compared driver stays readable when faded, everything else recedes", () => {
  assert.equal(curveOpacity({ faint: true, dash: COMPARE_DASH }), 0.6);
  assert.equal(curveOpacity({ faint: true, dash: "2 3" }), 0.28);
  assert.equal(curveOpacity({ faint: true, thin: true }), 0.28);
  assert.equal(curveOpacity({ faint: true }), 0.28);
  assert.equal(curveOpacity({ faint: false, thin: true }), 0.75);
  assert.equal(curveOpacity({ faint: false, dash: COMPARE_DASH }), undefined);
  assert.equal(curveOpacity({ faint: false }), undefined);
});
