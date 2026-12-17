import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE } from "../src/state.ts";
import { shapeOfWay, shapeText } from "../src/driverMechanics.ts";
import { withDrivers } from "../src/driver3d.ts";
import { meshForState } from "../src/preview3d.ts";

const EX10 = { cutout_mm: 232, depth_mm: 135, frame_od_mm: 260, flange_mm: 8, magnet_od_mm: 156, magnet_h_mm: 62 };

test("a way's driver: database sizes, the Build sheet's cutout and depth on top, the rest estimated", () => {
  const db = shapeOfWay({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 0, driverDepth_mm: 0 } }, { physical: EX10 });
  assert.deepEqual(db.estimated, []);
  assert.equal(shapeText(db), "frame ⌀ 260 mm, flange 8 mm, 135 mm deep, magnet ⌀ 156 × 62 mm");
  const typed = shapeOfWay({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 240, driverDepth_mm: 150 } }, { physical: EX10 });
  assert.deepEqual(typed.cutout, { d: 240 });
  assert.equal(typed.depth, 150);
  const none = shapeOfWay({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 0, driverDepth_mm: 0 } }, null);
  assert.ok(none.estimated.includes("frame") && none.estimated.includes("magnet"));
  assert.match(shapeText(none), /^frame about ⌀ \d+ mm, flange about [\d.]+ mm, about \d+ mm deep, magnet about ⌀ \d+ × \d+ mm$/);
});

test("3D: every driver hole gets a driver (frame, basket, magnet, cone ring)", () => {
  const s = { ...DEFAULT_STATE, drivers: 2 };
  const mesh = meshForState(s);
  const holes = mesh.parts.flatMap((p) => p.holes).filter((h) => h.kind === "driver").length;
  assert.ok(holes >= 1);
  const out = withDrivers(mesh, s, new Map());
  const added = out.parts.slice(mesh.parts.length);
  assert.equal(added.length, holes * 4);
  assert.equal(added.filter((p) => p.role === "cone").length, holes);
  for (const p of added) assert.ok(p.convex && p.faces.length > 4);
});

test("frames: two ways' frames that touch, and a frame past the front's edge", async () => {
  const { frameClashes } = await import("../src/frames.ts");
  const { buildIssues } = await import("../src/checksBuild.ts");
  const view = { ...DEFAULT_STATE, driverOrigin: "x" };
  const mech = new Map([["x", { physical: EX10 }]]);
  const at = (x_cm: number, y_cm: number) => ({ placement: { x_cm, y_cm, spacing_cm: 0 }, drivers: 1 });
  // A 26 cm frame in the middle of a 30 × 40 cm front fits.
  assert.deepEqual(frameClashes([at(15, 20)], [view], 30, 40, mech), []);
  // On a 24 cm front it runs past the sides.
  const past = frameClashes([at(12, 20)], [view], 24, 40, mech);
  assert.equal(past.length, 1);
  assert.ok(past[0]!.edge === "left" || past[0]!.edge === "right");
  assert.equal(past[0]!.by_cm, 1);
  // Two ways 20 cm apart: 26 cm frames overlap by 6 cm.
  const two = frameClashes([at(15, 15), at(15, 35)], [view, view], 30, 60, mech);
  assert.deepEqual(two, [{ way: 0, other: 1, by_cm: 6 }]);
  const issues = buildIssues(view, [], past);
  const f = issues.filter((i) => i.kind === "frame_overlap");
  assert.equal(f.length, 1);
  assert.match(f[0]!.title, /frame past the front's edge/);
  // Already a cutout off the front: one issue, not two.
  assert.equal(buildIssues(view, [{ way: 0, edge: "left", by_cm: 1 }], past).filter((i) => i.kind === "frame_overlap").length, 0);
});

test("mount and flush: kept in links only when set; older links read as front, surface mounted", async () => {
  const { encodeState, decodeState } = await import("../src/state.ts");
  const plain = decodeState(encodeState(DEFAULT_STATE))!;
  assert.equal(plain.volume.driverMount, undefined);
  assert.equal(plain.volume.driverFlush, undefined);
  const rear = decodeState(encodeState({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverMount: "rear" } }))!;
  assert.equal(rear.volume.driverMount, "rear");
  const flush = decodeState(encodeState({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverFlush: true } }))!;
  assert.equal(flush.volume.driverFlush, true);
  // Rear mounted can't also be flush.
  const both = decodeState(encodeState({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverMount: "rear", driverFlush: true } }))!;
  assert.equal(both.volume.driverFlush, undefined);
});

test("clearance: the motor's room behind it, 10 mm or 25 mm with a vented pole", async () => {
  const { clearances } = await import("../src/frames.ts");
  const { buildIssues } = await import("../src/checksBuild.ts");
  const { driverShape } = await import("@sbg/engine");
  const shape = driverShape({ physical: EX10 });
  const vented = driverShape({ physical: { ...EX10, vented_pole: true } });
  const row = (s: typeof shape, room_mm: number, mount = { baffle_mm: 18 }) => ({ way: 0, shape: s, mount, room_mm, behind: "back" as const });
  // 135 mm deep through an 18 mm front reaches 117 mm in: 130 mm leaves 13 mm.
  assert.deepEqual(clearances([row(shape, 130)]), []);
  assert.deepEqual(clearances([row(vented, 130)]), [{ way: 0, gap_mm: 13, need_mm: 25, behind: "back", vented: true }]);
  // Flush: 8 mm further in.
  assert.deepEqual(clearances([row(shape, 130, { baffle_mm: 18, flush: true } as never)]), [{ way: 0, gap_mm: 5, need_mm: 10, behind: "back", vented: false }]);
  const deeper = clearances([row(shape, 100)]);
  assert.equal(deeper[0]!.gap_mm, -17);
  const issues = buildIssues(DEFAULT_STATE, [], [], deeper).filter((i) => i.kind === "driver_clearance");
  assert.equal(issues.length, 1);
  assert.equal(issues[0]!.tone, "over");
  assert.match(issues[0]!.title, /deeper than the space behind it/);
});
