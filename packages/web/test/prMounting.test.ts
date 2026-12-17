// Build's mounting per way and per passive-radiator group (#998, #999).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutList } from "@sbg/engine";
import { DEFAULT_STATE, decodeState, encodeState, type AppState, type PrDesign } from "../src/state.ts";
import { mountPatch, prCutoutOf, prGroupsOf, prMountOf, setPrMount, setWayVolume } from "../src/prMounting.ts";
import { holeItems, boxCutOf } from "../src/preview3d.ts";
import { shapeOfWay } from "../src/driverMechanics.ts";
import { addWay, newWay, viewOf } from "../src/speaker.ts";
import { setChamber } from "../src/cabinet.ts";
import { chambersOf } from "../src/chamber.ts";
import { newDesign } from "../src/state.ts";

/** The default PR box with a second, smaller group (mixed PRs). */
function mixed(): AppState {
  const designs = DEFAULT_STATE.designs.map((d) =>
    d.kind === "pr" ? ({ ...(d as PrDesign), count: 2, extra: [{ prName: "Small PR", count: 1, addedMass_g: 0, params: { ...(d as PrDesign).params, sd_cm2: 200 } }] } as PrDesign) : d,
  );
  const pr = designs.find((d) => d.kind === "pr")!;
  let s: AppState = { ...DEFAULT_STATE, designs };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 90, depth_cm: 40, wall_mm: 18, driverCutout_mm: 230, link: pr.id } };
}

test("PR groups: old links (no prs) read group 1's cutout from prCutout_mm; setPrMount keeps both and drops defaults", () => {
  const v0 = { ...DEFAULT_STATE.volume, prCutout_mm: 230 };
  assert.deepEqual(prMountOf(v0, 0), { cutout_mm: 230 });
  assert.deepEqual(prMountOf(v0, 1), { cutout_mm: 0 });
  // A cutout for group 1 alone: written to prCutout_mm, no prs (the link stays as it was).
  const a = setPrMount(DEFAULT_STATE.volume, 0, { cutout_mm: 250 });
  assert.equal(a.prCutout_mm, 250);
  assert.equal(a.prs, undefined);
  // Group 2 flush with a flange depth: prs carries it; group 1 mirrored.
  const b = setPrMount(a, 1, { cutout_mm: 180, flush: true, flange_mm: 6 });
  assert.deepEqual(b.prs, [{ cutout_mm: 250 }, { cutout_mm: 180, flush: true, flange_mm: 6 }]);
  // Rear mount drops flush; back to plain removes the entry and then prs.
  const c = setPrMount(b, 1, { mount: "rear" });
  assert.deepEqual(c.prs![1], { cutout_mm: 180, mount: "rear", flange_mm: 6 });
  const d = setPrMount(setPrMount(c, 1, { mount: undefined, flange_mm: undefined, cutout_mm: 0 }), 1, {});
  assert.equal(d.prs, undefined);
});

test("PR groups survive a share link; a link without them decodes as before", () => {
  const s = mixed();
  const v = setPrMount(setPrMount(s.volume, 0, { flush: true }), 1, { cutout_mm: 160, mount: "rear" });
  const back = decodeState(encodeState({ ...s, volume: { ...v, driverFlange_mm: 7 } }))!;
  assert.deepEqual(back.volume.prs, v.prs);
  assert.equal(back.volume.driverFlange_mm, 7);
  const plain = decodeState(encodeState(s))!;
  assert.equal(plain.volume.prs, undefined);
  assert.equal(plain.volume.driverFlange_mm, undefined);
  // Junk in a link is cleaned: negative sizes, flush with rear.
  const junk = decodeState(encodeState({ ...s, volume: { ...s.volume, prs: [{ cutout_mm: -3, mount: "rear", flush: true, flange_mm: -1 } as never], driverFlange_mm: -2 } }))!;
  assert.deepEqual(junk.volume.prs, [{ cutout_mm: 0, mount: "rear" }]);
  assert.equal(junk.volume.driverFlange_mm, undefined);
});

test("mixed PRs: each group is its own hole size in the 3D view's items and the cut list", () => {
  const s0 = mixed();
  const s = { ...s0, volume: setPrMount(s0.volume, 1, { cutout_mm: 160 }) };
  const groups = prGroupsOf(s.designs.find((d) => d.kind === "pr"));
  assert.deepEqual(groups.map((g) => g.count), [2, 1]);
  assert.equal(prCutoutOf(s.volume, 1, groups[1]!), 160);
  const prs = holeItems(s).others.filter((h) => h.kind === "pr");
  assert.deepEqual(prs.map((h) => [h.group, h.diameter]), [[0, prCutoutOf(s.volume, 0, groups[0]!)], [0, prCutoutOf(s.volume, 0, groups[0]!)], [1, 160]]);
  const cut = boxCutOf(s)!;
  const holes = cut.holes.filter((h) => /^passive/i.test(h.name));
  assert.deepEqual(holes.map((h) => [h.group, h.diameter, h.qty]).sort(), [[0, prs[0]!.diameter, 2], [1, 160, 1]].sort());
});

test("the cut list: PR groups are one hole each; without groups nothing changes", () => {
  const base = { width: 400, height: 900, depth: 400, wall: 18, drivers: { count: 1, cutout: 230 } };
  const one = cutList({ ...base, prs: { count: 2, cutout: 230 } });
  const same = cutList({ ...base, prs: { count: 2, cutout: 230, groups: [{ count: 2, cutout: 230 }] } });
  assert.deepEqual(same.holes.map((h) => ({ ...h, group: undefined })), one.holes.map((h) => ({ ...h, group: undefined })));
  const two = cutList({ ...base, prs: { count: 3, cutout: 230, groups: [{ count: 2, cutout: 230 }, { count: 1, cutout: 160 }] } });
  assert.deepEqual(two.holes.filter((h) => /^passive/i.test(h.name)).map((h) => [h.qty, h.diameter, h.group]), [[2, 230, 0], [1, 160, 1]]);
});

test("a typed flange depth replaces the estimate (#998)", () => {
  const s = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 230 } };
  const est = shapeOfWay(s, null);
  assert.ok(est.estimated.includes("flange"));
  const typed = shapeOfWay({ ...s, volume: { ...s.volume, driverFlange_mm: 9 } }, null);
  assert.equal(typed.flange, 9);
  assert.ok(!typed.estimated.includes("flange"));
});

test("mount per way: a rear-mounted mid takes its chamber's volume from its shape (G5, decision 8)", () => {
  let s: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 30, height_cm: 70, depth_cm: 35 } };
  const r = addWay(s, "mid", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 90 }, designs: [{ ...newDesign("sealed", []), id: "m", vb_l: 6 }], volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 120, driverDisp_l: 0.3 } }));
  if (typeof r === "string") throw new Error(r);
  const c = setChamber(r.state, 1, 0, "box");
  if (typeof c === "string") throw new Error(c);
  s = c;
  const before = chambersOf(s).find((x) => x.way === 1)!;
  const rear = setWayVolume(s, 1, mountPatch(viewOf(s, 1), null, "rear"));
  const mid = viewOf(rear, 1).volume;
  assert.equal(mid.driverMount, "rear");
  assert.notEqual(mid.driverDisp_l, 0.3);
  const after = chambersOf(rear).find((x) => x.way === 1)!;
  assert.notEqual(after.needs_l, before.needs_l);
  // The woofer's own volume is untouched.
  assert.equal(rear.volume.driverMount, undefined);
  // Back to the front: the displacement from the cutout and depth (or the data), not the rear one.
  const front = setWayVolume(rear, 1, mountPatch(viewOf(rear, 1), null, "front"));
  assert.equal(viewOf(front, 1).volume.driverMount, undefined);
});
