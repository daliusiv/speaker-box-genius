// A tweeter whose size isn't in the database (#1693): the boards round it leave room for a real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "./cabinetCases.ts";
import { cabinetPlan } from "../src/sections.ts";
import { canonical, viewOf } from "../src/speaker.ts";
import { DOME_CUTOUT_MM, wayCutoutMm } from "../src/placement.ts";

/** The estimated magnet of SB26ADC-C000-4 (mm), the widest seen on #1693. */
const MAGNET = 70;

const threeWay = (height_cm?: number) => {
  const s = canonical(build({ name: "dome without a size", ways: [{ role: "woofer", box: "ported" }, { role: "mid", box: "sealed", builtAs: "box" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  return height_cm === undefined ? s : { ...s, volume: { ...s.volume, height_cm } };
};

test("#1693: a tweeter with no size counts as a 54 mm cutout, a given one as it is, and no other way changes", () => {
  assert.equal(wayCutoutMm("tweeter", 0, 6.2), DOME_CUTOUT_MM);
  assert.equal(wayCutoutMm("tweeter", 44, 6.2), 44);
  assert.equal(wayCutoutMm("tweeter", 0, 50), wayCutoutMm("woofer", 0, 50));
  assert.ok(wayCutoutMm("mid", 0, 6.2) < DOME_CUTOUT_MM);
});

test("#1693: the mid's box starts below the tweeter's motor, with nothing to warn about", () => {
  const s = threeWay();
  assert.equal(viewOf(s, 2).volume.driverCutout_mm, 0);
  const plan = cabinetPlan(s)!;
  const mid = plan.spaces.find((x) => x.way === 1)!;
  const motor = plan.places[2]!.y_cm * 10 + MAGNET / 2;
  assert.ok(mid.outer.y > motor, `the mid's box starts at ${mid.outer.y} mm, the tweeter's motor ends at ${motor} mm`);
  assert.deepEqual(plan.overlaps, []);
});

test("#1693: a cabinet saved before, too short for the extra room, keeps its drivers and gets no new warning", () => {
  const plan = cabinetPlan(threeWay(53.3))!;
  assert.deepEqual(plan.places.map((p) => Math.round(p.y_cm * 10)), [387, 178, 55]);
  assert.deepEqual(plan.overlaps, []);
});
