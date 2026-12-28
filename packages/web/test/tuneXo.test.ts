// #1237: the Crossover card's tuned starting point, on the e2e two-way, a 3-way, #1249's 5-way and two
// built speakers with measured drivers. Judged by the app's own simulation and the Directivity charts'
// cabinet model (tuneSpeakers.ts judge), not by the tuner's sums.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isBsc, isZobel, simFrdGrid, tune, tuneDirections, tuneSteps, type Curve, type Part, type TuneGoal, type TuneResult } from "@sbg/engine";
import { addWayStep } from "../src/addWayStep.ts";
import { driverFromRecord } from "../src/library.ts";
import { addWay, canonical, setCrossover, setWaysXo, setWayXo } from "../src/speaker.ts";
import { simulateSpeaker, wayExcursions } from "../src/speakerSim.ts";
import { unpackCurve } from "../src/curveCodec.ts";
import { copyOfWay } from "../src/newWayFields.ts";
import { PRESETS } from "../src/crossoverPreset.ts";
import { crossoverPoints, heldParts, keptStep, levelPatches, plainStart, savedStepOf, startPatches, type Start } from "../src/startingPoint.ts";
import { decodeState, decodeStateAny, DEFAULT_STATE, encodeState, encodeStateShort, type AppState } from "../src/state.ts";
import { startTune, type TuneMessage } from "../src/tuneRun.ts";
import { DEFAULT_MIN_Z, goalOf, handover, inPad, judgedBand, limitStep, partsIdle, partsInput, partsPatches, playedPoints, tuneBasis, tunedFor, tunedLine, tunedPatches, tunedToast, tuneInput, sumTarget, tuneWorked, typedJudge, typedMinZ, typedTilt } from "../src/tuneXo.ts";
import { switchVariant, saveVariant } from "../src/variants.ts";
import { padAllowed } from "../src/startingPoint.ts";
import { readFileSync } from "node:fs";
import { bookshelfTwoWay, builtSpeaker, demoTwoWay, fiveWay, fromDb, judge, threeWay, type TuneSpeaker } from "./tuneSpeakers.ts";

function build(sp: TuneSpeaker, goal: TuneGoal, o: Partial<Start> = {}, state = sp.state) {
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const r = sim(state);
  const start = startPatches(state, r, { ...plainStart(state, r), ...o }, sim);
  // As the card does it: with coils heated by the drive, from the speaker with the textbook parts in.
  const basis = tuneBasis(state, r, start, sim);
  const input = tuneInput(state, basis, start, goal, sp.file);
  const best = tune(input);
  const patches = tunedPatches(state, basis, start, best, sim);
  const textbook = setWaysXo(state, start);
  return { sim, r, start, input, best, patches, tuned: setWaysXo(state, patches), matched: setWaysXo(textbook, levelPatches(textbook, r, sim)) };
}
/**
 * What Build crossover gave each speaker for each goal before the tuner could start from parts that are there (#1920): it
 * must go on giving exactly that. A change meant to alter it writes the fixture again and says so.
 */
const STAGE1 = JSON.parse(readFileSync(new URL("./fixtures/tuneStage1.json", import.meta.url), "utf8")) as Record<string, Record<TuneGoal, string[]>>;
const asText = (b: TuneResult) =>
  b.networks.map((net, i) => `${net.map((p) => `${p.pos[0]}${p.kind} ${(["R", "L", "rL", "C"] as const).flatMap((k) => (p[k] === undefined ? [] : [`${k}${p[k]}`])).join(" ")}`).join(" · ")} | ${b.levels_db[i]} dB${b.invert[i] ? " inverted" : ""}`);

const nets = (s: AppState): Part[][] => s.speaker.ways.map((w) => w.network);

const SPEAKERS: Record<string, () => TuneSpeaker | Promise<TuneSpeaker>> = {
  "two-way": demoTwoWay,
  "3-way": threeWay,
  "5-way (#1249)": fiveWay,
  "built 2-way in a sphere": () => builtSpeaker("gf3-real-2way-sphere"),
  "built 3-way": () => builtSpeaker("hexacore-real-3way-pr"),
};
for (const [name, make] of Object.entries(SPEAKERS)) {
  test(`${name}: every goal beats the textbook parts at matched levels, in the app's own simulation, with nothing clearly worse in any one direction`, async () => {
    const sp = await make();
    const fields = {};
    for (const goal of ["balanced", "flat", "wide", "even", "amp"] as const) {
      const b = build(sp, goal);
      assert.ok(b.best.improved, goal);
      assert.deepEqual(asText(b.best), STAGE1[name]![goal], `${goal}: the parts it gave before`);
      const was = judge(sp, b.matched, b.input.range, fields);
      const now = judge(sp, b.tuned, b.input.range, fields);
      const said = `${goal}: ${JSON.stringify(was)} → ${JSON.stringify(now)}`;
      assert.ok(now.onAxis[1] < was.onAxis[1], said);
      assert.ok(now.window[1] < was.window[1], said);
      // On these two the drivers and the front set the spread: the parts hardly move it.
      if (goal === "even") assert.ok(now.spread < was.spread + (name === "built 3-way" || name.startsWith("5-way") ? 0.06 : 0), said);
      // The tuner's own on-axis figure is the app's.
      assert.ok(Math.abs(now.onAxis[0] - b.best.after.onAxis_pm) < 0.05, `${goal} ±${now.onAxis[0].toFixed(2)} dB, the tuner says ±${b.best.after.onAxis_pm.toFixed(2)}`);
      // One direction at a time: an average can hide a hole (#1232). The most any gives up here is 0.47 dB RMS, at 60° to the side
      // (the 5-way, of 5.5 dB there: its on-axis miss halves).
      for (const [k, v] of Object.entries(now.singles)) assert.ok(v < was.singles[k]! + 0.5, `${k} ${said}`);
      // Not bought with loudness (the 5-way's easy load was: every way padded down, 3 dB quieter).
      // The built 3-way's tweeter gain counts in its response since #1893 (the tuner is the same): its textbook has peaks to ±8.4 dB; its mean comes down 2.45 dB at most with them. The tuner's own measure, each
      // way's level in its band, stays within 2 dB (xoTune.ts `costs`).
      assert.ok(now.level > was.level - (name === "built 3-way" ? 2.6 : 2), `${(now.level - was.level).toFixed(1)} dB quieter, ${said}`);
      // The load: no lower than the limit, or than the textbook where that is already under it.
      assert.ok(now.minZ >= Math.min(DEFAULT_MIN_Z, was.minZ) * 0.99, said);
      assert.ok(now.minEpdr >= was.minEpdr * 0.8, said);
      // Match levels has nothing left to do.
      const again = levelPatches(b.tuned, b.sim(b.tuned), b.sim);
      again.forEach((p, i) => p && assert.deepEqual({ network: p.network, level_db: p.level_db + 0 }, { network: b.patches[i]!.network, level_db: b.patches[i]!.level_db! + 0 }, `${goal}, way ${i}`));
    }
  });
}

const over = (r: ReturnType<typeof simulateSpeaker>, [lo, hi]: [number, number]) => {
  const y = r.f.flatMap((f, k) => (f >= lo && f <= hi ? [20 * Math.log10(Math.hypot(r.sum![k]!.re, r.sum![k]!.im))] : []));
  return (Math.max(...y) - Math.min(...y)) / 2;
};
/** What holds for any speaker: the tuner's figure is the app's, the response is no worse than the textbook's, the impedance holds, Match levels has nothing to do. */
function holds(name: string, sp: TuneSpeaker) {
  const b = build(sp, "balanced");
  const { before, after } = b.best;
  const r = b.sim(b.tuned);
  assert.ok(Math.abs(over(r, b.input.range) - after.onAxis_pm) < 0.05, `${name}: ±${over(r, b.input.range).toFixed(2)} dB in the app, the tuner says ±${after.onAxis_pm.toFixed(2)}`);
  assert.ok(after.onAxis_rms ** 2 + after.window_rms ** 2 <= before.onAxis_rms ** 2 + before.window_rms ** 2 + 1e-9, `${name}: response`);
  assert.ok(after.onAxis_pm ** 2 + after.window_pm ** 2 <= before.onAxis_pm ** 2 + before.window_pm ** 2 + 1e-9, `${name}: ±`);
  assert.ok(after.minZ >= 0.985 * Math.min(b.input.minZ, before.minZ), `${name}: ${before.minZ.toFixed(2)} → ${after.minZ.toFixed(2)} Ω`);
  after.each_rms.forEach((v, d) => assert.ok(v <= before.each_rms[d]! + 0.3 + 1e-9, `${name}: direction ${d}`));
  levelPatches(b.tuned, r, b.sim).forEach((p, i) => p && assert.deepEqual([p.network, p.level_db + 0], [b.patches[i]!.network, b.patches[i]!.level_db! + 0], `${name}, way ${i}`));
  return b;
}

test("every filter type, on box models and on measured drivers whose roll-offs put the crossing far from its point", async () => {
  for (const sp of [await demoTwoWay(), await builtSpeaker("gf3-real-2way-sphere")])
    for (const p of PRESETS) holds(p.id, { ...sp, state: setCrossover(sp.state, { preset: p.id }) });
});

/** The same with the drivers where the app puts them since #1975, by their datasheets' frames: the balanced goal, recorded from main 5b46a73. */
const PLACED = JSON.parse(readFileSync(new URL("./fixtures/tunePlaced.json", import.meta.url), "utf8")) as Record<string, string[]>;
for (const [name, make] of [["3-way", threeWay], ["5-way (#1249)", fiveWay]] as const) {
  test(`${name} with its drivers placed by their frames: the balanced tune beats the textbook parts, and gives what it gave before`, () => {
    const sp = make(fromDb);
    const b = build(sp, "balanced");
    assert.ok(b.best.improved);
    assert.deepEqual(asText(b.best), PLACED[name]);
    assert.notDeepEqual(PLACED[name], STAGE1[name]!.balanced, "the places count: other parts than above");
    const fields = {};
    const was = judge(sp, b.matched, b.input.range, fields);
    const now = judge(sp, b.tuned, b.input.range, fields);
    assert.ok(now.onAxis[1] < was.onAxis[1] && now.window[1] < was.window[1], `${JSON.stringify(was)} → ${JSON.stringify(now)}`);
  });
}

test("a 2.5-way, a pair of woofers, a high-pass and EQ in front, and points far from the suggested one", async () => {
  const three = threeWay();
  const half = addWay(three.state, "woofer", copyOfWay(three.state, 0, 1));
  assert.ok(typeof half !== "string");
  const b = holds("2.5-way", { ...three, state: half.state });
  assert.ok(b.best.improved && !b.patches[0]!.invert);
  holds("two woofers", { ...three, state: { ...three.state, drivers: 2 } });
  const two = await demoTwoWay();
  holds("EQ", { ...two, state: { ...two.state, highPass: { ...two.state.highPass, on: true, freq: 60 }, eq: [{ id: "e1", on: true, target: "all", type: "peak", freq: 600, gain_db: -4, q: 1.5 }] } });
  for (const hz of [400, 3000]) holds(`${hz} Hz`, { ...two, state: setCrossover(two.state, { points: [hz] }) });
});

test("a limit the drivers can't reach costs no response", async () => {
  const sp = await demoTwoWay();
  for (const minZ of [6, 16]) holds(`${minZ} Ω`, { ...sp, state: setCrossover(sp.state, { minZ }) });
});

test("off-axis files are used, between their angles too, and the line doesn't call them estimated", async () => {
  const sp = await demoTwoWay();
  const f = Array.from({ length: 200 }, (_, k) => 200 * 100 ** (k / 199));
  const at = (deg: number): Curve => ({ f, v: f.map((q) => 90 - (deg / 30) * 6 * Math.min(1, q / 10000)) }) as Curve;
  const files = [0, 10, 20, 30].map((deg) => ({ id: `a0000000000000${10 + deg}`, plane: "hor" as const, deg }));
  const state = sp.state.speaker.ways.reduce((s, w, i) => setWayXo(s, i, { source: { ...w.source, offAxis: { kind: "maker", files, mirror: true, measuredOn: "half" } } }), sp.state);
  const own = { ...sp, state, file: (id: string) => { const x = files.find((q) => q.id === id); return x ? at(x.deg) : sp.file(id); } };
  const b = holds("files", own);
  const polar = b.input.ways[1]!.polar!;
  const dirs = tuneDirections("balanced");
  const db = (deg: number) => { const z = polar[dirs.findIndex((d) => d.plane === "ver" && d.deg === deg)]!.at(-1)!; return 20 * Math.log10(Math.hypot(z.re, z.im)); };
  assert.ok(Math.abs(db(15) - (db(10) + db(20)) / 2) < 0.01 && db(20) < db(10), `${db(10)}, ${db(15)}, ${db(20)}`);
  assert.doesNotMatch(tunedLine("wide", b.r, b.best, 8, state), /estimated/);
});

test("Zobels and the baffle step part stay as they were made, and the card's switches read them", async () => {
  const sp = await demoTwoWay();
  const b = build(sp, "balanced", { zobels: true, bsc: true, bscDb: 4 });
  const extra = (n: readonly Part[][]) => n.flat().filter((p) => isZobel(p) || isBsc(p));
  assert.equal(extra(nets(b.tuned)).length, 2);
  assert.deepEqual(extra(nets(b.tuned)), extra(b.start.map((p) => p.network!)));
  assert.notDeepEqual(nets(b.tuned), b.start.map((p) => p.network));
  assert.deepEqual(heldParts(b.tuned, b.sim(b.tuned), 4), { zobels: true, bsc: true, bscDb: 4 });
});

test("with coils heated by the drive, matching the levels again still changes nothing", async () => {
  const sp = await demoTwoWay();
  const hot: AppState = { ...sp.state, power: 40, settings: { ...sp.state.settings, coilMode: "heated" } };
  const b = build(sp, "balanced", {}, hot);
  const again = levelPatches(b.tuned, b.sim(b.tuned), b.sim);
  assert.deepEqual(again.map((p) => p?.network), nets(b.tuned));
  again.forEach((p, i) => assert.ok(Math.abs(p!.level_db - b.patches[i]!.level_db!) < 0.05));
});

/** The app's own figures for a state, over the band the tune was judged in: on axis ± (dB) and the lowest impedance (Ω). */
function shown(b: ReturnType<typeof build>, state: AppState): [number, number] {
  const r = b.sim(state);
  const y = r.f.flatMap((f, k) => (f >= b.input.range[0] && f <= b.input.range[1] && !b.input.skip?.some(([lo, hi]) => f >= lo && f <= hi) ? [20 * Math.log10(Math.hypot(r.sum![k]!.re, r.sum![k]!.im))] : []));
  return [(Math.max(...y) - Math.min(...y)) / 2, Math.min(...r.zin!.flatMap((z, k) => (r.f[k]! >= 20 && r.f[k]! <= 20000 ? [Math.hypot(z.re, z.im)] : [])))];
}

test("with coils heated by the drive the tune works from the speaker with the textbook parts in: its figures are the app's", () => {
  const sp = threeWay();
  const hot: AppState = { ...sp.state, power: 100, settings: { ...sp.state.settings, coilMode: "heated" } };
  const b = build(sp, "flat", {}, hot);
  assert.ok(b.best.improved);
  const [pm, z] = shown(b, b.tuned);
  // What is left is the coils' temperature with the tuned parts in, a little off the textbook's.
  assert.ok(Math.abs(pm - b.best.after.onAxis_pm) < 0.2, `±${pm.toFixed(2)} dB, the tuner says ±${b.best.after.onAxis_pm.toFixed(2)}`);
  assert.ok(Math.abs(z - b.best.after.minZ) < 0.2, `${z.toFixed(2)} Ω, the tuner says ${b.best.after.minZ.toFixed(2)}`);
  // From the speaker as it stood, every way full range and far hotter, the impedances it sized the parts for were not the speaker's.
  const was = tuneInput(hot, b.r, b.start, "flat", sp.file);
  const far = (i: number) => Math.max(...was.ways[i]!.zBank!.map((q, k) => Math.abs(Math.hypot(q.re, q.im) / Math.hypot(b.input.ways[i]!.zBank![k]!.re, b.input.ways[i]!.zBank![k]!.im) - 1)));
  assert.ok(far(2) > 0.05, `the tweeter's impedance is ${(100 * far(2)).toFixed(0)} % off at most`);
  // Cold or fixed coils: the result as it is, nothing simulated again.
  assert.equal(tuneBasis(sp.state, b.r, b.start, () => assert.fail("simulated again")), b.r);
});

test("no woofer is left ringing under the judged band: a driver's travel stays near the textbook's at matched levels", () => {
  // A 2.5-way with both woofers in one box at 100 W (a case of the app matrix): the second woofer's low-pass was tuned
  // onto the box's resonance, under 100 Hz where nothing is judged, and its cone went from 282 % to 598 % of Xmax.
  const state = decodeState(readFileSync(new URL("./fixtures/xo-tune-25way-shared-box.link", import.meta.url), "utf8").trim())!;
  const files = canonical(state).speaker.files ?? {};
  const sp: TuneSpeaker = { state, file: (id) => (files[id]?.packed ? unpackCurve(files[id]!.packed!).curve : null) };
  const travel = (s: AppState) => wayExcursions(s).map((e) => Math.max(0, ...Array.from(e.f, (q, k) => (q >= 20 ? e.pctXmax![k]! : 0)).filter(Number.isFinite)));
  for (const goal of ["even", "flat"] as const) {
    const b = build(sp, goal);
    assert.ok(b.best.improved, goal);
    const was = travel(b.matched);
    travel(b.tuned).forEach((v, i) => assert.ok(v < 1.35 * was[i]! || v < 10, `${goal}, way ${i}: ${was[i]!.toFixed(0)} → ${v.toFixed(0)} % of Xmax`));
  }
});

test("a way that can't be worked out: its neighbours keep the textbook's parts and its band isn't judged", () => {
  const sp = fiveWay();
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const whole = sim(sp.state);
  // The tweeter (way 3) has no response.
  const r = { ...whole, ways: whole.ways.map((w, i) => (i === 3 ? { ...w, h: null } : w)) };
  const start = startPatches(sp.state, r, plainStart(sp.state, r), sim);
  const input = tuneInput(sp.state, r, start, "flat", sp.file);
  assert.deepEqual(input.ways.map((w) => !!w.fixed), [false, false, true, false, true]);
  assert.equal(input.ways[3]!.source, null);
  const [lo, hi] = input.skip![0]!;
  assert.equal(input.skip!.length, 1);
  assert.ok(lo < 1683 / 1.4 && lo > 1683 / 1.6 && hi > 5477 * 1.4 && hi < 5477 * 1.6, `${lo}–${hi} Hz`);
  const best = tune(input);
  // Not bent to fill the hole (it was: ±46 → ±27 dB, a mid given four times the travel).
  [2, 3, 4].forEach((i) => assert.deepEqual(best.networks[i]!.filter((p) => p.kind !== "R"), start[i]!.network!.filter((p) => p.kind !== "R"), `way ${i}`));
  assert.deepEqual(best.invert.slice(2), start.slice(2).map((p) => !!p.invert));
  assert.ok(best.before.onAxis_pm < 12 && best.after.onAxis_pm <= best.before.onAxis_pm, `±${best.before.onAxis_pm.toFixed(1)} → ±${best.after.onAxis_pm.toFixed(1)} dB`);
  assert.ok(tuneWorked(best));
  // Figures with no number in them (a curve of NaN) are a tune that didn't work, never a line with NaN in it.
  assert.equal(tuneWorked({ ...best, after: { ...best.after, onAxis_pm: NaN } }), false);
  assert.equal(tuneWorked({ ...best, before: { ...best.before, window_pm: -Infinity } }), false);
});

test("L-pad off: no pad in the tuned or the textbook parts, and Match levels makes none either", async () => {
  const sp = threeWay();
  const state = setCrossover(sp.state, { pad: false });
  const b = build(sp, "flat", {}, state);
  const resistors = (s: AppState) => nets(s).flat().filter((p) => p.kind === "R");
  assert.deepEqual(resistors(b.tuned), []);
  assert.deepEqual(b.start.flatMap((p) => p.network!).filter((p) => p.kind === "R"), []);
  assert.deepEqual(resistors(b.matched), []);
  assert.ok(b.patches.some((p) => p.level_db! < -0.4), "the cut is a trim");
  assert.ok(resistors(build(sp, "flat").matched).length > 0, "and with it on there is one");
});

test("typed points hold, suggested ones may move: where the ways cross", async () => {
  const sp = await demoTwoWay();
  const typed = setCrossover(sp.state, { points: [1500] });
  const b = build(sp, "flat", {}, typed);
  assert.equal(b.input.crossings[0]!.hz, 1500);
  assert.ok(b.input.crossings[0]!.octaves < build(sp, "flat").input.crossings[0]!.octaves);
  const at = b.sim(b.tuned).crossings[0]!;
  assert.ok(Math.abs(Math.log2(at / 1500)) < 0.2, `crosses at ${Math.round(at)} Hz`);
});

test("settings: a project with none is Textbook only with today's defaults; the goal, limit, switch and tuned parts travel in both link forms", async () => {
  const sp = await demoTwoWay();
  assert.equal(sp.state.speaker.crossover.goal, undefined);
  assert.equal(goalOf(sp.state), "textbook");
  assert.equal(typedMinZ(sp.state), undefined);
  assert.equal(padAllowed(sp.state), true);
  assert.equal(goalOf(setCrossover(sp.state, { goal: "loudest" })), "textbook");
  assert.equal(typedMinZ(setCrossover(sp.state, { minZ: "4" })), undefined);
  assert.equal(typedMinZ(setCrossover(sp.state, { minZ: 0.1 })), undefined);

  const s = setCrossover(build(sp, "wide").tuned, { goal: "wide", minZ: 4, pad: false });
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    assert.equal(goalOf(back), "wide");
    assert.equal(typedMinZ(back), 4);
    assert.equal(padAllowed(back), false);
    assert.deepEqual(nets(back), nets(s));
    assert.deepEqual(back.speaker.ways.map((w) => [w.level_db, w.invert]), s.speaker.ways.map((w) => [w.level_db, w.invert]));
  }
  // Opened and saved again, a link from before goals gains nothing.
  const old = decodeState(encodeState(sp.state))!;
  assert.equal(encodeState(old), encodeState(decodeState(encodeState(old))!));
  assert.ok(!("goal" in old.speaker.crossover));
});

test("a new speaker's second way starts its crossover on Balanced; one that has a crossover keeps its own", () => {
  const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));
  const id = "sb-acoustics/sb29rdac-c000-4";
  const two = addWayStep(DEFAULT_STATE, { role: "tweeter", id, box: "none", drivers: 1 }, drv(id));
  assert.ok(typeof two !== "string");
  assert.equal(goalOf(two.state), "balanced");
  const old = { ...two.state, speaker: { ...two.state.speaker, crossover: {} } };
  const mid = "purifi/ptt4-0m04-nac-03";
  const three = addWayStep(old, { role: "mid", id: mid, box: "sealed", drivers: 1 }, drv(mid));
  assert.ok(typeof three !== "string");
  assert.equal(goalOf(three.state), "textbook");
});

test("the line and the toast say what the tune did", async () => {
  const sp = await demoTwoWay();
  const b = build(sp, "wide");
  const { before, after } = b.best;
  const line = tunedLine("wide", b.r, b.best, 10, sp.state);
  assert.equal(line, `Tuned for Wide sweet spot: on axis ±${before.onAxis_pm.toFixed(1)} → ±${after.onAxis_pm.toFixed(1)} dB · listening window ±${before.window_pm.toFixed(1)} → ±${after.window_pm.toFixed(1)} dB (estimated off axis) · lowest impedance ${after.minZ.toFixed(1)} Ω · 10 parts.`);
  const same: TuneResult = { ...b.best, improved: false };
  assert.match(tunedLine("flat", b.r, same, 8, sp.state), /^Tuned for Flattest on axis: the starting point was already the best found · on axis ±[\d.]+ dB · listening window/);
  assert.match(tunedToast("wide", sp.state, b.r, b.patches, true), /^Crossover built and tuned for Wide sweet spot\. .*Tweeter −[\d.]+ dB with an L-pad, polarity inverted\.$/);
  assert.match(tunedToast("wide", sp.state, b.r, b.patches, false), /^Crossover built\. The starting point was already the best found for Wide sweet spot\./);
  const none = { ...b.r, ways: b.r.ways.map((w, i) => (i ? { ...w, h: null } : w)) };
  assert.match(tunedLine("flat", none, same, 8, sp.state), /tweeter left out: no response yet\.$/);
  // What the figures hold for: a part changes it, the card's own settings don't.
  assert.equal(tunedFor(setCrossover(b.tuned, { goal: "flat" })), tunedFor(b.tuned));
  assert.notEqual(tunedFor(setWayXo(b.tuned, 1, { offset_mm: 5 })), tunedFor(b.tuned));
  // The cabinet's stand moves every driver against the listener.
  assert.notEqual(tunedFor({ ...b.tuned, speaker: { ...b.tuned.speaker, cabinet: { below_cm: 30 } } }), tunedFor(b.tuned));
  // The drive only counts when it heats the coils.
  const hot = { ...b.tuned, settings: { ...b.tuned.settings, coilMode: "heated" as const } };
  assert.equal(tunedFor({ ...b.tuned, power: 50 }), tunedFor(b.tuned));
  assert.notEqual(tunedFor({ ...hot, power: 50 }), tunedFor(hot));
});

test("a run: ends with the whole answer, at the time limit and on Stop with the best so far, on cancel with nothing", async () => {
  const sp = await demoTwoWay();
  const { input, best } = build(sp, "balanced");
  const run = (o: Parameters<typeof startTune>[2], then?: (r: ReturnType<typeof startTune>) => void) =>
    new Promise<{ best: TuneResult | null; ms: number } | string>((ok) => {
      const r = startTune(input, { seconds: () => {}, done: (b, ms) => ok({ best: b, ms }), error: ok }, { worker: null, ...o });
      then?.(r);
    });
  const whole = await run({});
  assert.ok(typeof whole !== "string");
  assert.deepEqual(whole.best, best, "in slices on the page: the same parts");

  // Every look at the clock takes 10 ms: the limit comes long before the search is through.
  let t = 0;
  const capped = await run({ capMs: 500, now: () => (t += 10) });
  assert.ok(typeof capped !== "string" && capped.best && capped.ms === 500);
  assert.ok(capped.best.score[1] <= capped.best.score[0] && capped.best.score[1] >= best.score[1] - 1e-9);

  const stopped = await run({}, (r) => setTimeout(r.stop, 120));
  assert.ok(typeof stopped !== "string" && stopped.best);
  assert.ok(stopped.best.networks.flat().every((p) => Number.isFinite((p.L ?? 1) + (p.C ?? 1) + (p.R ?? 1))));

  let heard = 0;
  startTune(input, { seconds: () => heard++, done: () => heard++, error: () => heard++ }, { worker: null }).cancel();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(heard, 0);
});

test("a run with a worker: its best so far is kept on Stop; an error is said; one that never loads is done on the page", async () => {
  const sp = await demoTwoWay();
  const { input, best } = build(sp, "flat");
  class Fake {
    static last: Fake;
    onmessage: ((e: { data: TuneMessage }) => void) | null = null;
    onerror: ((e: { preventDefault: () => void }) => void) | null = null;
    ended = false;
    constructor() {
      Fake.last = this;
    }
    postMessage() {}
    terminate() {
      this.ended = true;
    }
  }
  const go = () => {
    const got: unknown[] = [];
    const r = startTune(input, { seconds: () => {}, done: (b) => got.push(b), error: (m) => got.push(m) }, { worker: () => new Fake() as unknown as Worker });
    return { got, r, w: Fake.last };
  };
  const a = go();
  a.w.onmessage!({ data: { best } });
  a.r.stop();
  a.w.onmessage!({ data: { done: true } });
  assert.deepEqual(a.got, [best]);
  assert.ok(a.w.ended);
  const early = go();
  early.r.stop();
  assert.deepEqual(early.got, [null]);
  const b = go();
  b.w.onmessage!({ data: { error: "no" } });
  assert.deepEqual(b.got, ["no"]);
  const c = go();
  c.w.onerror!({ preventDefault() {} });
  for (let k = 0; k < 100 && !c.got.length; k++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(c.got, [best]);
});

// #1920: the tune of the parts that are there (no screen uses it yet).
/** Tunes a speaker's own parts as the app would, and simulates it before and after. */
function tuneParts(sp: TuneSpeaker, state: AppState, goal: TuneGoal, target: Parameters<typeof partsInput>[4] = {}) {
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const r = sim(state);
  const input = partsInput(state, r, goal, sp.file, target);
  const best = tune(input);
  const patches = partsPatches(state, r, best, sim, target);
  return { sim, r, input, best, patches, tuned: patches ? setWaysXo(state, patches) : state };
}
/** The speaker with its textbook parts, Zobels and a baffle step part in. */
function withOptions(sp: TuneSpeaker): AppState {
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const r = sim(sp.state);
  return setWaysXo(sp.state, startPatches(sp.state, r, { ...plainStart(sp.state, r), zobels: true, bsc: true }, sim));
}

test("where two ways hand over: the place with the least of either on the wrong side, or none", () => {
  const f = simFrdGrid();
  const lp = (hz: number, n = 4) => f.map((q) => -10 * Math.log10(1 + (q / hz) ** (2 * n)));
  const hp = (hz: number, n = 4) => f.map((q) => -10 * Math.log10(1 + (hz / q) ** (2 * n)));
  const near = (got: number | null, hz: number) => assert.ok(got !== null && Math.abs(Math.log2(got / hz)) < 0.02, `${got} Hz, not ${hz}`);
  near(handover(f, lp(2000), hp(2000)), 2000);
  // The two meet once more at −50 dB in the bass: that isn't it.
  near(handover(f, lp(2000).map((v, k) => (f[k]! < 90 ? -60 : v)), hp(2000).map((v, k) => (f[k]! < 80 ? -50 : v))), 2000);
  // A break-up peak above the tweeter for a sixth of an octave, past the hand-over.
  near(handover(f, lp(2000).map((v, k) => (Math.abs(Math.log2(f[k]! / 6000)) < 1 / 12 ? 3 : v)), hp(2000)), 2000);
  // A gap between them: where they are equally loud in it.
  near(handover(f, lp(1000), hp(4000)), 2000);
  // One leads everywhere, or a curve has no numbers.
  assert.equal(handover(f, lp(2000).map((v) => v + 60), hp(2000)), null);
  assert.equal(handover(f, f.map(() => 0), f.map(() => -5)), null);
  assert.equal(handover(f, f.map(() => NaN), hp(2000)), null);
});

test("a built speaker's points come from its own parts, not the card's; a pair that doesn't cross has the card's", async () => {
  const sp = await builtSpeaker("hexacore-real-3way-pr");
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const r = sim(sp.state);
  const card = crossoverPoints(sp.state, r);
  const at = playedPoints(sp.state, r);
  // With the levels matched between them, the lower way leads for half an octave below each and the upper one above it.
  // (The woofer dips under the mid once before, at 520 Hz: that is no hand-over.)
  const h = sim(setWaysXo(sp.state, levelPatches(sp.state, r, sim, { points: at.map((p) => p.hz) }))).ways.map((w) => w.h!);
  const lead = (i: number, lo: number, hi: number) => {
    const ks = r.f.flatMap((q, k) => (q >= lo && q <= hi ? [k] : []));
    return ks.reduce((a, k) => a + 20 * Math.log10(Math.hypot(h[i + 1]![k]!.re, h[i + 1]![k]!.im) / Math.hypot(h[i]![k]!.re, h[i]![k]!.im)), 0) / ks.length;
  };
  at.forEach(({ hz }, i) => assert.ok(lead(i, hz / 1.41, hz) < -1 && lead(i, hz, hz * 1.41) > 1, `${Math.round(hz)} Hz: ${lead(i, hz / 1.41, hz).toFixed(1)} and ${lead(i, hz, hz * 1.41).toFixed(1)} dB`));
  assert.ok(Math.abs(Math.log2(at[0]!.hz / card[0]!)) > 0.2, "far from the card's");
  assert.ok(at.every((p) => p.octaves < 0.1));
  // Typed points are for Build crossover: the parts still cross where they cross.
  assert.deepEqual(playedPoints(setCrossover(sp.state, { points: [300, 5000] }), r), at);
  const none = { ...r, ways: r.ways.map((w, i) => (i === 2 ? { ...w, source: null } : w)) };
  const with_ = playedPoints(sp.state, none);
  assert.equal(with_[1]!.hz, card[1]);
  assert.ok(with_[1]!.octaves > 0.1);
});

test("the parts that are there: before is the app's own figure for the speaker as it is, after is what the app then plays, nothing worse", async () => {
  const built3 = await builtSpeaker("hexacore-real-3way-pr");
  const built2 = await builtSpeaker("gf3-real-2way-sphere");
  const three = threeWay();
  for (const [name, sp, state] of [["built 3-way", built3, built3.state], ["built 2-way", built2, built2.state], ["3-way with Zobels and a baffle step", three, withOptions(three)]] as const)
    for (const goal of ["balanced", "flat"] as const) {
      const t = tuneParts(sp, state, goal);
      const { before, after } = t.best;
      assert.ok(t.best.improved, `${name}, ${goal}`);
      assert.ok(Math.abs(over(t.r, t.input.range) - before.onAxis_pm) < 0.05, `${name}: ±${over(t.r, t.input.range).toFixed(2)} dB as it is, the tuner says ±${before.onAxis_pm.toFixed(2)}`);
      assert.ok(Math.abs(over(t.sim(t.tuned), t.input.range) - after.onAxis_pm) < 0.05, `${name}: after`);
      assert.ok(after.onAxis_rms ** 2 + after.window_rms ** 2 <= before.onAxis_rms ** 2 + before.window_rms ** 2, name);
      assert.ok(after.minZ >= 0.985 * Math.min(t.input.minZ, before.minZ), `${name}: ${after.minZ.toFixed(2)} Ω`);
      after.each_rms.forEach((v, d) => assert.ok(v <= before.each_rms[d]! + 0.3 + 1e-9, `${name}: direction ${d}`));
      // The same parts in the same order; the lowest way's polarity stays.
      const plain = (s: AppState) => nets(s).map((n) => n.filter((p) => p.kind !== "R").map((p) => p.pos + p.kind));
      assert.deepEqual(plain(t.tuned), plain(state));
      assert.equal(t.tuned.speaker.ways[0]!.invert, state.speaker.ways[0]!.invert);
    }
});

test("coils heated by the drive: the parts there are tuned as they play, and the levels settle", () => {
  const sp = threeWay();
  const state = { ...withOptions(sp), power: 40, settings: { ...sp.state.settings, coilMode: "heated" as const } };
  const t = tuneParts(sp, state, "balanced");
  assert.ok(t.best.improved && Math.abs(over(t.sim(t.tuned), t.input.range) - t.best.after.onAxis_pm) < 0.3);
});

test("a tilt reaches the speaker: the ways' levels follow it, on box models and built speakers", async () => {
  const slope = (r: ReturnType<typeof simulateSpeaker>, [lo, hi]: [number, number]) => {
    const at = r.f.flatMap((q, k) => (q >= lo && q <= hi ? [[Math.log2(q), 20 * Math.log10(Math.hypot(r.sum![k]!.re, r.sum![k]!.im))] as const] : []));
    const [mx, my] = [0, 1].map((c) => at.reduce((a, p) => a + p[c]!, 0) / at.length);
    return at.reduce((a, [x, y]) => a + (x - mx!) * (y - my!), 0) / at.reduce((a, [x]) => a + (x - mx!) ** 2, 0);
  };
  const three = threeWay();
  const two = await demoTwoWay();
  const built = await builtSpeaker("gf3-real-2way-sphere");
  const hot = { ...withOptions(three), power: 40, settings: { ...three.state.settings, coilMode: "heated" as const } };
  // How close it gets is the drivers' own shape against the goal's other terms (off axis, the load), so each speaker has a limit of its own.
  // The 2-way has the farthest to go: it leans +1.5 dB/oct as it is, and stops at −0.71 for −1.
  for (const [name, sp, state, off] of [["3-way", three, withOptions(three), 0.4], ["3-way, heated coils", three, hot, 0.4], ["built 2-way", built, built.state, 0.2], ["2-way", two, withOptions(two), 0.35]] as const)
    for (const tilt of [-1, 1]) {
      const t = tuneParts(sp, state, "balanced", { tilt });
      const now = slope(t.sim(t.tuned), t.input.range);
      assert.ok(t.best.improved && Math.abs(now - tilt) < off, `${name}, ${tilt} asked: ${slope(t.r, t.input.range).toFixed(2)} → ${now.toFixed(2)} dB/oct`);
    }
});

test("a target: the typed range on one side leaves the other automatic; tilt and series reach the tuner", () => {
  const sp = threeWay();
  const r = simulateSpeaker(sp.state, { file: sp.file, angles: [] });
  const auto = partsInput(sp.state, r, "flat", sp.file);
  const typed = partsInput(sp.state, r, "flat", sp.file, { judge: [null, 9000], tilt: -1, series: "E12" });
  assert.deepEqual(typed.range, [auto.range[0], 9000]);
  assert.deepEqual([typed.tilt_db_oct, typed.series, typed.mode], [-1, "E12", "parts"]);
  assert.deepEqual([auto.tilt_db_oct, auto.series], [undefined, undefined]);
});

test("time: a 3-way with every part free has a better crossover early and ends well inside the limit", () => {
  const sp = threeWay();
  const state = withOptions(sp);
  const input = partsInput(state, simulateSpeaker(state, { file: sp.file, angles: [] }), "balanced", sp.file);
  // Processor time: a runner busy with other tests takes longer by the clock.
  const t0 = process.cpuUsage();
  let first: number | null = null;
  for (const { best, done } of tuneSteps(input)) if (first === null && best?.improved) first = done;
  const { user, system } = process.cpuUsage(t0);
  const ms = (user + system) / 1000;
  assert.ok(first !== null && first < 0.25, `first better one at ${first}`);
  // About 3 s on one slow core; the runners differ, the cap is 10 s.
  assert.ok(ms < 9000, `${Math.round(ms)} ms`);
});

test("locks, a tilt and a judged band travel in both link forms; what isn't one is left out", async () => {
  const sp = threeWay();
  const locked = withOptions(sp);
  const nets = locked.speaker.ways.map((w) => w.network.map((p, k) => (k === 0 ? { ...p, lock: true as const } : p)));
  const s = setCrossover(setWaysXo(locked, nets.map((network) => ({ network }))), { goal: "balanced", tilt: -0.5, judge: [150, null] });
  for (const link of [encodeState(s), await encodeStateShort(s)]) {
    const back = (await decodeStateAny(link))!;
    assert.deepEqual(back.speaker.ways.map((w) => w.network.map((p) => !!p.lock)), nets.map((n) => n.map((_, k) => k === 0)));
    assert.deepEqual([typedTilt(back), typedJudge(back)], [-0.5, [150, undefined]]);
  }
  const bad = setCrossover(s, { tilt: 9, judge: [5, "x"] });
  assert.deepEqual([typedTilt(bad), typedJudge(bad)], [undefined, [undefined, undefined]]);
  assert.deepEqual(typedJudge(setCrossover(s, { judge: "wide" })), [undefined, undefined]);
});

test("Build crossover and Tune parts aim at the card's target; a locked part keeps its value to the last digit", () => {
  const sp = threeWay();
  const from = setCrossover(withOptions(sp), { goal: "balanced", tilt: -1, judge: [200, 10_000] });
  const state = setWaysXo(from, from.speaker.ways.map((w) => ({ network: w.network.map((p, k) => (k === 0 ? { ...p, lock: true as const } : p)) })));
  const r = simulateSpeaker(state, { file: sp.file, angles: [] });
  const start = startPatches(state, r, plainStart(state, r));
  for (const input of [tuneInput(state, r, start, "balanced", sp.file), partsInput(state, r, "balanced", sp.file)]) assert.deepEqual([input.tilt_db_oct, input.range], [-1, [200, 10_000]]);
  const t = tuneParts(sp, state, "balanced");
  assert.ok(t.best.improved);
  t.tuned.speaker.ways.forEach((w, i) => assert.deepEqual(w.network[0], state.speaker.ways[i]!.network[0]));
  // The line on the chart: the tilt, over the band, through the response's own mean there.
  const y = sumTarget(state, r)!;
  const k = r.f.findIndex((f) => f >= 1000);
  const j = r.f.findIndex((f) => f >= 4000);
  assert.ok(Math.abs((y[j]! - y[k]!) / Math.log2(r.f[j]! / r.f[k]!) + 1) < 1e-9 && Number.isNaN(y[0]!) && Number.isNaN(y.at(-1)!));
});

test("why Tune parts waits: in the order a user can do something about it", () => {
  const sp = threeWay();
  const s = setCrossover(withOptions(sp), { goal: "balanced" });
  const r = simulateSpeaker(s, { file: sp.file, angles: [] });
  const all = (change: (p: Part) => Part) => setWaysXo(s, s.speaker.ways.map((w) => ({ network: w.network.map((p, k) => (inPad(w.network, k) ? p : change(p))) })));
  assert.equal(partsIdle(s, r), null);
  assert.equal(partsIdle(setWaysXo(s, s.speaker.ways.map(() => ({ network: [] }))), r), "No parts to tune yet");
  assert.equal(partsIdle(all((p) => ({ ...p, off: true })), r), "No parts to tune yet");
  assert.equal(partsIdle(all((p) => ({ ...p, lock: true })), r), "Every part is locked");
  assert.match(partsIdle(setCrossover(s, { goal: "textbook" }), r)!, /^Pick a goal/);
  assert.match(partsIdle(s, { ...r, ways: r.ways.map((w, i) => (i ? { ...w, h: null } : w)) })!, /^Two ways/);
  // The octave counts against the automatic end too; reversed is not a band either.
  for (const judge of [[1000, 1500], [2000, 500], [12_000, null], [null, 100]]) {
    const bad = setCrossover(s, { judge });
    assert.match(partsIdle(bad, r)!, /at least an octave/, JSON.stringify(judge));
    assert.equal(sumTarget(bad, r), null);
  }
  assert.ok(judgedBand(setCrossover(s, { judge: [1000, 2000] }), r).wide);
});

test("the line and the toast after Tune parts; a lock doesn't end the line", () => {
  const sp = threeWay();
  const s = setCrossover(withOptions(sp), { goal: "balanced" });
  const t = tuneParts(sp, s, "balanced");
  assert.match(tunedLine("balanced", t.r, t.best, 20, s, "parts"), /^Parts tuned for Balanced: on axis ±[\d.]+ → ±[\d.]+ dB · /);
  assert.match(tunedToast("balanced", s, t.r, t.patches!, true, "parts"), /^Parts tuned for Balanced\./);
  const same = { ...t.best, improved: false, after: t.best.before };
  assert.match(tunedLine("balanced", t.r, same, 20, s, "parts"), /^Nothing better found for Balanced, the parts stay as they are: on axis ±[\d.]+ dB · listening window ±[\d.]+ dB.* · lowest impedance [\d.]+ Ω · 20 parts\.$/);
  assert.equal(tunedToast("balanced", s, t.r, [], false, "parts"), "Nothing better found for Balanced: the parts stay as they are.");
  const locked = setWaysXo(s, s.speaker.ways.map((w) => ({ network: w.network.map((p) => ({ ...p, lock: true as const })) })));
  assert.equal(tunedFor(locked), tunedFor(s));
});

test("Build crossover that ends under the Lowest impedance tunes the parts it built too; still under, the line says so (#1973)", () => {
  const sp = bookshelfTwoWay();
  const run = (minZ: number | undefined) => {
    const state = setCrossover(sp.state, { goal: "balanced", pad: false, minZ });
    const b = build(sp, "balanced", { zobels: true, bsc: true }, state);
    const again = limitStep(state, b.best, b.patches, sp.file, b.sim);
    return { ...b, state, again, end: again?.end(tune(again.input)) };
  };
  const a = run(undefined);
  assert.ok(a.best.after.minZ < DEFAULT_MIN_Z, `the first tune: ${a.best.after.minZ.toFixed(2)} Ω`);
  assert.ok(a.end!.best.after.minZ >= DEFAULT_MIN_Z, `then ${a.end!.best.after.minZ.toFixed(2)} Ω`);
  assert.ok(a.end!.best.after.onAxis_rms ** 2 + a.end!.best.after.window_rms ** 2 <= a.best.after.onAxis_rms ** 2 + a.best.after.window_rms ** 2, "the response is no worse for it");
  // The line's "before" is the textbook's, and the speaker has the impedance it names.
  assert.deepEqual(a.end!.best.before, a.best.before);
  const r = a.sim(setWaysXo(a.state, a.end!.patches));
  const low = Math.min(...r.f.flatMap((f, k) => (f >= 20 && f <= 20000 ? [Math.hypot(r.zin![k]!.re, r.zin![k]!.im)] : [])));
  assert.ok(Math.abs(low - a.end!.best.after.minZ) < 0.1, `${low.toFixed(2)} Ω in the app`);
  const line = (x: typeof a) => tunedLine("balanced", x.r, x.end!.best, 9, x.state);
  assert.doesNotMatch(line(a), /under your/);
  // No answer from the second step (Stop, an error): what the first one built, and the line says it is under.
  const none = a.again!.end(null);
  assert.deepEqual([none.best, none.patches], [a.best, a.patches]);
  assert.match(tunedLine("balanced", a.r, none.best, 9, a.state), /lowest impedance 3\.0 Ω, under your 3\.2 Ω · 9 parts\.$/);
  assert.doesNotMatch(tunedLine("balanced", a.r, none.best, 9, a.state, "parts"), /under your/, "Tune parts' own line is as it was");
  // A limit these drivers can't reach.
  assert.match(line(run(8)), /, under your 8 Ω · /);
  // Met, or no goal: no second step.
  assert.equal(run(2).again, null);
  assert.equal(limitStep(setCrossover(a.state, { goal: "textbook" }), a.best, a.patches, sp.file, a.sim), null);
});

test("the baffle step's Step is kept with the parts: a tuned part shows the one it was made for after a reload (#1972)", async () => {
  const sp = await demoTwoWay();
  const b = build(sp, "balanced", { bsc: true, bscDb: 4 });
  // As a tune leaves it: the part's values moved.
  const tuned = setWaysXo(b.tuned, nets(b.tuned).map((net) => ({ network: net.map((p) => (isBsc(p) ? { ...p, R: p.R! * 1.9 } : p)) })));
  const shown = (s: AppState) => heldParts(s, b.r, savedStepOf(s)?.db ?? 4, savedStepOf(s) ? [savedStepOf(s)!] : []).bscDb;
  assert.notEqual(shown(tuned), 4, "read from the part alone");
  const s = setCrossover(tuned, keptStep(tuned, nets(tuned), 4));
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) assert.equal(shown(back), 4);
  // Changed by hand, the part says its own again; one that isn't a Step is left out.
  const byHand = setWaysXo(s, nets(s).map((net) => ({ network: net.map((p) => (isBsc(p) ? { ...p, R: p.R! * 0.4 } : p)) })));
  assert.equal(savedStepOf(byHand), null);
  for (const step of [4, null, "4", { db: "4" }, { db: 99 }, { db: 4 }]) assert.equal(savedStepOf(setCrossover(tuned, { step })), null, JSON.stringify(step));
  // Each variant has its own.
  const other = saveVariant(s);
  const changed = setCrossover(other, { step: undefined });
  assert.equal(shown(switchVariant(changed, "Variant 1")), 4);
  // Without a baffle step part nothing is written, and one that was kept goes.
  assert.deepEqual(keptStep(sp.state, [[], []], 4), {});
  assert.equal(encodeState(setCrossover(s, keptStep(s, [[], []], 4))), encodeState(tuned));
});
