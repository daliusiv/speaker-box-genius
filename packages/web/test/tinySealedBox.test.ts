import { test } from "node:test";
import assert from "node:assert/strict";
import { setSpeakerVb } from "../src/cabinet.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { roundVb_l, sizeAllWith } from "../src/presets.ts";
import { runDesigns, solveDriver } from "../src/sim.ts";
import { viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { fmtVb } from "../src/units.ts";
import { boxSummary } from "../src/wayStyle.ts";
import { driverById } from "./appMatrix/drivers.ts";

test("a box volume is set to 0.1 L, and never rounds to 0 (#1799)", () => {
  assert.equal(roundVb_l(12.34), 12.3);
  assert.equal(roundVb_l(0.26), 0.3);
  // Under 0.1 L nothing is rounded up: 0.05 L stays, as 0.04 L does (#1809).
  assert.equal(roundVb_l(0.05), 0.05);
  assert.equal(roundVb_l(0.0962), 0.096);
  assert.equal(roundVb_l(0.1), 0.1);
  assert.equal(roundVb_l(0.0361), 0.036);
  assert.equal(roundVb_l(0), 0);
});

test("a very small driver's new sealed box has a volume and a simulation (#1799)", () => {
  for (const id of ["dayton-audio/ce4249n-4", "sb-acoustics/sb36wbac21-4"]) {
    const s: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, driverById(id), "sealed", 1) };
    const box = s.designs[0]!;
    assert.ok(box.kind === "sealed" && box.vb_l > 0 && box.vb_l < 0.05, `${id}: ${JSON.stringify(box)}`);
    const q = runDesigns(s, solveDriver(s)).find((d) => !d.compare)!.result.summary.qtc!;
    // The preset asks for Qtc 0.707; two significant digits keep it close.
    assert.ok(Math.abs(q - 0.707) < 0.02, `${id}: Qtc ${q}`);
    // The same volume typed on System's way card stays.
    const typed = viewOf(setSpeakerVb(s, 0, 0.04), 0).designs[0]!;
    assert.ok(typed.kind === "sealed" && typed.vb_l === 0.04);
    const more = viewOf(setSpeakerVb(s, 0, 0.05), 0).designs[0]!;
    assert.ok(more.kind === "sealed" && more.vb_l === 0.05, "0.05 L stays too (#1809)");
  }
});

test("the box volume readouts show a tiny box's volume, not 0 (#1799)", () => {
  assert.equal(fmtVb(40, "metric"), "40.0 L");
  assert.equal(fmtVb(0.26, "metric", 1), "0.3 L");
  assert.equal(fmtVb(0.04, "metric"), "0.04 L");
  assert.equal(fmtVb(40, "imperial"), "1.41 ft³");
  assert.equal(fmtVb(0.04, "imperial"), "0.0014 ft³");
  assert.equal(fmtVb(0, "metric"), "0.0 L");
  assert.equal(fmtVb(0.06, "metric"), "0.06 L");
  // About 0.1 L and less, in cubic feet too (#1809); a bigger small box reads as before.
  assert.equal(fmtVb(0.1, "metric"), "0.1 L");
  assert.equal(fmtVb(0.1, "imperial"), "0.0035 ft³");
  assert.equal(fmtVb(0.14, "imperial"), "0.0049 ft³");
  assert.equal(fmtVb(0.15, "imperial"), "0.01 ft³");
  assert.equal(fmtVb(1, "imperial", 1), "0.0 ft³");
  const s: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, driverById("dayton-audio/ce4249n-4"), "sealed", 1) };
  assert.equal(boxSummary(s), "Sealed 0.04 L");
});

test("Size all's report names a tiny box's volume, not 0 L (#1809)", () => {
  const tiny: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, driverById("dayton-audio/ce4249n-4"), "sealed", 1) };
  const s: AppState = { ...tiny, designs: [newDesign("vented", [])] };
  const { skipped } = sizeAllWith(s, { sealed: "", vented: { name: "QB3", vb_l: 0.04, fb: 20 } });
  assert.deepEqual(skipped, ["Ported: no port fits 0.04 L tuned to 20 Hz"]);
});
