/** Crossover workflow (plan-3way-shadow-fixes §2 F): reverse nulls, the loudest way, phase on the dB chart, model-only spans. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupDelayTop, impedancePhase, impedanceTop, loudestWay, phaseOnDb, phaseOnScale, reverseNulls, splitAt } from "../src/systemCurves.ts";

const f = Array.from({ length: 121 }, (_, k) => 20 * 1000 ** (k / 120));
const c = (re: number, im = 0) => ({ re, im });

test("a pair in phase through the crossing nulls deeply when one is flipped; a 90° pair doesn't", () => {
  const r = (hz: number) => (hz / 1000) ** 2;
  const a = f.map((hz) => c(1 / (1 + r(hz))));
  const same = f.map((hz) => c(r(hz) / (1 + r(hz))));
  const quad = f.map((hz) => c(0, r(hz) / (1 + r(hz))));
  const deep = reverseNulls(f, [a, same], [1000])[0]!;
  const shallow = reverseNulls(f, [a, quad], [1000])[0]!;
  assert.ok(deep.depthDb < -15, `deep ${deep.depthDb}`);
  assert.ok(shallow.depthDb > -6, `shallow ${shallow.depthDb}`);
  assert.equal(reverseNulls(f, [a, null], [1000]).length, 0);
});

test("the loudest way at a frequency", () => {
  const lo = f.map((hz) => c(hz < 1000 ? 1 : 0.1));
  const hi = f.map((hz) => c(hz < 1000 ? 0.1 : 1));
  assert.equal(loudestWay(f, [lo, hi], 200), 0);
  assert.equal(loudestWay(f, [lo, hi], 5000), 1);
});

test("phase maps onto the chart's lower half; a curve splits where its data ends", () => {
  const m = phaseOnDb(Float64Array.from([-180, 0, 180]), 60, 108);
  assert.deepEqual([...m], [60, 72, 84]);
  const { data, model } = splitAt(f, Float64Array.from(f, () => 1), 1000);
  const k = f.findIndex((v) => v >= 1000);
  assert.ok(Number.isNaN(data[k + 1]!) && data[k] === 1 && model[k] === 1 && Number.isNaN(model[k - 1]!));
});

test("the group-delay chart's top follows the bass delay (10 ms floor, 60 ms cap), ignoring below 20 Hz", () => {
  const flat = Float64Array.from(f, () => 1);
  assert.equal(groupDelayTop(f, [flat]), 10);
  const port = Float64Array.from(f, (hz) => (hz < 40 ? 18 : 1));
  assert.equal(groupDelayTop(f, [flat, port]), 20);
  assert.equal(groupDelayTop(f, [Float64Array.from(f, () => 500)]), 60);
  const sub = [10, ...f];
  assert.equal(groupDelayTop(sub, [Float64Array.from(sub, (hz) => (hz < 20 ? 40 : 2))]), 10);
});

test("impedance phase: a resistor is 0°, a coil +90°, a capacitor −90°; mapped −90° floor to +90° top", () => {
  assert.deepEqual([...impedancePhase([c(8), c(0, 5), c(0, -5)])].map(Math.round), [0, 90, -90]);
  assert.equal(impedanceTop(Float64Array.from([3.2, 21, NaN])), 25);
  assert.deepEqual([...phaseOnScale(Float64Array.from([-90, 0, 90, 120]), 40)], [0, 20, 40, 40]);
});
