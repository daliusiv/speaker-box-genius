// #1301 item 2 (Dalius, 8 Dec: A): a second woofer stops lower than the first, 2.5-way style, in
// every way count. In the 8 Dec smoke test's 5-way, LR4 cut Woofer 2 as a band above Woofer 1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { wayEdges } from "../src/crossoverPreset.ts";
import { setWaysXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { crossoverPoints, halfWaysOf, startingPatches } from "../src/startingPoint.ts";
import { smokeFiveWay } from "./smokeFiveWay.ts";

test("wayEdges: the second woofer is low-passed at the point below it; the first plays on to the point above", () => {
  // Sub, Woofer 1, Woofer 2, Mid, Tweeter.
  assert.deepEqual(wayEdges([66, 187, 528, 1493], [false, false, true, false, false]), [
    [null, 66],
    [66, 528],
    [66, 187],
    [528, 1493],
    [1493, null],
  ]);
  // A 3-way of two woofers and a tweeter: the classic 2.5-way.
  assert.deepEqual(wayEdges([300, 2000], [false, true, false]), [
    [null, 2000],
    [null, 300],
    [2000, null],
  ]);
  // No second woofer: the chain as before.
  assert.deepEqual(wayEdges([100, 1000], []), [
    [null, 100],
    [100, 1000],
    [1000, null],
  ]);
});

test("5-way starting point: Woofer 2 stops below Woofer 1, with its polarity, and the sum has no deep dip", () => {
  let s = smokeFiveWay();
  assert.deepEqual(halfWaysOf(s), [false, false, true, false, false]);
  const before = simulateSpeaker(s, { file: () => null });
  const pts = crossoverPoints(s, before);
  const patches = startingPatches(s, before);
  // Woofer 1's low-pass is at point 3, Woofer 2's at point 2: its coils are bigger (it stops lower).
  const firstL = (i: number) => patches[i]!.network!.filter((p) => p.kind === "L" && p.pos === "series").reduce((a, p) => a + (p.L ?? 0), 0);
  assert.ok(firstL(2) > firstL(1), `woofer 2 ${firstL(2)} mH, woofer 1 ${firstL(1)} mH at ${pts.join(", ")}`);
  assert.equal(patches[2]!.invert, patches[1]!.invert);
  s = setWaysXo(s, patches);
  const after = simulateSpeaker(s, { file: () => null });
  assert.deepEqual(after.dips.filter((d) => d.db < -10), [], `dips ${JSON.stringify(after.dips)}`);
});
