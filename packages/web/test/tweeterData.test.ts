/** Tweeter data (#C, plan-3way-shadow-fixes): the piston-model notice and the dome Le check. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWay, newWay, pistonOnly, setWayXo, unusualDomeLe } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign } from "../src/state.ts";

const tweeter = (sd: number) => newWay({ ts: { ...DEFAULT_STATE.ts, fs: 900, sd_cm2: sd }, designs: [{ ...newDesign("ib", []), name: "No box" }] });

test("a simulated dome with no FRD is a piston up top: the notice shows until a file is loaded", () => {
  const r = addWay(DEFAULT_STATE, "tweeter", tweeter(6.6));
  assert.ok(typeof r !== "string");
  const s = r.state;
  assert.equal(pistonOnly(s, 0), false); // the woofer
  assert.equal(pistonOnly(s, 1), true);
  const x = s.speaker!.ways[1]!;
  assert.equal(pistonOnly(setWayXo(s, 1, { source: { ...x.source, frd: "f1" } }), 1), false);
  assert.equal(pistonOnly(setWayXo(s, 1, { source: { ...x.source, kind: "datasheet" } }), 1), false);
});

test("a dome mid (under 15 cm²) counts too; a cone mid doesn't", () => {
  const dome = addWay(DEFAULT_STATE, "mid", tweeter(12));
  const cone = addWay(DEFAULT_STATE, "mid", tweeter(50));
  assert.ok(typeof dome !== "string" && typeof cone !== "string");
  assert.equal(pistonOnly(dome.state, 1), true);
  assert.equal(pistonOnly(cone.state, 1), false);
});

test("Le over 0.3 mH on a dome is flagged; on a woofer it's normal", () => {
  assert.equal(unusualDomeLe({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 6.6 }, le_mh: 1.58 }), true);
  assert.equal(unusualDomeLe({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 6.6 }, le_mh: 0.05 }), false);
  assert.equal(unusualDomeLe({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 330 }, le_mh: 1.58 }), false);
});
