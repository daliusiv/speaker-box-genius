// #1720 item 1, #1754: a way's dB SPL window, and the shorter texts on a phone's charts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { splWindow } from "../src/chartProps.ts";
import { fitOrShort } from "../src/chartSize.ts";

const curve = (...v: number[]) => ({ y: Float64Array.from(v) });

test("dB SPL: a curve far below the loudest level gets System's window; curves that fit keep their axis", () => {
  assert.deepEqual(splWindow([curve(40, 82, 86.5, -53)], true), { yMin: 42, yMax: 90, yStep: 6 });
  assert.deepEqual(splWindow([curve(40, 82, 86.5)], true), {});
  // A steep high-pass on a box with no crossover.
  assert.deepEqual(splWindow([curve(40, 82, 86.5, 10)], false), {});
  assert.deepEqual(splWindow([curve(NaN, -Infinity, 80), { y: null }], true), {});
  assert.deepEqual(splWindow([], true), {});
});

test("a text that doesn't fit gives way to its shorter form, and is cut only when that doesn't fit either", () => {
  assert.equal(fitOrShort("a long text", "short", 20), "a long text");
  assert.equal(fitOrShort("a long text", "short", 6), "short");
  assert.equal(fitOrShort("a long text", "short", 4), "sho…");
  assert.equal(fitOrShort("a long text", undefined, 6), "a lon…");
});
