import { test } from "node:test";
import assert from "node:assert/strict";
import { barWidths, type LineCompare, type PresetId } from "../src/lineopt.ts";
import type { LineDesign } from "../src/state.ts";

const design = {} as LineDesign;
const row = (id: PresetId, v: Partial<LineCompare>): LineCompare => ({
  id,
  label: id,
  design,
  fb: 30,
  f3: 40,
  ripple: 4,
  length_cm: 200,
  volume_l: 100,
  excursion_mm: 5,
  exitVelocity: null,
  tags: [],
  ...v,
});

test("Compare types bars: F3, ripple and cone against the largest; size on a log scale from 0.15", () => {
  const b = barWidths([
    row("tl", { f3: 40, ripple: 2, excursion_mm: 4, volume_l: 50 }),
    row("tqwt", { f3: 20, ripple: 8, excursion_mm: 8, volume_l: 200 }),
    row("mltl", { f3: 30, ripple: 4, excursion_mm: 2, volume_l: 100 }),
  ]);
  assert.equal(b.tl!.f3, 1);
  assert.equal(b.tqwt!.f3, 0.5);
  assert.equal(b.tqwt!.ripple, 1);
  assert.equal(b.tl!.ripple, 0.25);
  assert.equal(b.tqwt!.cone, 1);
  assert.equal(b.mltl!.cone, 0.25);
  assert.equal(b.tl!.size, 0.15);
  assert.equal(b.tqwt!.size, 1);
  // 100 L sits halfway between 50 and 200 on a log scale.
  assert.ok(Math.abs(b.mltl!.size! - (0.15 + 0.85 * 0.5)) < 1e-12);
});

test("Compare types bars: a missing value or a type that can't be made has no bar", () => {
  const b = barWidths([row("tl", { f3: null, ripple: null }), row("otl", { design: null, error: "No", f3: null, ripple: null, excursion_mm: null, volume_l: 0 }), row("mltl", {})]);
  assert.equal(b.tl!.f3, undefined);
  assert.equal(b.tl!.ripple, undefined);
  assert.equal(b.tl!.cone, 1);
  assert.deepEqual(b.otl, {});
  assert.equal(b.mltl!.f3, 1);
});

test("Compare types bars: one row, or equal sizes, are full bars", () => {
  assert.deepEqual(barWidths([row("tl", {})]).tl, { f3: 1, size: 1, ripple: 1, cone: 1 });
  const b = barWidths([row("tl", { volume_l: 80 }), row("tqwt", { volume_l: 80 })]);
  assert.equal(b.tl!.size, 1);
  assert.equal(b.tqwt!.size, 1);
});
