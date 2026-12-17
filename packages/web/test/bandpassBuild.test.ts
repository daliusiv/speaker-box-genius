import { test } from "node:test";
import assert from "node:assert/strict";
import { driverShape, shapeSections } from "@sbg/engine";
import { DEFAULT_STATE, newDesign, type AppState, type BandpassDesign } from "../src/state.ts";
import { bandpassBuildOf, bandpassClearances, bandpassOfBox, frontVolume } from "../src/bandpassBuild.ts";
import { boxCutSet } from "../src/preview3d.ts";
import { buildIssues } from "../src/checksBuild.ts";

// The default 12″ in a bandpass box: the calculator's box (the rear chamber) 40 × 50 × 45 cm, 18 mm walls.
const withBp = (patch: Partial<BandpassDesign> = {}, volume: Partial<AppState["volume"]> = {}): AppState => {
  const d = { ...(newDesign("bandpass", []) as BandpassDesign), id: "bp", name: "BP", order: "4" as const, vb_l: 60, frontVb_l: 30, ...patch };
  return { ...DEFAULT_STATE, designs: [d], volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: "bp", ...volume } };
};

test("only a box linked to a bandpass design is built as one", () => {
  assert.ok(bandpassOfBox(withBp()));
  assert.equal(bandpassOfBox(withBp({}, { shape: "cylinder" })), null);
  assert.equal(bandpassOfBox({ ...withBp(), volume: { ...withBp().volume, link: "none" } }), null);
  assert.equal(bandpassBuildOf(DEFAULT_STATE), null);
});

test("the cut list: the calculator's box below, the divider with the driver, the front chamber sized for its volume", () => {
  const s = withBp();
  const b = bandpassBuildOf(s, null)!;
  assert.equal(b.dividerTop, 500);
  assert.ok(b.outside.height > 500 + 18);
  assert.ok(Math.abs(b.frontNet_l - 30) < 0.2, `front ${b.frontNet_l}`);
  assert.ok(b.cut.panels.some((p) => p.name === "Divider"));
  const drv = b.cut.holes.find((h) => h.name === "Driver cutout")!;
  assert.match(drv.where, /^Divider/);
  assert.equal(drv.qty, s.drivers);
  // The 4th-order front chamber's port is on the front, in the front chamber.
  assert.ok(b.cut.holes.some((h) => h.where === "Front, into the front chamber"));
});

test("passive radiators in the front chamber, a parallel 6th order's rear port below the divider", () => {
  const s = withBp({ order: "6p", frontOpening: "pr", rearOpening: "port" });
  const b = bandpassBuildOf(s, null)!;
  const pr = b.cut.holes.find((h) => /^Passive/.test(h.name))!;
  assert.equal(pr.where, "Front, into the front chamber");
  assert.ok(b.cut.holes.some((h) => /^Port/.test(h.name) && h.where === "Front, into the rear chamber"));
});

test("what the driver puts in front of the divider: the flange as a disc", () => {
  const shape = driverShape({ physical: { cutout_mm: 282, depth_mm: 140, frame_od_mm: 310, flange_mm: 10 } });
  const secs = shapeSections(shape, { baffle_mm: 18 });
  const disc = Math.PI * 155 * 155 * 10;
  assert.ok(Math.abs(frontVolume(secs) - disc) / disc < 0.01, `${frontVolume(secs)} vs ${disc}`);
  assert.equal(frontVolume(shapeSections(shape, { rear: true, baffle_mm: 18 })), 0);
});

test("3D: the divider with a driver hole facing up into the front chamber", () => {
  const { set } = boxCutSet(withBp());
  const div = set.panels.find((p) => p.id === "bandpass-divider")!;
  assert.ok(div);
  assert.deepEqual(div.holes!.filter((h) => h.kind === "driver").map((h) => h.normal), [[0, 1, 0]]);
  assert.ok(!set.panels.find((p) => p.id === "baffle")!.holes?.some((h) => h.kind === "driver"));
});

test("clearance: a shallow rear chamber under a deep driver is a Checks issue about its floor", () => {
  const shallow = withBp({}, { height_cm: 14, driverDepth_mm: 140 });
  const c = bandpassClearances(shallow, null);
  assert.equal(c.length, 1);
  assert.equal(c[0]!.behind, "floor");
  const issue = buildIssues(shallow, [], [], c).find((i) => i.kind === "driver_clearance");
  assert.match(issue!.detail, /rear chamber's floor|rear chamber\) taller/);
  assert.equal(bandpassClearances(withBp(), null).length, 0);
});
