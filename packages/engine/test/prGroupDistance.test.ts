import { test } from "node:test";
import assert from "node:assert/strict";
import type { DriverInput, PassiveRadiatorInput } from "../src/model.ts";
import { simulate, type SimulationOptions } from "../src/simulate.ts";
import { combineAtDistance, combineParts } from "../src/combine.ts";
import { cx } from "../src/complex.ts";

/** #994: passive radiator groups each at their own distance from the cone. */

const DRIVER: DriverInput = { fs: 30, qms: 5.2, qes: 0.4, vas_l: 50, re: 3.4, sd_cm2: 330, xmax_mm: 12, pe_w: 300 };
const PR_A: PassiveRadiatorInput = { mms_g: 122, sd_cm2: 330, vas_l: 80, qms: 6, xmax_mm: 18 };
const PR_B: PassiveRadiatorInput = { mms_g: 60, sd_cm2: 220, vas_l: 35, qms: 8, xmax_mm: 10 };
const maxAbsDiff = (a: Float64Array, b: Float64Array) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);

for (const mode of ["on-axis", "power"] as const) {
  const opts: SimulationOptions = { power: 1, points: 300, fMax: 2000, pathMode: mode, splFrom: mode === "power" ? "power" : "on-axis" };

  test(`${mode}: groups at the box's distance, or each given that same distance, match exactly`, () => {
    const box = { kind: "passive-radiator" as const, vb_l: 50, pr: PR_A, prCount: 2, addedMass_g: 20, ventDistance_cm: 40 };
    const a = simulate(DRIVER, { ...box, extraPrs: [{ pr: PR_B, count: 1 }] }, opts);
    const b = simulate(DRIVER, { ...box, extraPrs: [{ pr: PR_B, count: 1, ventDistance_cm: 40 }] }, opts);
    assert.ok(maxAbsDiff(a.spl, b.spl) < 1e-9);
  });

  test(`${mode}: a group moved away changes the response only where the path shows, and not the cone or PR motion`, () => {
    const box = { kind: "passive-radiator" as const, vb_l: 50, pr: PR_A, prCount: 2, addedMass_g: 20 };
    const near = simulate(DRIVER, { ...box, extraPrs: [{ pr: PR_B, count: 1 }] }, opts);
    const far = simulate(DRIVER, { ...box, extraPrs: [{ pr: PR_B, count: 1, ventDistance_cm: 60 }] }, opts);
    assert.ok(maxAbsDiff(near.excursionMm, far.excursionMm) < 1e-9, "the box doesn't change");
    const f = near.freq;
    const at = (x: number) => f.findIndex((v) => v >= x);
    // Above the tuning the cone leads and the change is small; near the tuning, where cone and
    // PRs cancel, a small delay moves the notch (as for any port some way from the cone).
    assert.ok(maxAbsDiff(near.spl.slice(at(50), at(200)), far.spl.slice(at(50), at(200))) < 0.6);
    assert.ok(maxAbsDiff(near.spl, far.spl) > 0.1);
  });
}

test("combineParts reduces to combineAtDistance with one part, and adds delays on axis", () => {
  const a = cx(1, 0.2), b = cx(-0.4, 0.3);
  for (const mode of ["on-axis", "power"] as const) {
    const one = combineParts(a, [{ u: b, d_m: 0.3 }], 600, 343, mode);
    const ref = combineAtDistance(a, b, 0.3, 600, 343, mode);
    assert.ok(Math.abs(one.re - ref.re) < 1e-12 && Math.abs(one.im - ref.im) < 1e-12);
  }
  const two = combineParts(a, [{ u: b, d_m: 0 }, { u: b, d_m: 0.3 }], 600, 343, "on-axis");
  const byHand = combineAtDistance(cx(a.re + b.re, a.im + b.im), b, 0.3, 600, 343, "on-axis");
  assert.ok(Math.abs(two.re - byHand.re) < 1e-12 && Math.abs(two.im - byHand.im) < 1e-12);
});

test("#1076 radiated power: groups at the same distance but a known spacing apart are summed at that spacing", () => {
  const a = cx(1, 0.2), u1 = cx(0.6, -0.1), u2 = cx(0.4, 0.3);
  const w = 2 * Math.PI * 500, c = 343;
  const parts = [{ u: u1, d_m: 0.2 }, { u: u2, d_m: 0.2 }];
  // Spacing 0 between the groups: exactly the side-by-side sum at 0.2 m.
  const same = combineParts(a, parts, w, c, "power", () => 0);
  const ref = combineAtDistance(a, cx(u1.re + u2.re, u1.im + u2.im), 0.2, w, c, "power");
  assert.ok(Math.abs(same.re - ref.re) < 1e-12 && Math.abs(same.im - ref.im) < 1e-12);
  // 40 cm apart: a different power sum.
  const apart = combineParts(a, parts, w, c, "power", () => 0.4);
  assert.ok(Math.abs(Math.hypot(apart.re, apart.im) - Math.hypot(ref.re, ref.im)) > 1e-3);
  // On axis the spacing changes nothing.
  const onAxis = combineParts(a, parts, w, c, "on-axis", () => 0.4);
  const onRef = combineAtDistance(a, cx(u1.re + u2.re, u1.im + u2.im), 0.2, w, c, "on-axis");
  assert.ok(Math.abs(onAxis.re - onRef.re) < 1e-12 && Math.abs(onAxis.im - onRef.im) < 1e-12);
});
