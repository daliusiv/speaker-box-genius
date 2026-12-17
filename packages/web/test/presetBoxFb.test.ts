// #1254 T-033: a box preset's row shows the tuning the box gets once applied, not the alignment's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { driverFromRecord } from "../src/library.ts";
import { DEFAULT_STATE, type AppState, type DesignState, type PrDesign, type VentedDesign } from "../src/state.ts";
import { airOf, alignmentDriver, endCorrectionOf, runDesigns, solveDriver } from "../src/sim.ts";
import { presetBoxFb, prTuning, ventedAlignmentFor, ventedPresetPatch } from "../src/presets.ts";

const id = "sb-acoustics/sb26sfcl38-8";
const s = withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
const air = airOf(s);
const ec = endCorrectionOf(s);
const qb3 = ventedAlignmentFor(alignmentDriver(solveDriver(s), s)!, 1)!;
const fbOf = (st: AppState, d: DesignState) => {
  const next = { ...st, designs: st.designs.map((x) => (x.id === d.id ? d : x)) };
  return runDesigns(next, solveDriver(next)).find((x) => x.design.id === d.id)!.result.summary.fb!;
};

test("ported: the QB3 row's Fb is the one the box gets (Vb and port length rounded)", () => {
  const v = s.designs.find((d) => d.kind === "vented") as VentedDesign;
  const d = { ...v, ...ventedPresetPatch(v, qb3, 1, air, null, undefined, ec).patch! };
  const box = fbOf(s, d);
  assert.notEqual(qb3.fb.toFixed(1), box.toFixed(1), "this driver's QB3 is a case where rounding moves the tuning");
  assert.equal(presetBoxFb(d, 1, air, ec)!.toFixed(1), box.toFixed(1));
});

test("passive radiator: the row's Fb is the one the box gets (added mass rounded to 1 g)", () => {
  const pr = s.designs.find((d) => d.kind === "pr") as PrDesign;
  const vb_l = Math.round(qb3.vb_l * 10) / 10;
  const d: PrDesign = { ...pr, vb_l, addedMass_g: Math.round(prTuning(pr, qb3.vb_l, air).massFor(qb3.fb, qb3.vb_l)) };
  assert.equal(presetBoxFb(d, 1, air, ec)!.toFixed(2), fbOf(s, d).toFixed(2));
});
