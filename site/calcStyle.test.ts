import { test } from "node:test";
import assert from "node:assert/strict";
import { CALC_STYLE } from "./calculators.ts";

test("calculators dropdown window: the close button takes taps across 44 px on touch, look unchanged", () => {
  assert.match(CALC_STYLE, /\.calc-select-close\{position:relative;[^}]*width:40px;height:40px/);
  // The coarse-pointer block that holds the close button, not merely the first one (#1556 nit 1).
  const blocks = [...CALC_STYLE.matchAll(/@media \(pointer:coarse\)\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]!);
  const coarse = blocks.find((b) => b.includes(".calc-select-close")) ?? "";
  // 40 px button + 2 px each side = 44 px.
  assert.match(coarse, /\.calc-select-close::after\{content:"";position:absolute;inset:-2px\}/);
});
