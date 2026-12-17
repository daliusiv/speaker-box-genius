import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type VentedDesign } from "../src/state.ts";
import { airOf, endCorrectionOf, portOf, portRoom_cm } from "../src/sim.ts";
import { ventedFb } from "@sbg/engine";
import { minPortLength } from "../src/keepTuning.ts";
import { bestVentedPort, ventedPresetPatch } from "../src/presets.ts";

const s = DEFAULT_STATE;
const air = airOf(s);
const vented = s.designs.find((d) => d.kind === "vented") as VentedDesign;
const pick = (d: VentedDesign, vb: number, fb: number) => bestVentedPort(s, d, vb, fb);

test("a preset keeps the port's size when its new length fits the box", () => {
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 5, count: 1, flare_cm: 0 };
  const out = ventedPresetPatch(v, { name: "QB3", vb_l: 60, fb: 35 }, 1, air, null, pick);
  assert.equal(out.msg, "");
  assert.ok(out.patch && out.patch.diameter_cm === undefined && out.patch.length_cm! > 0);
  assert.ok(out.patch.length_cm! <= portRoom_cm(60, 5));
  assert.equal(out.patch.vb_l, 60);
  assert.equal(out.patch.targetFb, 35);
});

test("a port that would be too long for the preset's box is swapped for one that fits", () => {
  // A 15 cm tube tuning 20 L to 30 Hz needs far more than the ~12 cm a 20 L box has room for.
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 15, count: 1, flare_cm: 0 };
  const out = ventedPresetPatch(v, { name: "QB3", vb_l: 20, fb: 30 }, 1, air, null, pick);
  assert.match(out.msg, /would be too long to fit, so it's now /);
  const p = { ...v, ...out.patch } as VentedDesign;
  const clearance = p.shape === "round" ? p.diameter_cm : p.slotHeight_cm;
  assert.ok(p.length_cm <= portRoom_cm(20, clearance) + 0.05, `${p.shape} ${p.length_cm} cm`);
  assert.equal(p.targetFb, 30);
});

test("with no way to pick a port, the box is left alone and the reason given", () => {
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 15, count: 1, flare_cm: 0 };
  const out = ventedPresetPatch(v, { name: "QB3", vb_l: 20, fb: 30 }, 1, air, null);
  assert.equal(out.patch, null);
  assert.match(out.msg, /no simple port fits/);
});

test("stuffing: the box is built smaller than it acts", () => {
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 5, count: 1, flare_cm: 0 };
  assert.equal(ventedPresetPatch(v, { name: "QB3", vb_l: 60, fb: 35 }, 1.2, air, null).patch!.vb_l, 50);
});

test("a preset never cuts a flared port shorter than its two flares (#1287)", () => {
  // A 7.5 cm tube with 2 cm flares can't be cut below 4 cm; 100 L at 50 Hz would need 2.4 cm.
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 7.5, count: 1, flare_cm: 2 };
  const ec = endCorrectionOf(s);
  const out = ventedPresetPatch(v, { name: "QB3", vb_l: 100, fb: 50 }, 1, air, null, pick, ec);
  assert.match(out.msg, /is too small for that tuning, so it's now /);
  const p = { ...v, ...out.patch } as VentedDesign;
  assert.ok(p.length_cm >= minPortLength(p), `${p.length_cm} cm < ${minPortLength(p)} cm`);
  assert.ok(Math.abs(ventedFb(100, portOf(p), p.count, ec, air) - 50) < 1, "tunes where the preset says");
});

test("a preset cuts the port for the box's rounded Vb, so a small box tunes where it says (#1589)", () => {
  // 2.62 L at 100.7 Hz: the box becomes 2.6 L; a 3 cm tube cut for 2.62 L tuned it to ~101.35 Hz.
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 3, count: 1, flare_cm: 0 };
  const ec = endCorrectionOf(s);
  const out = ventedPresetPatch(v, { name: "QB3", vb_l: 2.62, fb: 100.7 }, 1, air, null, pick, ec);
  assert.equal(out.msg, "");
  const p = { ...v, ...out.patch } as VentedDesign;
  assert.equal(p.vb_l, 2.6);
  const fb = ventedFb(p.vb_l, portOf(p), p.count, ec, air);
  assert.ok(Math.abs(fb - 100.7) < 0.2, `tunes to ${fb.toFixed(2)} Hz`);
});

test("Size all boxes cuts the port for the box's rounded Vb too (#1468, from #1595 nit 1)", async () => {
  const { sizeAllWith } = await import("../src/presets.ts");
  // As above, through sizeAllWith: 2.62 L at 100.7 Hz, the box becomes 2.6 L.
  const v: VentedDesign = { ...vented, shape: "round", diameter_cm: 3, count: 1, flare_cm: 0 };
  const st = { ...s, designs: [v] };
  const out = sizeAllWith(st, { sealed: "not asked", vented: { vb_l: 2.62, fb: 100.7, name: "QB3" } });
  assert.deepEqual(out.skipped, []);
  const p = out.state.designs[0] as VentedDesign;
  assert.equal(p.vb_l, 2.6);
  const fb = ventedFb(p.vb_l, portOf(p), p.count, endCorrectionOf(out.state), airOf(out.state));
  assert.ok(Math.abs(fb - 100.7) < 0.2, `tunes to ${fb.toFixed(2)} Hz (${p.shape} ${p.diameter_cm} cm × ${p.length_cm} cm)`);
});
