// #1301 item 1: the 5-way from the 8 Dec smoke test (SB23NRXS45-8, a second one, 18 Sound 8CX401F
// sub, SB29 tweeter, Purifi PTT5.25X04 mid), added one way at a time as Add a way does: the cabinet
// size it picks fits every box (no main space bigger than its box) and every driver's depth.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWayStep } from "../src/addWayStep.ts";
import { cabinetStep, leastForNewWay, setSpeakerVb } from "../src/cabinet.ts";
import { cabinetIssues } from "../src/checksBuild.ts";
import { clearances } from "../src/frames.ts";
import { chambersOf } from "../src/chamber.ts";
import { cachedMechanics, mountOf, shapeOfWay } from "../src/driverMechanics.ts";
import { cabinetPlan, mainSpaceOff } from "../src/sections.ts";
import { DEFAULT_STATE } from "../src/state.ts";
import { allWays, canonical, removeWay, speakerDesign, viewOf } from "../src/speaker.ts";
import { drv, smokeFiveWay } from "./smokeFiveWay.ts";

test("Add a way's cabinet holds every box at its volume: the main space is no bigger than its box", () => {
  const s = smokeFiveWay();
  const plan = cabinetPlan(s)!;
  for (const sp of plan.spaces) assert.ok(sp.shape !== "main" || mainSpaceOff(sp) === null, `${sp.way}: ${sp.net_l.toFixed(1)} L for a ${sp.vb_l} L box (cabinet ${JSON.stringify(plan.size)})`);
  for (const sp of plan.spaces) if (sp.shape === "section") assert.ok(sp.net_l >= sp.vb_l - 0.3, `section ${sp.way}: ${sp.net_l} L`);
});

test("Add a way's cabinet leaves room behind every driver's motor (its chamber deep enough)", () => {
  const s = canonical(smokeFiveWay());
  const t = s.volume.wall_mm;
  const chambers = chambersOf(s).filter((c) => c.host === 0 && c.outer.w > 0);
  const rows = allWays(s).map((view, i) => {
    const own = chambers.find((c) => c.way === i);
    return { way: i, shape: shapeOfWay(view, cachedMechanics(view.driverOrigin)), mount: mountOf(view, t), room_mm: own ? own.outer.d - t : s.volume.depth_cm * 10 - 2 * t, behind: own ? ("chamber" as const) : ("back" as const) };
  });
  assert.deepEqual(clearances(rows), []);
});

/** The 5-way without its mid in a narrow cabinet (27.1 cm, as wide as its drivers need): a mid's box has to be deep there. */
function narrowFour() {
  const five = canonical(smokeFiveWay());
  const four = removeWay(five, five.speaker.ways.findIndex((w) => w.role === "mid"));
  return cabinetStep({ ...four, volume: { ...four.volume, width_cm: 27.1 } });
}
const MID = { role: "mid", id: "purifi/ptt5-25x04-naa-05", box: "sealed", drivers: 1 } as const;

test("Add a way gives a new box the least its space in the cabinet can be, when that's more than its driver's size (#1311)", () => {
  const r = addWayStep(narrowFour(), MID, drv(MID.id));
  assert.ok(typeof r !== "string");
  const s = cabinetStep(r.state);
  const mid = canonical(s).speaker.ways.findIndex((w) => w.role === "mid");
  const least = leastForNewWay(s, mid);
  assert.ok(least, "the Purifi mid's 2.1 L box can't be built behind it");
  assert.ok(Math.abs(least.vb_l - 2.1) < 0.05 && least.least_l > least.vb_l, JSON.stringify(least));
  const bumped = cabinetStep(setSpeakerVb(s, mid, least.least_l));
  assert.equal(leastForNewWay(bumped, mid), null);
  // The mid's only: in this lower cabinet (#1692) the second woofer's section comes out over its box, and Checks says so.
  assert.deepEqual(cabinetIssues(bumped).filter((i) => i.kind === "section_small" && /mid/.test(i.title)).map((i) => i.title), []);
});

test("addWayStep: the Purifi mid's box comes back raised to its least, beside the project with the way as picked (#1311)", () => {
  const four = narrowFour();
  const r = addWayStep(four, MID, drv(MID.id));
  assert.ok(typeof r !== "string" && r.least);
  const vb = (s: typeof four) => {
    const v = viewOf(canonical(s), r.index);
    const d = speakerDesign(v, canonical(s).speaker.ways[r.index]!.inSpeaker)!;
    return "vb_l" in d ? d.vb_l : 0;
  };
  assert.equal(vb(r.state), r.least.vb_l);
  assert.equal(vb(r.least.state), r.least.least_l);
  // The toast names two sizes that read differently.
  assert.notEqual(r.least.least_l.toFixed(1), r.least.vb_l.toFixed(1));
  assert.equal(leastForNewWay(cabinetStep(r.least.state), r.index), null);
});

// Raising a box sizes the cabinet again, deeper: the first least isn't always enough.
for (const id of ["dayton-audio/e150mr-4", "dayton-audio/nd140-4", "monacor/sp-60-4ohm"])
  test(`addWayStep: ${id}'s raised box can be built, and 0.1 L less can't (#1311)`, () => {
    const r = addWayStep(DEFAULT_STATE, { role: "mid", id, box: "sealed", drivers: 1 }, drv(id));
    assert.ok(typeof r !== "string" && r.least);
    const { least_l, state } = r.least;
    const end = cabinetStep(state);
    assert.equal(leastForNewWay(end, r.index), null);
    assert.deepEqual(cabinetIssues(end).filter((i) => i.kind === "section_small").map((i) => i.title), []);
    const less = cabinetStep(setSpeakerVb(cabinetStep(r.state), r.index, least_l - 0.1));
    assert.ok(leastForNewWay(less, r.index), `${(least_l - 0.1).toFixed(1)} L can be built too`);
  });
