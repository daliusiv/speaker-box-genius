// Regressions from the 1 Dec usability session (#898): #902, #906, #909, #910, #912.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insideLongest_cm } from "@sbg/engine";
import { cabinetFor, cabinetIfPicked } from "../src/cabinet.ts";
import { portIssues } from "../src/checksBuild.ts";
import { retuned } from "../src/chartEdit.ts";
import { excursionOfText, excursionText, placeOf } from "../src/chartProps.ts";
import { imageSubtitle } from "../src/shareNotes.ts";
import { machOf, machText, shapeSwitchNote, switchPortShape, throatSpeed } from "../src/ports.ts";
import { airOf, checkFromHz, limitsOf, portPeaks, portRoom_cm, runDesigns, shapeOf, slotFoldOf, solveDriver } from "../src/sim.ts";
import { DEFAULT_STATE, type AppState, type DesignState } from "../src/state.ts";

/** The default driver in a ported box tuned to `fb`, driven hard, with or without a high-pass. */
function ported(fb: number, highPass: boolean, vb = 120) {
  const v = DEFAULT_STATE.designs.find((d) => d.kind === "vented")! as Extract<DesignState, { kind: "vented" }>;
  const base: AppState = { ...DEFAULT_STATE, power: 200, highPass: { ...DEFAULT_STATE.highPass, on: highPass, freq: 18, order: 4 }, designs: [{ ...v, vb_l: vb }] };
  const s: AppState = { ...base, designs: [retuned(base, base.designs[0]!, fb)!] };
  return { s, designs: runDesigns(s, solveDriver(s)) };
}

test("#902: the port chips read the same peak the summary table grades, the band's lower edge included", () => {
  for (const hp of [false, true]) {
    const { s, designs } = ported(24, hp);
    const r = designs[0]!.result;
    const peaks = portPeaks(r, hp);
    const table = limitsOf(r, s.xmax_mm, hp).vp;
    assert.ok(peaks.front !== null && table !== null);
    assert.equal(peaks.front, table, `high-pass ${hp}: chip ${peaks.front} vs table ${table}`);
    // Never below the largest grid point in the band (the chips' old loop, which missed the edge).
    const fMin = checkFromHz(hp, r.summary.f3);
    let grid = 0;
    r.freq.forEach((f, i) => {
      if (f >= fMin) grid = Math.max(grid, r.portVelocity![i]!);
    });
    assert.ok(peaks.front! >= grid, `${peaks.front} vs grid ${grid}`);
  }
});

test("#902: with no high-pass the port's speed peaks below the band, so the edge value is the one shown", () => {
  // Tuned to the band's floor (20 Hz): the speed is still climbing as the band starts, between two grid points.
  const { designs } = ported(20, false, 200);
  const r = designs[0]!.result;
  const fMin = checkFromHz(false, r.summary.f3);
  let grid = 0;
  r.freq.forEach((f, i) => {
    if (f >= fMin) grid = Math.max(grid, r.portVelocity![i]!);
  });
  // The session's case: 38.1 (edge) vs 38.0 (first grid point above it).
  assert.ok(portPeaks(r, false).front! > grid, "the edge value is above the first grid point");
});

test("#906: the forum image's subtitle says where the curves are drawn as the response chart does", () => {
  const { s, designs } = ported(24, true);
  const half = imageSubtitle(s, designs);
  assert.match(half, /1 m, half space$/);
  const room: AppState = { ...s, roomGain: { ...s.roomGain, mode: "room", length_cm: 500 } };
  const inRoom = imageSubtitle(room, runDesigns(room, solveDriver(room)));
  assert.match(inRoom, /room gain from 34 Hz/);
  assert.match(inRoom, /1 m, in the room$/);
  assert.ok(!/half space/.test(inRoom), inRoom);
  const car: AppState = { ...s, roomGain: { ...s.roomGain, mode: "car" } };
  assert.match(imageSubtitle(car, designs), /1 m, in the car$/);
  assert.ok(!/in the (room|car)/.test(half), half);
  // The chart's caption uses the same words.
  assert.equal(placeOf(room, designs), "in the room");
  assert.equal(placeOf({ ...s, baffle: { ...s.baffle, on: true } }, designs), "free-standing");
});

// #910: a box that's only compared is checked in the cabinet Build would size for it, not a cube.

test("#910: a compared box gets the cabinet it would have as the box in the speaker, and its long slot folds there", () => {
  const base: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: "none" } };
  const v0 = base.designs.find((d) => d.kind === "vented")! as Extract<DesignState, { kind: "vented" }>;
  // The session's port: a 35.3 × 10 cm slot, 133.6 cm long, in 167 L.
  const slot = { ...v0, vb_l: 167, shape: "slot" as const, slotWidth_cm: 35.3, slotHeight_cm: 10, length_cm: 133.6, count: 1 };
  const s: AppState = { ...base, designs: base.designs.map((d) => (d.id === v0.id ? slot : d)) };
  const sealed = s.designs.find((d) => d.kind === "sealed")!;
  // Sealed is the box in the speaker: the cabinet isn't the ported box's.
  assert.equal(cabinetFor(s, slot.id, sealed.id), null);
  const own = cabinetIfPicked(s, slot.id);
  assert.ok(own, "a cabinet of its own");
  // The same cabinet it gets once it is the box in the speaker: the verdict doesn't change on picking it.
  assert.deepEqual(own, cabinetFor(s, slot.id, slot.id));
  const inside = insideLongest_cm(shapeOf(own!), own!.wall_mm);
  // Too long for a straight line in it, and far too long for the old cube…
  assert.ok(slot.length_cm > portRoom_cm(slot.vb_l, slot.slotHeight_cm, inside));
  assert.ok(slot.length_cm > portRoom_cm(slot.vb_l, slot.slotHeight_cm) * 2);
  // …but Build folds it there, so Checks has nothing to say about its fit.
  const fold = slotFoldOf({ ...s, volume: own! }, slot);
  assert.ok(fold, "the slot folds in its own cabinet");
  const way = { id: "w0", label: "Subwoofer" };
  assert.deepEqual(portIssues(way, slot, "#f80", slot.vb_l, { internalMax_cm: inside, own: true, folds: !!fold }), []);
  // The cube (no cabinet) is what called it unbuildable.
  const cube = portIssues(way, slot, "#f80", slot.vb_l, { internalMax_cm: null, folds: false });
  assert.equal(cube.length, 1);
  // A port that doesn't fold in its own cabinet says whose cabinet it is.
  const long = portIssues(way, { ...slot, shape: "round", diameter_cm: 10, length_cm: 90 }, "#f80", slot.vb_l, { internalMax_cm: inside, own: true, folds: false });
  assert.match(long[0]!.detail!, /its own cabinet's longest inside line/);
});

test("#910: boxes with no cabinet to size (a line, no box) stay without one", () => {
  assert.equal(cabinetIfPicked(DEFAULT_STATE, "nope"), null);
});

// #909: Mach beside port speeds.
test("#909: Mach is the peak speed over the speed of sound; an RMS speed counts at its peak", () => {
  assert.equal(machText(85.5, 343), "Mach 0.25");
  assert.equal(machText(17, 343), "Mach 0.05");
  // Colder air, lower speed of sound: the same m/s is a higher Mach.
  assert.ok(machOf(34.3, 331) > machOf(34.3, 343));
  assert.ok(Math.abs(machOf(34.3, 343) - 0.1) < 1e-12);
  assert.ok(Math.abs(machOf(10, 343, true) - (10 * Math.SQRT2) / 343) < 1e-12);
  assert.equal(machOf(10, 0), 0);
});

// #912: why the speed jumps when a flared port becomes a slot; the area and tuning are kept.
test("#912: a flared round port turned into a slot keeps its area and tuning, and says why its speed reads higher", () => {
  const air = airOf(DEFAULT_STATE);
  const v0 = DEFAULT_STATE.designs.find((d) => d.kind === "vented")! as Extract<DesignState, { kind: "vented" }>;
  const round = { ...v0, shape: "round" as const, diameter_cm: 15, flare_cm: 2.5, length_cm: 67, count: 1 };
  const next = { ...round, ...switchPortShape(round, "slot", 167, 0.85, air) };
  assert.ok(Math.abs(next.slotWidth_cm * next.slotHeight_cm - (Math.PI * 15 * 15) / 4) / 176.7 < 0.01, "same area");
  // The session's numbers: flares 21.4 m/s, then 38.0 m/s as a slot: 1.78 ×.
  assert.match(shapeSwitchNote(round, "slot")!, /no flares.*1\.8 ×/);
  assert.ok(Math.abs(throatSpeed(21.4, 15, 2.5) - 38.0) < 0.1);
  // Nothing to say without flares, or the other way round.
  assert.equal(shapeSwitchNote({ ...round, flare_cm: 0 }, "slot"), null);
  assert.equal(shapeSwitchNote({ ...round, shape: "slot" }, "round"), null);
});

// #903: the PR's travel beside its Xmax.
test("#903: a peak with its limit shares one unit; no limit, the peak alone", () => {
  const s = DEFAULT_STATE;
  assert.equal(excursionOfText(23.2, 30, s), "23 / 30 mm");
  assert.equal(excursionOfText(1.14, 30, s), "1.1 / 30 mm");
  assert.equal(excursionOfText(23.2, null, s), excursionText(23.2, s));
  assert.equal(excursionOfText(null, 30, s), "–");
  // Peak-to-peak doubles both sides and says so once.
  const pp: AppState = { ...s, settings: { ...s.settings, excursion: "pp" } };
  assert.equal(excursionOfText(23.2, 30, pp), "46 / 60 mm p-p");
});
