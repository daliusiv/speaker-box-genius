// #1175: the demo woofer + SB29RDAC tweeter, after Apply starting point (LR4), had a 12–14 dB dip at
// the crossover with both ways normal; the tweeter inverted sums flat. Apply now picks the polarity
// that gives the flatter sum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, setWaysXo } from "../src/speaker.ts";
import { flatterPolarity, simulateSpeaker } from "../src/speakerSim.ts";
import { startingPatches } from "../src/startingPoint.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));
const sim = (s: AppState) => simulateSpeaker(s, { file: () => null });

function demoTwoWay(): AppState {
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, drv("sb-acoustics/sb29rdac-c000-4"), "none", 1));
  if (typeof r === "string") throw new Error(r);
  const s = r.state;
  return setWaysXo(s, startingPatches(s, sim(s)));
}

test("demo 2-way: the LR4 starting point with both ways normal dips; the flatter polarity inverts the tweeter and the dip goes", () => {
  const s = demoTwoWay();
  const r = sim(s);
  const base = s.speaker.ways.map((w) => w.invert === true);
  assert.deepEqual(base, [false, false]);
  assert.ok(r.dips.some((d) => d.db < -10), `dips ${JSON.stringify(r.dips)}`);
  const pick = flatterPolarity(r, base, [true, false]);
  assert.deepEqual(pick, [false, true]);
  const after = sim(setWaysXo(s, pick.map((invert) => ({ invert }))));
  assert.deepEqual(after.dips, [], `dips ${JSON.stringify(after.dips)}`);
});

test("a polarity that already sums flat is kept, and a fixed way is never flipped", () => {
  const s = setWaysXo(demoTwoWay(), [null, { invert: true }]);
  const r = sim(s);
  assert.deepEqual(flatterPolarity(r, [false, true], [true, false]), [false, true]);
  assert.deepEqual(flatterPolarity(r, [false, true], [true, true]), [false, true]);
});
