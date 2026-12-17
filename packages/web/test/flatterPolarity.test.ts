// Apply starting point's polarity pick (#1175, #1562) on made-up sums, so each rule is seen on its
// own: a flip must be more than 0.5 dB flatter than the preset's polarity to win, and in a 3-way the
// mid alone may flip (from #1562 nit 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { flatterPolarity, type SpeakerResult } from "../src/speakerSim.ts";

type C = { re: number; im: number };
const unit = (deg: number): C => ({ re: Math.cos((deg * Math.PI) / 180), im: Math.sin((deg * Math.PI) / 180) });
const ZERO: C = { re: 0, im: 0 };
const ONE: C = { re: 1, im: 0 };
const add = (...zs: C[]) => zs.reduce((a, z) => ({ re: a.re + z.re, im: a.im + z.im }), ZERO);
// The angle between two equal ways whose sum is `db` below either: |1 + e^{iθ}| = 2 cos(θ/2).
const dipAngle = (db: number) => 2 * (Math.acos(10 ** (db / 20) / 2) * 180) / Math.PI;

/**
 * Ways playing alone an octave either side of 1 kHz (so the line the sum is judged against is
 * flat at 0 dB), and together at 900 and 1100 Hz with the phases given.
 */
function result(ways: C[][]): SpeakerResult {
  const f = [500, 900, 1000, 1100, 2000];
  const sum = f.map((_, k) => add(...ways.map((h) => h[k]!)));
  return { f, sum, crossings: [1000], ways: ways.map((h) => ({ h, muted: false })) } as unknown as SpeakerResult;
}

/** Normal polarity dips `base` dB at 900 Hz; the second way flipped dips `flipped` dB at 1100 Hz. */
function twoWay(base: number, flipped: number): SpeakerResult {
  const a = -dipAngle(base); // 1 + e^{ia} is `base` dB down
  const b = dipAngle(flipped) - 180; // 1 − e^{ib} is `flipped` dB down
  return result([
    [ONE, ONE, ONE, ONE, ZERO],
    [ZERO, unit(a), unit(90), unit(b), ONE],
  ]);
}

test("the 0.5 dB rule: a flip only 0.3 dB flatter keeps the preset's polarity", () => {
  assert.deepEqual(flatterPolarity(twoWay(-10, -9.7), [false, false], [false, false]), [false, false]);
});

test("the 0.5 dB rule: a flip 1 dB flatter wins", () => {
  assert.deepEqual(flatterPolarity(twoWay(-10, -9), [false, false], [false, false]), [false, true]);
});

test("3-way: the mid alone flips when that removes the dips, the woofer and tweeter stay", () => {
  // Woofer–mid cancel at 900 Hz unless the mid is flipped; mid–tweeter likewise at 1100 Hz.
  const mid = [ZERO, unit(180), ONE, unit(-180), ZERO];
  const r = result([
    [ONE, ONE, ZERO, ZERO, ZERO],
    mid,
    [ZERO, ZERO, ZERO, ONE, ONE],
  ]);
  // Flipping the mid makes every crossing add; flipping the woofer and the tweeter does too, but
  // fewer flips win a tie.
  assert.deepEqual(flatterPolarity(r, [false, false, false], [false, false, false]), [false, true, false]);
  // The mid fixed: the woofer and tweeter flip instead.
  assert.deepEqual(flatterPolarity(r, [false, false, false], [false, true, false]), [true, false, true]);
});

test("a flip that fills the dip with a bigger hump keeps the preset's polarity (#1583)", () => {
  // Normal: the second way at −1.8 against the first's 1 leaves −1.9 dB at 900 Hz (7 dB under the
  // louder way). Flipped: 2.8, a +8.9 dB hump over the flat line. Counting only dips, the flip won.
  const r = result([
    [ONE, ONE, ONE, ONE, ZERO],
    [ZERO, { re: -1.8, im: 0 }, ZERO, ZERO, ONE],
  ]);
  assert.deepEqual(flatterPolarity(r, [false, false], [false, false]), [false, false]);
});
