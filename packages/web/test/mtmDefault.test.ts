// #1278: a way of two drivers ("2 = an MTM pair") goes either side of the way above it by default
// (Dalius 13 Dec), not both below it; the front is sized for the three.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { frontMinimum, placements, wayFrameCm } from "../src/placement.ts";
import { addWay, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));

function wtw(): AppState {
  const s = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, drv("sb-acoustics/sb17nrx2c35-8"), "sealed", 2) } as AppState;
  const r = addWay(s, "tweeter", newWayFields(DEFAULT_STATE, drv("sb-acoustics/sb26adc-c000-4"), "none", 1));
  if (typeof r === "string") throw new Error(r);
  return r.state;
}
const sdOf = (s: AppState) => [s.ts.sd_cm2 ?? 50, 4.5];

test("#1278: two woofers sit either side of the tweeter, frames 1.5 cm apart, inside the front Build sizes", () => {
  const s = wtw();
  const min = frontMinimum(s)!;
  const [w, t] = placements(s, sdOf(s), { width_cm: min.width_cm, height_cm: min.height_cm });
  assert.equal(w!.y_cm, t!.y_cm, "the pair is centred on the tweeter");
  const fw = wayFrameCm("woofer", s.volume.driverCutout_mm, sdOf(s)[0]!);
  const ft = wayFrameCm("tweeter", 0, 4.5);
  assert.ok(Math.abs(w!.spacing_cm - (fw + ft + 3)) < 1e-9, `spacing ${w!.spacing_cm}`);
  // Top woofer 2 cm from the top, bottom woofer at least 2 cm from the bottom.
  assert.ok(Math.abs(w!.y_cm - w!.spacing_cm / 2 - fw / 2 - 2) < 1e-9);
  assert.ok(w!.y_cm + w!.spacing_cm / 2 + fw / 2 + 2 <= min.height_cm + 0.1, `${w!.y_cm} ${min.height_cm}`);
});

test("#1278: a pair placed by hand, or with its spacing typed, keeps its place; with the tweeter placed by hand (a project saved before) the pair stacks below it as before", () => {
  const s = wtw();
  const box = { width_cm: 30, height_cm: 70 };
  const pinned = setWayXo(s, 0, { y_cm: 50 });
  assert.equal(placements(pinned, sdOf(s), box)[0]!.y_cm, 50);
  const typed = setWayXo(s, 0, { spacing_cm: 20 });
  const [w2, t2] = placements(typed, sdOf(s), box);
  assert.equal(w2!.spacing_cm, 20);
  assert.ok(w2!.y_cm > t2!.y_cm, "stacked below as before");
  const moved = setWayXo(s, 1, { y_cm: 5.5 });
  const [w3, t3] = placements(moved, sdOf(s), box);
  assert.equal(t3!.y_cm, 5.5);
  assert.ok(w3!.y_cm - w3!.spacing_cm / 2 > t3!.y_cm, "both woofers below the tweeter");
});

test("#1278: an open baffle or a line places its own drivers: no pair round the tweeter", async () => {
  const { mtmAround } = await import("../src/placement.ts");
  const { newDesign } = await import("../src/state.ts");
  const s = wtw();
  assert.deepEqual(mtmAround(s), [1, null]);
  const ob = { ...newDesign("ob", []), id: "ob" };
  const onOb = { ...s, designs: [...s.designs, ob], speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } } as AppState;
  assert.deepEqual(mtmAround(onOb), [null, null]);
});

test("#1585: once the pair is placed where it sits (a drag places both), the least front is the same as unplaced", () => {
  const s = wtw();
  const min = frontMinimum(s)!;
  const [w, t] = placements(s, sdOf(s), min);
  const placed = setWayXo(setWayXo(s, 0, { y_cm: w!.y_cm, spacing_cm: w!.spacing_cm }), 1, { y_cm: t!.y_cm });
  const after = frontMinimum(placed)!;
  assert.ok(Math.abs(after.height_cm - min.height_cm) <= 0.1, `${after.height_cm} cm, was ${min.height_cm} cm`);
  assert.equal(after.width_cm, min.width_cm);
  // Moved apart: the pair's own span counts, wider spacing → taller.
  const wide = setWayXo(placed, 0, { spacing_cm: w!.spacing_cm + 6 });
  assert.ok(Math.abs(frontMinimum(wide)!.height_cm - (min.height_cm + 6)) <= 0.1);
  // A tweeter placed outside the pair: stacked as before.
  const apart = setWayXo(placed, 1, { y_cm: w!.y_cm + w!.spacing_cm });
  assert.ok(frontMinimum(apart)!.height_cm > min.height_cm + 5);
});
