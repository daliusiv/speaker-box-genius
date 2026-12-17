// #1250 (decided A, 7 Dec): removing a way removes the filters that faced it; a lone way keeps no
// crossover. T-076 (2-way → remove the tweeter), T-075 (3-way → remove the mid).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Part } from "@sbg/engine";
import { addWay, canonical, isHighPassPart, isLowPassPart, newWay, removeWay, setCrossover, setWaysXo } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { startingPatches } from "../src/startingPoint.ts";

function speaker(roles: ("mid" | "tweeter")[]): AppState {
  let s: AppState = DEFAULT_STATE;
  for (const role of roles) {
    const r = addWay(s, role, newWay());
    if (typeof r === "string") throw new Error(r);
    s = r.state;
  }
  // The LR4 starting point, as Apply starting point sets it.
  return setWaysXo(s, startingPatches(s, simulateSpeaker(s, { file: () => null })));
}
const nets = (s: AppState): Part[][] => canonical(s).speaker.ways.map((w) => w.network);
const has = (n: Part[], f: (p: Part) => boolean) => n.some(f);
const zobel: Part = { pos: "shunt", kind: "RC", R: 6.8, C: 10 };

test("T-076: a 2-way less its tweeter: the woofer keeps no low-pass (a lone way keeps no crossover); its Zobel stays", () => {
  let s = speaker(["tweeter"]);
  const [woofer] = nets(s);
  assert.ok(has(woofer!, isLowPassPart), "the starting point gave the woofer a low-pass");
  s = setWaysXo(s, [{ network: [...woofer!, zobel] }, {}]);
  const one = removeWay(s, 1);
  assert.deepEqual(nets(one), [[zobel]]);
});

test("T-075: a 3-way less its mid: the woofer loses its low-pass, the tweeter its high-pass; typed points of the mid's pairs go", () => {
  let s = speaker(["mid", "tweeter"]);
  s = setCrossover(s, { points: [341, 1300] });
  const [w, m, t] = nets(s);
  assert.ok(has(w!, isLowPassPart) && has(m!, isHighPassPart) && has(m!, isLowPassPart) && has(t!, isHighPassPart));
  const two = removeWay(s, 1);
  const [w2, t2] = nets(two);
  assert.equal(has(w2!, isLowPassPart), false);
  assert.equal(has(t2!, isHighPassPart), false);
  assert.deepEqual(canonical(two).speaker.crossover.points, [null]);
});

test("removing the top way takes only the low-pass of the way below; removing the lowest, only the high-pass of the way above", () => {
  const s = speaker(["mid", "tweeter"]);
  const [w, m] = nets(s);
  const noTweeter = nets(removeWay(s, 2));
  assert.deepEqual(noTweeter[0], w);
  assert.ok(has(noTweeter[1]!, isHighPassPart) && !has(noTweeter[1]!, isLowPassPart));
  const noWoofer = nets(removeWay(s, 0));
  assert.ok(!has(noWoofer[0]!, isHighPassPart) && has(noWoofer[0]!, isLowPassPart));
  assert.deepEqual(noWoofer[0], m!.filter((p) => !isHighPassPart(p)));
});
