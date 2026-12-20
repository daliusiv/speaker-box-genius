// #748: a new Vb keeps the box's tuning (port re-cut / PR mass re-set), as WinISD does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_END_CORRECTION, prFb, prGroupsFb, STANDARD_AIR, ventedFb } from "@sbg/engine";
import { DEFAULT_STATE, type PortFields, type PrDesign } from "../src/state.ts";
import { portOf } from "../src/sim.ts";
import { prTuning } from "../src/presets.ts";
import { burstHold, keepChamberPrsFb, keepPortFb, keepPrFb, keptNoteText, keptText, MIN_PORT_CM, settleNote, type KeptNote } from "../src/keepTuning.ts";

const ec = DEFAULT_END_CORRECTION;
const air = STANDARD_AIR;
const cm = (x: number) => `${x} cm`;
const slot: PortFields = { shape: "slot", diameter_cm: 15, slotWidth_cm: 30, slotHeight_cm: 6, length_cm: 68.2, count: 1, targetFb: 22, flare_cm: 0 };
const flared: PortFields = { shape: "round", diameter_cm: 15, flare_cm: 2.5, slotWidth_cm: 20, slotHeight_cm: 5, length_cm: 70.2, count: 2, targetFb: 22 };
const pr = DEFAULT_STATE.designs.find((d) => d.kind === "pr") as PrDesign;

test("a smaller box re-cuts the port longer and keeps Fb (the session's 140 → 120 L slot)", () => {
  const before = ventedFb(140, portOf(slot), 1, ec, air);
  const r = keepPortFb(slot, 140, 120, ec, air)!;
  assert.ok(r.kept);
  const after = ventedFb(120, portOf({ ...slot, ...r.patch }), 1, ec, air);
  assert.ok(Math.abs(after - before) < 0.05, `${after} vs ${before}`);
  assert.ok(r.to > r.from);
  assert.equal(keptText(r, cm), `Port re-cut 68.2 cm → ${r.to} cm to keep ${before.toFixed(1)} Hz.`);
});

test("flared round ports and several ports keep Fb too", () => {
  const before = ventedFb(140, portOf(flared), 2, ec, air);
  const r = keepPortFb(flared, 140, 180, ec, air)!;
  assert.ok(r.kept);
  assert.ok(Math.abs(ventedFb(180, portOf({ ...flared, ...r.patch }), 2, ec, air) - before) < 0.05);
});

test("when the port would be too short, it stays and the hint says the tuning moved", () => {
  const short: PortFields = { ...slot, length_cm: 2 };
  const r = keepPortFb(short, 140, 1000, ec, air)!;
  assert.equal(r.kept, false);
  assert.deepEqual(r.patch, {});
  assert.match(keptText(r, cm), new RegExp(`^Couldn't keep .* Hz: the port would be shorter than ${MIN_PORT_CM} cm\\. The tuning is now .* Hz\\.$`));
});

test("no change, no port or no volume: nothing to keep", () => {
  assert.equal(keepPortFb(slot, 140, 140, ec, air), null);
  assert.equal(keepPortFb({ ...slot, length_cm: 0 }, 140, 120, ec, air), null);
  assert.equal(keepPortFb(slot, 0, 120, ec, air), null);
  assert.equal(keptText(null, cm), "");
});

test("a PR box re-sets the added mass and keeps Fb", () => {
  const before = prTuning(pr, 50, air).fb;
  const r = keepPrFb(pr, 50, 40, air)!;
  assert.ok(r.kept, JSON.stringify(r));
  const after = prTuning({ ...pr, ...r.patch }, 40, air).fb;
  assert.ok(Math.abs(after - before) < 0.1, `${after} vs ${before}`);
  assert.match(keptText(r, cm), /^Added mass \d+ → \d+ g to keep \d+\.\d Hz\.$/);
});

test("mixed PRs: the mass goes on the chosen group, the others keep theirs", () => {
  const mixed: PrDesign = { ...pr, extra: [{ prName: pr.prName, params: pr.params, count: 1, addedMass_g: 40 }] as PrDesign["extra"] };
  const before = prTuning(mixed, 50, air).fb;
  const r = keepPrFb(mixed, 50, 40, air, 1)!;
  assert.ok(r.kept, JSON.stringify(r));
  const next = { ...mixed, ...r.patch };
  assert.equal(next.addedMass_g, mixed.addedMass_g);
  assert.ok(Math.abs(prTuning(next, 40, air).fb - before) < 0.1);
});

test("a PR box that would need negative mass keeps its mass and says why", () => {
  // A bigger box tunes lower; with no added mass there's nothing to take off to bring it back up.
  const r = keepPrFb({ ...pr, addedMass_g: 0 }, 50, 200, air)!;
  assert.equal(r.kept, false);
  assert.deepEqual(r.patch, {});
  assert.match(keptText(r, cm), /^Couldn't keep .* Hz: these PRs would need less than no added mass\. The tuning is now .* Hz\.$/);
});

test("bandpass chamber PRs keep the chamber's tuning", () => {
  const g = { prName: pr.prName, params: pr.params, count: 2, addedMass_g: 50 } as Parameters<typeof keepChamberPrsFb>[0][number];
  const before = prFb(20, g.params, 2, 50, air);
  const r = keepChamberPrsFb([g], 20, 25, air)!;
  assert.ok(r.kept);
  const ng = (r.patch as { groups: (typeof g)[] }).groups[0]!;
  assert.ok(Math.abs(prFb(25, ng.params, 2, ng.addedMass_g, air) - before) < 0.1);
  const two = keepChamberPrsFb([g, { ...g, count: 1, addedMass_g: 10 }], 20, 25, air)!;
  assert.ok(two.kept);
  const gs = (two.patch as { groups: (typeof g)[] }).groups;
  const fbOf = (vb: number, xs: (typeof g)[]) => prGroupsFb(vb, xs.map((x) => ({ pr: x.params, count: x.count, addedMass_g: x.addedMass_g })), air);
  assert.ok(Math.abs(fbOf(25, gs) - fbOf(20, [g, { ...g, count: 1, addedMass_g: 10 }])) < 0.1);
});

test("one burst of Vb edits aims for the tuning from before it, even past a step that couldn't keep it", () => {
  // Typing "3000" over 140 passes 3, 30, 300, 3000: the 3000 L step can't keep a short port's tuning.
  const short: PortFields = { ...slot, length_cm: 4 };
  const fb0 = ventedFb(140, portOf(short), 1, ec, air);
  const hold = burstHold(1500);
  let v = short;
  let vb = 140;
  let r: ReturnType<typeof keepPortFb> = null;
  for (const [i, next] of [3000, 100].entries()) {
    r = keepPortFb(v, vb, next, ec, air, hold.take(ventedFb(vb, portOf(v), 1, ec, air), v.length_cm, 1000 + i * 100));
    if (i === 0) assert.equal(r!.kept, false, "the 3000 L step can't keep it");
    v = { ...v, ...r!.patch };
    vb = next;
  }
  assert.ok(r!.kept);
  assert.ok(Math.abs(ventedFb(100, portOf(v), 1, ec, air) - fb0) < 0.05, "back on the first tuning");
  assert.equal((r as { from: number }).from, 4, "the hint counts from the length before the burst");
  // A pause starts a new burst; clear() does too.
  assert.notEqual(hold.take(1, 1, 99999).fb, fb0);
  hold.clear();
  assert.equal(hold.take(2, 2, 99999).fb, 2);
});

test("Fb field: a typed tuning cuts the port, or gives the highest it can reach (the mockup's 60 Hz)", async () => {
  const { tunePort, minPortLength } = await import("../src/keepTuning.ts");
  const ok = tunePort(slot, 140, 25, ec, air);
  assert.ok("patch" in ok);
  assert.ok(Math.abs(ventedFb(140, portOf({ ...slot, ...ok.patch }), 1, ec, air) - 25) < 0.05);
  assert.equal(ok.patch.targetFb, 25);
  const miss = tunePort(slot, 140, 60, ec, air);
  assert.ok("miss" in miss && miss.miss.why === "too-short");
  assert.ok(Math.abs(miss.miss.max - 57.55) < 0.1, String(miss.miss.max));
  // A flared port can't be shorter than its two flares.
  assert.equal(minPortLength(flared), 5);
});

test("Fb field: PRs get their mass, or say they'd need less than none", async () => {
  const { tunePr } = await import("../src/keepTuning.ts");
  const fb = prTuning(pr, 50, air).fb;
  const ok = tunePr(pr, 50, fb - 2, air);
  assert.ok("patch" in ok);
  assert.ok(Math.abs(prTuning({ ...pr, ...ok.patch }, 50, air).fb - (fb - 2)) < 0.1);
  const bare = prTuning(pr, 50, air).bare();
  const miss = tunePr(pr, 50, bare + 5, air);
  assert.ok("miss" in miss && miss.miss.why === "no-mass");
  assert.ok(Math.abs((miss.miss as { max: number }).max - bare) < 1e-9);
});

// #770: port size / flare / count and PR model / count edits keep Fb too.
import { keepChamberPrsOnEdit, keepPortOnEdit, keepPrOnEdit } from "../src/keepTuning.ts";

const fbPort = (v: PortFields, vb = 167) => ventedFb(vb, portOf(v), v.count, ec, air);
// The session's box: 167 L at 22 Hz, a 10 cm flared port.
const session: PortFields = { shape: "round", diameter_cm: 10, flare_cm: 2.5, slotWidth_cm: 35.3, slotHeight_cm: 5, length_cm: 24.9, count: 1, targetFb: 22 };
const at22 = session;

test("#770: Port Ø, flare, count, slot width and height each re-cut the length and keep Fb", () => {
  const base = fbPort(at22);
  const cases: Partial<PortFields>[] = [{ diameter_cm: 15 }, { flare_cm: 0 }, { count: 2 }];
  for (const patch of cases) {
    const r = keepPortOnEdit(at22, patch, 167, ec, air);
    assert.ok(r.kept?.kept, JSON.stringify(patch));
    assert.ok(Math.abs(fbPort({ ...at22, ...r.patch }) - base) < 0.06, `${JSON.stringify(patch)}: ${fbPort({ ...at22, ...r.patch })} vs ${base}`);
  }
  const slotBox: PortFields = { ...at22, shape: "slot", flare_cm: 0, length_cm: 54.2 };
  const sb = fbPort(slotBox);
  for (const patch of [{ slotHeight_cm: 10 }, { slotWidth_cm: 20 }, { count: 2 }] as Partial<PortFields>[]) {
    const r = keepPortOnEdit(slotBox, patch, 167, ec, air);
    assert.ok(r.kept?.kept);
    assert.ok(Math.abs(fbPort({ ...slotBox, ...r.patch }) - sb) < 0.06);
  }
});

test("#770: typing the Length or switching the shape is left alone; the hint names the re-cut", () => {
  assert.equal(keepPortOnEdit(at22, { length_cm: 30 }, 167, ec, air).kept, null);
  assert.equal(keepPortOnEdit(at22, { shape: "slot" }, 167, ec, air).kept, null);
  assert.equal(keepPortOnEdit(at22, { diameter_cm: at22.diameter_cm }, 167, ec, air).kept, null);
  const r = keepPortOnEdit(at22, { diameter_cm: 15 }, 167, ec, air);
  assert.match(keptText(r.kept, cm), /^Port re-cut 24\.9 cm → .* cm to keep .* Hz\.$/);
});

test("#770: a port too small to reach the tuning (it would be under 0.5 cm) keeps the size and says the tuning moved", () => {
  const r = keepPortOnEdit({ ...at22, flare_cm: 0, length_cm: 1 }, { diameter_cm: 2 }, 20, ec, air);
  assert.equal(r.kept?.kept, false);
  assert.deepEqual(r.patch, { diameter_cm: 2 });
  assert.match(keptText(r.kept, cm), /^Couldn't keep/);
});

test("#770: a new PR model or count re-sets the added mass to keep Fb; typed mass and params don't", () => {
  const vb = 167;
  const before = prTuning(pr, vb, air).fb;
  const bigger = { ...pr.params, sd_cm2: pr.params.sd_cm2 * 2, mms_g: pr.params.mms_g * 2 };
  const model = keepPrOnEdit(pr, { prName: "Bigger PR", prId: "x/bigger", params: bigger }, vb, air);
  assert.ok(model.kept?.kept);
  assert.ok(Math.abs(prTuning({ ...pr, ...model.patch }, vb, air).fb - before) < 0.1);
  assert.match(keptText(model.kept, cm), /^Added mass .* → .* g to keep .* Hz\.$/);
  const count = keepPrOnEdit(pr, { count: pr.count + 1 }, vb, air);
  assert.ok(count.kept?.kept);
  assert.ok(Math.abs(prTuning({ ...pr, ...count.patch }, vb, air).fb - before) < 0.1);
  assert.equal(keepPrOnEdit(pr, { addedMass_g: 10 }, vb, air).kept, null);
  assert.equal(keepPrOnEdit(pr, { params: bigger }, vb, air).kept, null);
});

test("#770: a bandpass chamber's PR count keeps the chamber's tuning", () => {
  const g = { prName: pr.prName, count: 1, addedMass_g: 100, params: { ...pr.params } };
  const before = prFb(40, g.params, 1, 100, air);
  const r = keepChamberPrsOnEdit([g], [{ ...g, count: 2 }], 40, air);
  assert.ok(r.kept?.kept);
  assert.ok(Math.abs(prFb(40, g.params, 2, r.groups[0]!.addedMass_g, air) - before) < 0.1);
  assert.ok(prGroupsFb);
});

test("#1254 T-029: the re-cut note under Fb goes away when an undo brings the old box back", () => {
  const r = keepPortFb(slot, 140, 120, ec, air)!;
  const before = { vb_l: 140, ...slot };
  const after = { ...before, vb_l: 120, ...r.patch };
  const note = { text: keptText(r, cm), applied: { vb_l: 120, ...r.patch } };
  assert.match(keptNoteText(note, after), /^Port re-cut/);
  assert.equal(keptNoteText(note, before), "", "after Ctrl+Z the box is 140 L with its old port again: no note");
  assert.equal(keptNoteText(note, { ...after, length_cm: after.length_cm + 1 }), "", "a port length changed elsewhere: no note");
  assert.equal(keptNoteText(null, after), "");
});

test("#1720: the line under Fb names the tuning shown, and goes when something else moves it (stuffing)", () => {
  const applied = { vb_l: 55, length_cm: 27.8 };
  const now = { ...applied };
  const k = { kept: true as const, patch: applied, fb: 28.0, from: 19.4, to: 27.8, what: "length" as const };
  const written: KeptNote = { text: (fb) => keptText(k, cm, fb), applied };
  assert.equal(settleNote(written, { vb_l: 40, length_cm: 19.4 }, 28.0), written, "the box doesn't have the edit yet");
  assert.equal(keptNoteText(written, now, 27.93), "");
  // Sized from its dimensions, the box's net volume moves with its port, so the tuning isn't the one held.
  assert.equal(settleNote(written, now, 28.9)?.text, "Port re-cut 19.4 cm → 27.8 cm to keep 28.9 Hz.");
  const note = settleNote(written, now, 27.93)!;
  assert.equal(note.text, "Port re-cut 19.4 cm → 27.8 cm to keep 27.9 Hz.", "Fb reads 27.9, the length being rounded");
  assert.equal(settleNote(note, now, 26.5), note, "written once");
  assert.equal(keptNoteText(note, now, 27.93), note.text);
  assert.equal(keptNoteText(note, now, 26.5), "", "the box filled with fibre: Fb is 26.5 Hz now");
});
