// #874/#881: the front Build draws and checks for a line or a board — every way on it, MTMs spaced.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type ObDesign } from "../src/state.ts";
import { addWay, newWay } from "../src/speaker.ts";
import { builtFront, driverCentres, obBuildOf, obCutOf } from "../src/buildKind.ts";

function obTwoWay(): { s: AppState; ob: ObDesign } {
  const ob = { ...(newDesign("ob", []) as ObDesign), id: "ob", frame: "u" as const, w_cm: 45, h_cm: 100, depth_cm: 25, x_cm: 22.5, y_cm: 40 };
  const s0 = { ...DEFAULT_STATE, designs: [ob] };
  const s1 = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } };
  const r = addWay(s1, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return { s: r.state, ob };
}

test("open baffle two-way: the woofer at the open baffle's place, the tweeter on the same board; both cut", () => {
  const { s, ob } = obTwoWay();
  const f = builtFront(s)!;
  assert.deepEqual([f.W, f.H], [45, 100]);
  assert.deepEqual(f.at[0], { x: 22.5, y: 60 });
  assert.ok(f.at[1]!.y < f.at[0]!.y, "tweeter above the woofer");
  const b = obBuildOf(s, ob);
  assert.deepEqual(b.holes.map((h) => h.name), ["Woofer", "Tweeter"]);
  assert.deepEqual(obCutOf(s)!.holes.map((h) => h.name), ["Woofer cutout", "Tweeter cutout"]);
});

test("an MTM's two drivers are spaced up and down about the way's place", () => {
  assert.deepEqual(driverCentres({ at: [{ x: 10, y: 50 }], spacing: [20] }, 0, 2), [{ x: 10, y: 40 }, { x: 10, y: 60 }]);
  assert.deepEqual(driverCentres({ at: [{ x: 10, y: 50 }], spacing: [20] }, 0, 1), [{ x: 10, y: 50 }]);
});

test("a box has no built front of its own (Layout's)", () => {
  assert.equal(builtFront(DEFAULT_STATE), null);
});
