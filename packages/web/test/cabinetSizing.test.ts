/** Build sizes a cabinet nobody sized for the drivers it carries: #1974, #1975, #1977, #1961. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addWayStep } from "../src/addWayStep.ts";
import { withDriver } from "../src/assistant.ts";
import { bandpassBuildOf, bandpassClearances } from "../src/bandpassBuild.ts";
import { asBuilt, buildFindingsOf, defaultBuildWhat, shownInBuild } from "../src/buildCut.ts";
import { cabinetStep, fitFrontForWays } from "../src/cabinet.ts";
import { framesOnOpen, framesRead, withFrames } from "../src/driverFrames.ts";
import { rememberMechanics, type Mechanics } from "../src/driverMechanics.ts";
import { frontChecksOf } from "../src/checksAll.ts";
import { driverFromRecord, type LoadedDriver } from "../src/library.ts";
import { placements } from "../src/placement.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { projectJson } from "../src/formats/project.ts";
import { volumeFor } from "../src/sim.ts";
import { allWays, canonical, changedWays, setRole, viewOf, type WayRole } from "../src/speaker.ts";
import { untouched } from "../src/start.ts";
import { decodeState, DEFAULT_STATE, encodeState, newDesign, type AppState, type BandpassDesign } from "../src/state.ts";
import { tunedFor } from "../src/tuneXo.ts";

const mech = new Map<string, Mechanics | null>();
const driver = (file: string): LoadedDriver => {
  const rec = JSON.parse(readFileSync(new URL(`../../../drivers/${file}.json`, import.meta.url), "utf8"));
  const m = { ...(rec.physical ? { physical: rec.physical } : {}), ...(rec.form ? { form: rec.form } : {}) };
  mech.set(file, m);
  rememberMechanics(file, m);
  return driverFromRecord(file, rec);
};
type WayOf = [WayRole, string, "sealed" | "none"];
const speaker = (first: [WayRole, string], ...more: WayOf[]) => speakerOf(driver, first, ...more);
/** As a project saved before the datasheet's frames were used (#1975). */
const savedBefore = (first: [WayRole, string], ...more: WayOf[]) => decodeState(encodeState(speakerOf((f) => ({ ...driver(f), frame_mm: undefined }), first, ...more)))!;
function speakerOf(driver: (file: string) => LoadedDriver, first: [WayRole, string], ...more: WayOf[]): AppState {
  const d = driver(first[1]);
  const own = withDriver(DEFAULT_STATE, d);
  let s = cabinetStep(setRole({ ...own, ...newWayFields(own, d, "sealed", 1) }, 0, first[0]) as AppState);
  for (const [role, file, box] of more) {
    const r = addWayStep(s, { role, id: file, box, drivers: 1 } as Parameters<typeof addWayStep>[1], driver(file));
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(r.least?.state ?? r.state);
  }
  return s;
}
const clashes = (s: AppState) => frontChecksOf(s, "box", mech).frameClashes;

test("two drivers in a way grow the front to carry them (#1974)", () => {
  const s = speaker(["midbass", "sb-acoustics/sb15nrx2c30-8"], ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"]);
  const two = cabinetStep(canonical({ ...viewOf(s, 0), drivers: 2 }));
  assert.ok(clashes(two).some((c) => c.edge === "bottom"), "the fault: one hangs off the front");
  const grown = cabinetStep(viewOf(fitFrontForWays(two), 0));
  assert.ok(grown.volume.height_cm > s.volume.height_cm + 5, `${grown.volume.height_cm} cm`);
  assert.deepEqual(clashes(grown), []);
});

test("starting places use the datasheet's frames, so none overlap (#1975)", () => {
  const s = speaker(["midbass", "sb-acoustics/sb17nrx2c35-8"], ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"], ["supertweeter", "sb-acoustics/sb29rdac-c000-4", "none"]);
  assert.equal(viewOf(s, 1).volume.driverFrame_mm, 100);
  assert.deepEqual(clashes(s), []);
});

test("the frame size is not saved, and comes back from the database on open (#1975)", () => {
  const s = speaker(["midbass", "sb-acoustics/sb17nrx2c35-8"], ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"]);
  assert.doesNotMatch(JSON.stringify([JSON.parse(atob(encodeState(s).slice(2).replace(/-/g, "+").replace(/_/g, "/")))]), /driverFrame/);
  assert.doesNotMatch(projectJson(s), /driverFrame/);
  const tagged = { ...s, volume: { ...s.volume, openedAs: 3 } };
  assert.equal(encodeState(tagged), encodeState(s));
  assert.equal(decodeState("s=" + btoa(JSON.stringify(tagged)))?.volume.openedAs, undefined);
  assert.doesNotMatch(projectJson(tagged), /openedAs/);
  // The example opened is still a project nobody has touched.
  assert.ok(untouched({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, openedAs: 1 } }));
  const opened = decodeState(encodeState(s))!;
  assert.ok(allWays(opened).every((w) => w.volume.driverFrame_mm === undefined));
  const filled = withFrames(opened, mech);
  assert.deepEqual(allWays(filled).map((w) => w.volume.driverFrame_mm), allWays(s).map((w) => w.volume.driverFrame_mm));
  assert.equal(withFrames(filled, mech), filled);
  // Not a database driver any more: the size goes.
  assert.equal(withFrames({ ...filled, driverOrigin: undefined }, mech).volume.driverFrame_mm, undefined);
});

const sizeOf = (s: AppState) => [s.volume.width_cm, s.volume.height_cm, s.volume.depth_cm];
const placesOf = (s: AppState) => {
  const c = canonical(s);
  return placements(c, allWays(c).map((w) => w.ts.sd_cm2 ?? 50), c.volume);
};
/** Opened as the app does: the cabinet's step first, the drivers' sizes once they are read. */
const open = (saved: AppState, first = cabinetStep(saved)) => framesOnOpen(first, { saved, first }, mech, cabinetStep);
const TIGHT = [["subwoofer", "jensen/c12d-4ohm"], ["midbass", "dayton-audio/sd215a-88", "sealed"], ["tweeter", "sb-acoustics/tw29rn-8", "none"]] as [[WayRole, string], WayOf, WayOf];

test("a saved cabinet keeps its size: its drivers stay where they were when their frames' places would change it (#1975)", () => {
  const saved = savedBefore(...TIGHT);
  assert.notDeepEqual(sizeOf(cabinetStep(withFrames(saved, mech))), sizeOf(saved), "the fault: the frames' places change the depth");
  const opened = open(saved);
  assert.deepEqual(sizeOf(opened), sizeOf(saved));
  assert.deepEqual(placesOf(opened), placesOf(saved));
  // It stays that way: at the next look at the sizes, after an edit, and when it is saved and opened again.
  assert.equal(withFrames(opened, mech), opened);
  assert.deepEqual(sizeOf(cabinetStep({ ...opened, name: "Edited" } as AppState)), sizeOf(saved));
  const again = open(decodeState(encodeState(opened))!);
  assert.deepEqual([sizeOf(again), placesOf(again)], [sizeOf(saved), placesOf(saved)]);
  // So does a step from before the sizes were read, when undo goes back to it.
  const first = cabinetStep(saved);
  assert.deepEqual(sizeOf(framesOnOpen({ ...first, power_w: 5 } as AppState, { saved, first }, mech, cabinetStep)), sizeOf(saved));
  assert.equal(framesOnOpen(first, { saved, first }, new Map(), cabinetStep), first, "nothing read: nothing to do again and again");
  // A way added later is placed as the others are: a mix couldn't be told again on opening.
  const { state } = addWayStep(opened, { role: "supertweeter", id: "sb-acoustics/sb29rdac-c000-4", box: "none", drivers: 1 } as Parameters<typeof addWayStep>[1], driver("sb-acoustics/sb29rdac-c000-4")) as { state: AppState };
  assert.ok(allWays(cabinetStep(state)).every((w) => w.volume.driverFrame_mm === 0));
});

test("a saved project whose size stays takes the datasheet's places, and a new one opens as it was saved (#1975)", () => {
  const same = savedBefore(["midbass", "sb-acoustics/sb17nrx2c35-8"], ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"], ["supertweeter", "sb-acoustics/sb29rdac-c000-4", "none"]);
  assert.deepEqual(sizeOf(open(same)), sizeOf(same));
  assert.equal(open(same).speaker.others[0]!.volume.driverFrame_mm, 100);
  const now = speaker(...TIGHT);
  const saved = decodeState(encodeState(now))!;
  // Estimates alone gave it another depth first.
  const first = { ...saved, volume: { ...saved.volume, depth_cm: saved.volume.depth_cm - 3 } };
  const opened = open(saved, first);
  assert.deepEqual([sizeOf(opened), placesOf(opened)], [sizeOf(now), placesOf(now)]);
  assert.ok(allWays(opened).some((w) => w.volume.driverFrame_mm! > 0));
});

test("the same project opened again is the same speaker: Undo names no way, and its tuning result stays (#1975)", () => {
  const s = speaker(...TIGHT);
  const opened = (n: number): AppState => ({ ...s, volume: { ...s.volume, openedAs: n } });
  assert.deepEqual(changedWays(opened(1), opened(2)), []);
  assert.equal(tunedFor(opened(1)), tunedFor(opened(2)));
  // Nor do the drivers' sizes arriving: read while a crossover is tuned, or between an edit and its Undo.
  const framed = (mm: number | undefined): AppState => ({ ...s, volume: { ...s.volume, driverFrame_mm: mm }, speaker: { ...s.speaker, others: s.speaker.others.map((w) => ({ ...w, volume: { ...w.volume, driverFrame_mm: mm } })) } });
  assert.deepEqual(changedWays(framed(undefined), framed(120)), []);
  assert.equal(tunedFor(framed(undefined)), tunedFor(framed(0)));
  // A frame that moves the drivers is another speaker for the tuning, and a size is still a change.
  assert.notEqual(tunedFor(framed(undefined)), tunedFor(framed(120)));
  // But a tune already running goes on, with the size opening gives back too. Undo to before they were read, or another driver, ends it.
  assert.ok(framesRead(framed(undefined), framed(120)) && framesRead(framed(undefined), framed(0)));
  const deeper = framed(120);
  assert.ok(framesRead(framed(undefined), { ...deeper, volume: { ...deeper.volume, depth_cm: deeper.volume.depth_cm + 2 } }));
  assert.ok(!framesRead(framed(120), framed(undefined)) && !framesRead(framed(120), framed(120)));
  assert.ok(!framesRead(framed(undefined), { ...framed(120), driverOrigin: "seas/w18ex001" }));
  assert.deepEqual(changedWays(opened(1), { ...s, volume: { ...s.volume, driverCutout_mm: s.volume.driverCutout_mm + 5 } }), [0]);
});

/** A subwoofer in a bandpass box nobody has sized. */
function bandpass(patch: Partial<BandpassDesign> = {}, drivers = 1): AppState {
  const own = withDriver(DEFAULT_STATE, driver("dayton-audio/rss315hf-4"));
  const d = { ...newDesign("bandpass", []), vb_l: 40, frontVb_l: 25, ...patch } as BandpassDesign;
  const s = canonical({ ...own, drivers, designs: [d] });
  return { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: d.id })) } };
}
const findings = (s: AppState) => buildFindingsOf(s, defaultBuildWhat(s), mech, s.ts.sd_cm2).map((i) => i.title + i.detail);

test("a bandpass cabinet nobody sized is wide and deep enough for its driver, the height giving the volume (#1977)", () => {
  for (const drivers of [1, 2, 3]) {
    const s = shownInBuild(bandpass({ vb_l: 40 * drivers }, drivers));
    const box = bandpassBuildOf(s, mech.get("dayton-audio/rss315hf-4"))!;
    assert.deepEqual(box.cut.warnings.filter((w) => /divider/.test(w)), [], `${drivers} drivers`);
    const net = volumeFor(s, s.designs[0]).net_l;
    assert.ok(Math.abs(net - 40 * drivers) < 0.5 * drivers, `${net} L`);
    assert.ok(bandpassClearances(s, mech.get("dayton-audio/rss315hf-4")).every((c) => c.gap_mm >= c.need_mm), `${drivers} drivers: room under the motor`);
  }
});

test("a bandpass's Build warnings are the same before and after the first edit in Build (#1961)", () => {
  // A front chamber far too small for the cone: Build has something to say.
  const s = bandpass({ frontVb_l: 1 });
  const before = findings(asBuilt(s));
  assert.ok(before.length > 0);
  assert.deepEqual(before, findings(shownInBuild(s)));
});
