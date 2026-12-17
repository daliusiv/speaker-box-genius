/**
 * Build tab bugs found by testing it by hand in Chrome (4 Dec 2026): a cabinet with no air left,
 * a divider above the drivers, a new way placed on a pinned one, off-centre holes, small cutouts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { maxBelowOf, resizeCabinet } from "../src/cabinet.ts";
import { lowestOnFront_cm } from "../src/chamber.ts";
import { buildIssues } from "../src/checksBuild.ts";
import { cutoutCells } from "../src/cutoutCells.ts";
import { placements } from "../src/placement.ts";
import { builtVbOf, linkVolume, MIN_BUILT_VB_L, volumeFor } from "../src/sim.ts";
import { addWay, allWays, belowCm, boxVolumeOf, newWay, setBelow, setWayXo, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";

/** The example woofer's ported box linked to the cabinet, one way. */
function oneWay(): AppState {
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  return { ...DEFAULT_STATE, volume: linkVolume(DEFAULT_STATE, vented.id) };
}

/** Woofer + a mid with its own sealed 3 L box (the mid's cone 50 cm²). */
function twoWay(): AppState {
  const r = addWay(oneWay(), "mid", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 50 }, designs: [{ ...newDesign("sealed", []), vb_l: 3 }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}

const linked = (s: AppState) => s.designs.find((d) => d.id === s.volume.link)!;

test("a cabinet whose parts take all its air: simulated with the least box, and Checks says so", () => {
  const s = oneWay();
  const full = { ...s, volume: { ...s.volume, other_l: 500 } };
  assert.ok(volumeFor(full, linked(full)).net_l <= 0);
  // Was the net volume itself (0 or less), which sent the charts into an endless loop: a blank app.
  assert.equal(builtVbOf(full, linked(full)), MIN_BUILT_VB_L);
  const issue = buildIssues(full).find((i) => i.kind === "box_no_room");
  assert.ok(issue, "no box_no_room issue");
  assert.equal(issue.tone, "over");
  assert.deepEqual(buildIssues(s).filter((i) => i.kind === "box_no_room"), []);
});

test("a divider above the drivers is an issue; resizing never puts it there", () => {
  const s = twoWay();
  const low = lowestOnFront_cm(s);
  assert.ok(low > 0);
  // A sealed space so tall the divider sits above the lowest driver.
  const t = s.volume.wall_mm / 10;
  const tooMuch = setBelow(s, s.volume.height_cm - 2 * t - low + 5);
  const issue = buildIssues(tooMuch).find((i) => i.kind === "driver_below_divider");
  assert.ok(issue, "no driver_below_divider issue");
  assert.equal(issue.tone, "over");
  assert.deepEqual(buildIssues(setBelow(s, 1)).filter((i) => i.kind === "driver_below_divider"), []);
  // Three times as tall, sealed space below: the divider stays at or below the drivers' lowest edge.
  const { state } = resizeCabinet(s, { height_cm: s.volume.height_cm * 3 }, "below");
  assert.ok(belowCm(state) > 0);
  assert.ok(belowCm(state) <= maxBelowOf(state) + 1e-9);
  assert.ok(boxVolumeOf(viewOf(state, 0)).height_cm - t >= lowestOnFront_cm(state) - 0.05);
  assert.deepEqual(buildIssues(state).filter((i) => i.kind === "driver_below_divider"), []);
});

test("a way placed by default steps round a way placed by hand", () => {
  const s0 = twoWay();
  const views = allWays(s0);
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  const front = { width_cm: s0.volume.width_cm, height_cm: s0.volume.height_cm };
  const free = placements(s0, sd, front);
  // Pin the woofer where the mid goes by default: the mid moves below it, clear of its frame.
  const s = setWayXo(s0, 0, { y_cm: free[1]!.y_cm });
  const [w, m] = placements(s, sd, front);
  assert.equal(w!.y_cm, free[1]!.y_cm);
  const wooferCut = s.volume.driverCutout_mm > 0 ? s.volume.driverCutout_mm / 10 : 23;
  assert.ok(m!.y_cm - w!.y_cm > wooferCut / 2, `mid at ${m!.y_cm}, woofer at ${w!.y_cm}`);
});

test("a hole off the middle of the front says how far from the left", () => {
  const c = {
    panels: [{ name: "Front (baffle)", qty: 1, a: 500, b: 400 }],
    holes: [
      { name: "Driver cutout", qty: 1, diameter: 230, where: "Front", wall: "front" as const, at: [{ x: 200, y: 150 }] },
      { name: "Port hole", qty: 1, diameter: 80, where: "Front", wall: "front" as const, at: [{ x: 120, y: 400 }] },
    ],
  };
  const mm = { len: (x: number) => String(Math.round(x)), unit: " mm" };
  const [centred, off] = cutoutCells(c, mm, { frontWidth: 400 }).cells[0]!;
  assert.equal(centred!.where, "centre 150 mm from the top");
  assert.equal(off!.where, "centre 400 mm from the top, 120 mm from the left");
  // Without the front's width the old wording stays.
  assert.equal(cutoutCells(c, mm).cells[0]![1]!.where, "centre 400 mm from the top");
});

test("a cutout smaller than the cone is something to check", () => {
  const s = oneWay();
  const small = { ...s, volume: { ...s.volume, driverCutout_mm: 50 } };
  const issue = buildIssues(small).find((i) => i.kind === "cutout_small");
  assert.ok(issue, "no cutout_small issue");
  assert.equal(issue.tone, "warn");
  assert.deepEqual(buildIssues({ ...s, volume: { ...s.volume, driverCutout_mm: 230 } }).filter((i) => i.kind === "cutout_small"), []);
});
