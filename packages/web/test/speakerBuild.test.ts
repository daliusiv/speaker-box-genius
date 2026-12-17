/**
 * One Build for the whole speaker (#659, state: #660): the sealed space below the woofer's box,
 * resizing the cabinet, and bringing older multi-way projects up to date.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ventedFb } from "@sbg/engine";
import { cabinetStep, changeExtraMode, resizeCabinet, type LastResize } from "../src/cabinet.ts";
import { boxForMultiWay, reshape, withShape } from "../src/cabinetLimits.ts";
import { offCabinetWays } from "../src/chamber.ts";
import { lowestOnFront_cm } from "../src/chamber.ts";
import { airOf, endCorrectionOf, linkVolume, portOf, vbOf, volumeFor } from "../src/sim.ts";
import { addWay, belowCm, canonical, boxVolumeOf, migrateSpeaker, newWay, partsFromPassive, setBelow, viewOf, wayHasBox } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, decodeStateAny, encodeState, encodeStateShort, newDesign, type AppState } from "../src/state.ts";

/** Woofer (the example driver, its ported box linked to the cabinet) + a mid + a tweeter. */
function threeWay(): AppState {
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const base: AppState = { ...DEFAULT_STATE, volume: linkVolume(DEFAULT_STATE, vented.id) };
  let r = addWay(base, "mid", newWay({ designs: [{ ...newDesign("sealed", []), vb_l: 3 }] }));
  assert.ok(typeof r !== "string");
  r = addWay(r.state, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}
const wooferNet = (s: AppState) => {
  const v = viewOf(s, 0);
  return volumeFor(v, v.designs.find((d) => d.id === v.volume.link)).net_l;
};

test("the sealed space below: the woofer's box is the part above the divider; other ways' boxes are their own", () => {
  const s = setBelow(threeWay(), 20);
  assert.equal(belowCm(s), 20);
  const t = s.volume.wall_mm / 10;
  assert.equal(boxVolumeOf(viewOf(s, 0)).height_cm, s.volume.height_cm - 20 - t);
  const mid = viewOf(s, 1);
  assert.equal(boxVolumeOf(mid).height_cm, mid.volume.height_cm);
  assert.equal(belowCm(setBelow(s, 0)), 0);
  assert.equal(setBelow(s, 0).speaker!.cabinet, undefined);
});

test("the sealed space below travels with the link", async () => {
  const s = setBelow(threeWay(), 37.2);
  assert.equal(belowCm((await decodeStateAny(`#${await encodeStateShort(s)}`))!), 37.2);
  const back = decodeState(`#${encodeState(s)}`)!;
  assert.equal(belowCm(back), 37.2);
  assert.equal(decodeState(`#${encodeState(threeWay())}`)!.speaker!.cabinet, undefined);
});

test("a taller cabinet: a sealed space below keeps the woofer's volume (the default), the divider below the drivers", () => {
  // Woofer + a 1" tweeter: the drivers take the top 35 cm or so, room to spare below them.
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const r = addWay({ ...DEFAULT_STATE, volume: linkVolume(DEFAULT_STATE, vented.id) }, "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 7 }, designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  const s = r.state;
  const keep = wooferNet(s);
  const { state, note } = resizeCabinet(s, { height_cm: s.volume.height_cm * 2 }, "below");
  assert.ok(belowCm(state) > 0);
  assert.ok(Math.abs(wooferNet(state) - keep) < 0.05, `${wooferNet(state)} vs ${keep}`);
  assert.match(note!, /divider/);
  assert.ok(boxVolumeOf(viewOf(state, 0)).height_cm - state.volume.wall_mm / 10 >= lowestOnFront_cm(state) - 0.05);
});

test("a taller cabinet whose drivers fill the height: the divider stops at the drivers, and the note says the box grew", () => {
  // Three 10" drivers stacked: the divider can't come up far enough to keep the woofer's volume.
  const s = threeWay();
  const keep = wooferNet(s);
  const { state, note } = resizeCabinet(s, { height_cm: s.volume.height_cm * 2 }, "below");
  assert.ok(wooferNet(state) > keep + 1);
  assert.ok(boxVolumeOf(viewOf(state, 0)).height_cm - state.volume.wall_mm / 10 >= lowestOnFront_cm(state) - 0.05);
  assert.match(note!, /can't go above the drivers/);
});

test("a cabinet shrunk to no woofer box, then grown: no divider round an empty box", () => {
  const s = threeWay();
  const tiny = resizeCabinet(s, { height_cm: 4 }, "below").state;
  assert.ok(!(wooferNet(tiny) > 0.1), `${wooferNet(tiny)}`);
  const { state, note } = resizeCabinet(tiny, { height_cm: 70 }, "below");
  assert.equal(belowCm(state), 0);
  assert.equal(note, null);
  assert.ok(wooferNet(state) > 10);
});

test("a taller cabinet: thinner keeps the volume by its depth; bigger re-cuts the port to keep the tuning", () => {
  const s = threeWay();
  const keep = wooferNet(s);
  const thin = resizeCabinet(s, { height_cm: s.volume.height_cm * 1.5 }, "thin").state;
  assert.equal(belowCm(thin), 0);
  assert.ok(thin.volume.depth_cm < s.volume.depth_cm);
  assert.ok(Math.abs(wooferNet(thin) - keep) < 0.1);

  const host = viewOf(s, 0);
  const d = host.designs.find((x) => x.id === host.volume.link)!;
  assert.equal(d.kind, "vented");
  if (d.kind !== "vented") return;
  const fb0 = ventedFb(vbOf(host, d), portOf(d), d.count, endCorrectionOf(host), airOf(host));
  const big = resizeCabinet(s, { height_cm: s.volume.height_cm * 1.3 }, "bigger").state;
  const h2 = viewOf(big, 0);
  const d2 = h2.designs.find((x) => x.id === d.id)!;
  assert.ok(wooferNet(big) > keep + 1);
  if (d2.kind !== "vented") return;
  assert.ok(d2.length_cm < d.length_cm, "a bigger box needs a shorter port for the same tuning");
  const fb1 = ventedFb(vbOf(h2, d2), portOf(d2), d2.count, endCorrectionOf(h2), airOf(h2));
  assert.ok(Math.abs(fb1 - fb0) < 0.2, `${fb1} vs ${fb0}`);
});

test("old multi-way projects: a way's own passive parts join its crossover; the baffle is the cabinet's front again", () => {
  const s = threeWay();
  // An old link: its passive parts lived outside the speaker (no longer in AppState).
  const old: AppState & { passive: { on: boolean; branches: Record<string, number>[] } } = {
    ...s,
    baffle: { ...s.baffle, fromBox: false, width_cm: 30, height_cm: 95, depth_cm: 30 },
    passive: { on: true, branches: [{ l_mH: 2.2, r: 0.5 }, { c_uF: 22 }, {}, {}] },
  };
  // A box's front is the baffle again.
  const m = migrateSpeaker(old);
  assert.equal(m.baffle.fromBox, true);
  assert.equal(m.baffle.depth_cm, undefined);
  // Links fold the way's own passive filter into its crossover, after what it had; one that's off isn't moved.
  const back = decodeState(`#${encodeState(old)}`)!;
  assert.deepEqual(back.speaker.ways[0]!.network.slice(-2), [
    { pos: "series", kind: "L", L: 2.2, rL: 0.5 },
    { pos: "shunt", kind: "C", C: 22 },
  ]);
  assert.equal(back.speaker.ways[0]!.network.length, s.speaker.ways[0]!.network.length + 2);
  const off = decodeState(`#${encodeState({ ...old, passive: { on: false, branches: old.passive.branches } } as AppState)}`)!;
  assert.deepEqual(off.speaker.ways[0]!.network, s.speaker.ways[0]!.network);
});

test("passive branches as crossover parts", () => {
  assert.deepEqual(partsFromPassive([{ r: 4 }, { r: 8, c_uF: 10 }, { l_mH: 1, c_uF: 5, join: "parallel" }, { r: 2, c_uF: 3, join: "parallel" }]), [
    { pos: "series", kind: "R", R: 4 },
    { pos: "shunt", kind: "RC", R: 8, C: 10 },
    { pos: "series", kind: "RLCp", R: 0, L: 1, rL: 0, C: 5 },
    { pos: "shunt", kind: "RCp", R: 2, C: 3 },
  ]);
});

test("the sealed space below adds the divider to the cut list", async () => {
  const { cabinetFront } = await import("../src/chamber.ts");
  const s = setBelow(threeWay(), 30);
  const panels = cabinetFront(viewOf(s, 0)).panels;
  const div = panels.find((p) => p.name.startsWith("Divider"));
  assert.ok(div, panels.map((p) => p.name).join(", "));
  const t = s.volume.wall_mm;
  assert.equal(div.a, Math.max(s.volume.width_cm * 10 - 2 * t, s.volume.depth_cm * 10 - 2 * t));
  assert.equal(cabinetFront(viewOf(threeWay(), 0)).panels.some((p) => p.name.startsWith("Divider")), false);
});

test("a way has Boxes only when it has a box: a dome tweeter on the front has Driver only", () => {
  const dome = { ...DEFAULT_STATE, designs: [{ ...newDesign("ib", []), name: "No box" }] };
  assert.equal(wayHasBox(dome), false);
  assert.equal(wayHasBox({ ...dome, designs: [...dome.designs, newDesign("sealed", dome.designs)] }), true);
  assert.equal(wayHasBox(DEFAULT_STATE), true);
});

test("3D: the divider closes the woofer's box, a sealed space below it", async () => {
  const { meshForState } = await import("../src/preview3d.ts");
  const s = setBelow(threeWay(), 15);
  const d = meshForState(s).parts.find((p) => p.name.startsWith("Divider"));
  assert.ok(d);
  const t = s.volume.wall_mm;
  const ys = d.faces.flatMap((f) => f.v.map((q) => q[1]));
  // Its bottom face is the top of the sealed space: 15 cm above the bottom wall.
  assert.ok(Math.abs(Math.min(...ys) - (t + 150)) < 1e-6);
  assert.equal(meshForState(setBelow(s, 0)).parts.some((p) => p.name.startsWith("Divider")), false);
});

test("a new 'When the size changes' choice applies at once: it redoes the last resize, or re-fits the cabinet as it is", () => {
  // Woofer + a 1" tweeter: room below the drivers for a divider.
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const two = addWay({ ...DEFAULT_STATE, volume: linkVolume(DEFAULT_STATE, vented.id) }, "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 7 }, designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof two !== "string");
  const s = two.state;
  const keep = wooferNet(s);
  const patch = { height_cm: s.volume.height_cm * 2 };
  const r = resizeCabinet(s, patch, "below");
  let last: LastResize = { before: s, patch, after: r.state };
  assert.ok(belowCm(r.state) > 0);

  // Flip to thinner: the same resize, redone with the new choice (no divider, a shallower cabinet).
  const thin = changeExtraMode(r.state, last, "thin");
  assert.equal(belowCm(thin.state), 0);
  assert.equal(thin.state.volume.height_cm, patch.height_cm);
  assert.ok(thin.state.volume.depth_cm < s.volume.depth_cm);
  assert.ok(Math.abs(wooferNet(thin.state) - keep) < 0.1);

  // And bigger: from the same start, so the woofer's box grows instead of keeping its depth.
  last = thin.last;
  const big = changeExtraMode(thin.state, last, "bigger");
  assert.equal(big.state.volume.depth_cm, s.volume.depth_cm);
  assert.ok(wooferNet(big.state) > keep + 1);

  // Back to the sealed space: the divider again, the woofer's volume kept.
  const below = changeExtraMode(big.state, big.last, "below");
  assert.ok(belowCm(below.state) > 0);
  assert.ok(Math.abs(wooferNet(below.state) - keep) < 0.1);

  // Something else changed since: the choice re-fits the cabinet as it is now.
  const edited = setBelow(r.state, belowCm(r.state));
  const refit = changeExtraMode(edited, last, "thin");
  assert.equal(belowCm(refit.state), 0);
  assert.equal(refit.state.volume.height_cm, patch.height_cm);
  assert.ok(Math.abs(wooferNet(refit.state) - wooferNet(edited)) < 0.1);
});

test("a slim box turned into a car wedge gets a top shallower than its bottom (it couldn't be built)", () => {
  const v = { ...threeWay().volume, depth_cm: 20.1, topDepth_cm: 25.9 };
  const w = withShape(v, "wedge");
  assert.equal(w.shape, "wedge");
  assert.equal(w.topDepth_cm, 13.4);
  // A wedge's own top depth stays when it already slopes the right way; other shapes are untouched.
  assert.equal(withShape({ ...v, topDepth_cm: 12 }, "wedge").topDepth_cm, 12);
  assert.equal(withShape(v, "cylinder").topDepth_cm, 25.9);
});

test("a dome with no box on a car wedge: left off the cabinet as unplaced, not as its own box", () => {
  const s = threeWay();
  const box = offCabinetWays(s);
  assert.deepEqual([...box.own], [1], "the mid's own box");
  assert.deepEqual([...box.unplaced], []);
  const wedge = offCabinetWays({ ...s, volume: withShape(s.volume, "wedge") });
  assert.deepEqual([...wedge.own], [1]);
  assert.deepEqual([...wedge.unplaced], [2], "the tweeter (no box)");
});

test("#1251 T-067: a new cabinet shape keeps the woofer's box volume and resizes the outside", () => {
  let s = cabinetStep(threeWay());
  const keep = wooferNet(s);
  for (const shape of ["wedge", "cylinder", "sphere", "frustum", "box"] as const) {
    const view = viewOf(s, 0);
    const before = view.volume;
    s = cabinetStep(canonical({ ...view, volume: reshape(view, shape) }));
    assert.equal(s.volume.shape, shape);
    // Within the 0.1 cm the outside is rounded to.
    assert.ok(Math.abs(wooferNet(s) - keep) < keep * 0.01, `${shape}: ${wooferNet(s)} L vs ${keep} L`);
    assert.notDeepEqual(s.volume, { ...before, shape }, `${shape}: the outside is resized`);
  }
});

test("#1493: a speaker of two or more ways is built as a box, holding the woofer's net volume; one way keeps its shape", () => {
  const s = cabinetStep(threeWay());
  const keep = wooferNet(s);
  for (const shape of ["wedge", "cylinder", "sphere", "frustum"] as const) {
    const shaped = canonical({ ...s, volume: reshape(s, shape) });
    const boxed = cabinetStep(boxForMultiWay(shaped));
    assert.equal(boxed.volume.shape, "box", shape);
    assert.ok(Math.abs(wooferNet(boxed) - keep) < keep * 0.02, `${shape}: ${wooferNet(boxed)} L vs ${keep} L`);
  }
  const one = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "sphere" as const } };
  assert.equal(boxForMultiWay(one), one);
  assert.equal(boxForMultiWay(s), s);
});
