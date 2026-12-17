import { test } from "node:test";
import assert from "node:assert/strict";
import { sliderFill } from "../src/ui/sliderFill.ts";

test("sliderFill: the thumb's position in percent, clamped", () => {
  assert.equal(sliderFill(0, 4, 1), 25);
  assert.equal(sliderFill(10, 10, 10), 0);
  assert.equal(sliderFill(0, 100, 150), 100);
  assert.equal(sliderFill(0, 100, -5), 0);
});
