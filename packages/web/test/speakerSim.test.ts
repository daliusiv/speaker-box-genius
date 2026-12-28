import { test } from "node:test";
import assert from "node:assert/strict";
import type { Curve } from "@sbg/engine";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, newWay, setWayXo, viewOf, type WayXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { reverseNulls } from "../src/systemCurves.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import type { LoadedDriver } from "../src/library.ts";

const dB = (z: { re: number; im: number }) => 20 * Math.log10(Math.hypot(z.re, z.im));
const at = (f: number[], hz: number) => f.findIndex((x) => x >= hz);

// Flat files: 90 dB at 2.83 V, no phase (minimum phase = 0), and a flat 8 Ω ZMA.
const FLAT = "a".repeat(16);
const OHMS = "b".repeat(16);
const flat: Curve = { f: [10, 100, 1000, 10000, 40000], v: [90, 90, 90, 90, 90] };
const ohms: Curve = { f: [10, 100, 1000, 10000, 40000], v: [8, 8, 8, 8, 8], phase: [0, 0, 0, 0, 0] };
const files = (id: string) => (id === FLAT ? flat : id === OHMS ? ohms : null);
/** Adding a second way turns the baffle's edge diffraction on; tests of crossover and file maths turn it back off. */
const noBaffle = (s: AppState): AppState => ({ ...s, baffle: { ...s.baffle, on: false } });
/** An ideal amplifier (Rg 0): tests of the crossover, file and box maths, apart from the source resistance (#1228). */
const ideal = (s: AppState): AppState => ({ ...s, settings: { ...s.settings, rg: 0 } });

/** Two ways on flat files at the same spot, LR2 at 2 kHz into 8 Ω. */
/** The 3-way's time over a one-way speaker's (about 48× on a laptop): a real slowdown of the multi-way path pushes it past 100×. */
const RATIO_3WAY = 100;

function lr2(invertTweeter: boolean): AppState {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const src: WayXo["source"] = { kind: "datasheet", splice_hz: null, frd: FLAT, zma: OHMS, measuredOn: "half", phase: "minimum" };
  const L = 8 / (Math.PI * 2000) * 1000; // mH
  const C = 1e6 / (4 * Math.PI * 2000 * 8); // µF
  const place = { x_cm: 10, y_cm: 10, offset_mm: 0 };
  let s = setWayXo(ideal(noBaffle(r.state)), 0, { source: src, ...place, network: [{ pos: "series", kind: "L", L, rL: 0 }, { pos: "shunt", kind: "C", C }] });
  s = setWayXo(s, 1, { source: src, ...place, invert: invertTweeter, network: [{ pos: "series", kind: "C", C }, { pos: "shunt", kind: "L", L, rL: 0 }] });
  return s;
}

test("LR2 on flat drivers: in phase it nulls at the crossover (found as a deep dip); the tweeter inverted sums flat", () => {
  const bad = simulateSpeaker(lr2(false), { file: files });
  const k = at(bad.f, 2000);
  assert.ok(dB(bad.sum![k]!) < 60, `${dB(bad.sum![k]!)}`);
  assert.equal(bad.crossings.length, 1);
  assert.ok(Math.abs(bad.crossings[0]! / 2000 - 1) < 0.03, `${bad.crossings}`);
  assert.equal(bad.dips.length, 1);
  const good = simulateSpeaker(lr2(true), { file: files });
  // (Below ~3 × Fs the woofer's in-box impedance from its box sim replaces the flat ZMA, so the check starts above.)
  for (let i = at(good.f, 300); i < at(good.f, 20000); i++) assert.ok(Math.abs(dB(good.sum![i]!) - 90) < 0.05, `${good.f[i]} Hz: ${dB(good.sum![i]!)}`);
  assert.equal(good.dips.length, 0);
  // LR2 is −6 dB per way at the crossover; the system load is the two networks in parallel.
  assert.ok(Math.abs(dB(good.ways[0]!.h![k]!) - 84) < 0.2);
  const z = good.zin![k]!;
  // At the crossover each LR2 section is 6.4 ± j12.8 Ω into 8 Ω; in parallel: 204.8 / 12.8 = 16 Ω, resistive.
  assert.ok(Math.abs(z.re - 16) < 0.05 && Math.abs(z.im) < 0.05, `${z.re} ${z.im}`);
});

test("reverse nulls (#1125): the flipped sum is the project's sum with the tweeter's polarity inverted; its dip is the listed depth", () => {
  const good = simulateSpeaker(lr2(true), { file: files });
  const flipped = simulateSpeaker(lr2(false), { file: files });
  const [n] = reverseNulls(good.f, good.ways.map((w) => w.h), good.crossings);
  assert.ok(n);
  assert.equal(n.sum.length, good.f.length);
  for (let i = at(good.f, 20); i < at(good.f, 20000); i++) {
    const a = n.sum[i]!, b = flipped.sum![i]!;
    assert.ok(Math.hypot(a.re - b.re, a.im - b.im) <= 1e-9 * Math.max(1, Math.hypot(b.re, b.im)), `${good.f[i]} Hz`);
  }
  // The curve's lowest point within a third of an octave of the crossing, against the louder way there: the text's depth.
  const hz = good.crossings[0]!;
  let lo = Infinity;
  good.f.forEach((f, i) => {
    if (f < hz / 2 ** (1 / 3) || f > hz * 2 ** (1 / 3)) return;
    lo = Math.min(lo, dB(n.sum[i]!) - Math.max(dB(good.ways[0]!.h![i]!), dB(good.ways[1]!.h![i]!)));
  });
  assert.ok(n.depthDb < -15, `${n.depthDb}`);
  assert.ok(Math.abs(lo - n.depthDb) <= 0.5, `${lo} vs ${n.depthDb}`);
});

test("muting a way takes it out of the sum, not out of the amplifier's load", () => {
  const s = lr2(true);
  const all = simulateSpeaker(s, { file: files });
  const solo = simulateSpeaker(s, { file: files, silent: new Set([s.speaker!.ways[1]!.id]) });
  const k = at(all.f, 10000);
  assert.ok(dB(solo.sum![k]!) < dB(all.sum![k]!) - 20);
  assert.deepEqual(solo.zin![k], all.zin![k]);
});

const mid: LoadedDriver = { id: "x/m", name: "Example M5", brand: "Example", nominal_ohms: 8, ts: { fs: 60, qms: 4, qes: 0.45, re: 6, sd_cm2: 86, vas_l: 8 }, xmax_mm: 4, pe_w: 60 };

test("simulated ways: one driver per volt per driver; two in parallel +6 dB, in series the same level (MTM isn't 6 dB too hot)", () => {
  const level = (drivers: 1 | 2, wiring: "parallel" | "series") => {
    const fields = { ...newWayFields(DEFAULT_STATE, mid, "sealed", drivers), wiring };
    const r = addWay(DEFAULT_STATE, "mid", fields);
    assert.ok(typeof r !== "string");
    // (No baffle: one driver's and two drivers' cabinets differ in width, and so in baffle gain at 400 Hz.)
    const res = simulateSpeaker(ideal(noBaffle(r.state)), { file: () => null, silent: new Set([r.state.speaker!.ways[0]!.id]) });
    assert.equal(res.ways[1]!.problem, null);
    assert.ok(res.ways[1]!.noDataAboveHz! > 500, "no FRD: the box model alone above the splice");
    const k = at(res.f, 400);
    return dB(res.sum![k]!);
  };
  const one = level(1, "parallel");
  const par = level(2, "parallel");
  const ser = level(2, "series");
  assert.ok(Math.abs(par - one - 6.02) < 0.1, `parallel ${par - one}`);
  assert.ok(Math.abs(ser - one) < 0.1, `series ${ser - one}`);
});

test("a way of three or more drivers sums at the bank's level, as its own tab draws it (not as two)", async () => {
  const { runDesigns, solveDriver } = await import("../src/sim.ts");
  for (const n of [3, 4]) {
    const fields = { ...newWayFields(DEFAULT_STATE, mid, "sealed", n), wiring: "parallel" as const };
    const r = addWay(DEFAULT_STATE, "mid", fields);
    assert.ok(typeof r !== "string");
    // (Rg 0: the muted woofer still loads the amplifier in System, which the mid's own tab can't know.)
    const s: AppState = { ...ideal(noBaffle(r.state)), drive: "volts", volts: 2.83 };
    const res = simulateSpeaker(s, { file: () => null, silent: new Set([s.speaker!.ways[0]!.id]) });
    const v = viewOf(s, 1);
    const tab = runDesigns(v, solveDriver(v)).find((d) => !d.compare)!.result;
    const sys = dB(res.ways[1]!.h![at(res.f, 400)]!);
    const own = tab.spl[tab.freq.findIndex((x) => x >= 400)]!;
    assert.ok(Math.abs(sys - own) < 0.15, `${n} drivers: System ${sys}, way tab ${own}`);
  }
});

test("#1340: System draws a simulated way as its own tab does, for 1–4 drivers and either cone air load (only the path to the listening point differs)", async () => {
  const { runDesigns, solveDriver } = await import("../src/sim.ts");
  // With its coil's inductance, as a database driver has.
  const drv: LoadedDriver = { ...mid, le_mh: 0.3 };
  for (const coneLoad of ["mass", "piston"] as const) {
    const gaps: number[] = [];
    for (const n of [1, 2, 3, 4]) {
      const r = addWay(DEFAULT_STATE, "mid", { ...newWayFields(DEFAULT_STATE, drv, "sealed", n), wiring: "parallel" as const });
      assert.ok(typeof r !== "string");
      const base = ideal(noBaffle(r.state));
      const s: AppState = { ...base, settings: { ...base.settings, coneLoad }, drive: "volts", volts: 2.83 };
      const res = simulateSpeaker(s, { file: () => null, silent: new Set([s.speaker!.ways[0]!.id]) });
      const v = viewOf(s, 1);
      const tab = runDesigns(v, solveDriver(v)).find((d) => !d.compare)!.result;
      // The way's sources are a little further from the listening point than its distance on axis: that much quieter.
      const w = res.ways[1]!;
      const p = w.placement;
      const ys = n > 1 ? [p.y_cm - p.spacing_cm / 2, p.y_cm + p.spacing_cm / 2] : [p.y_cm];
      const l = res.listening;
      const path = 20 * Math.log10(ys.reduce((sum, y) => sum + l.distance_m / Math.hypot((l.x_cm - p.x_cm) / 100, (l.y_cm - y) / 100, l.distance_m + w.offset_mm / 1000), 0) / ys.length);
      assert.ok(path < 0 && path > -0.2, `${path}`);
      for (const hz of [100, 400, 1000, 3000]) {
        const gap = dB(w.h![at(res.f, hz)]!) - tab.spl[tab.freq.findIndex((x) => x >= hz)]!;
        // (0.04 dB: the two grids' nearest points differ by up to 0.4 % in frequency.)
        assert.ok(Math.abs(gap - path) < 0.04, `${coneLoad}, ${n} drivers, ${hz} Hz: System − tab ${gap.toFixed(3)} dB, path ${path.toFixed(3)} dB`);
        if (hz === 400) gaps.push(gap);
      }
    }
    // The gap no longer grows with the number of drivers (it was 0.10 / 0.28 / 0.40 / 0.49 dB).
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.03, `${coneLoad}: ${gaps.map((g) => g.toFixed(3)).join(" / ")}`);
  }
});

test("System's excursion follows the way's EQ and level trim, as its response does", async () => {
  const { wayExcursions } = await import("../src/speakerSim.ts");
  const fields = newWayFields(DEFAULT_STATE, mid, "sealed", 1);
  const r = addWay(DEFAULT_STATE, "mid", fields);
  assert.ok(typeof r !== "string");
  const plain = noBaffle(r.state);
  const k = (f: ArrayLike<number>) => Array.from(f).findIndex((x) => x >= 100);
  const x0 = wayExcursions(plain)[1]!;
  const eq = [{ id: "e1", on: true, target: "all", type: "peak", freq: 100, gain_db: 6, q: 1 } as AppState["eq"][0]];
  const boosted = wayExcursions({ ...plain, eq })[1]!;
  assert.ok(Math.abs(boosted.pctXmax![k(boosted.f)]! / x0.pctXmax![k(x0.f)]! - 2) < 0.05, "+6 dB of EQ doubles the excursion");
  const trimmed = wayExcursions(setWayXo(plain, 1, { level_db: -6 }))[1]!;
  assert.ok(Math.abs(trimmed.pctXmax![k(trimmed.f)]! / x0.pctXmax![k(x0.f)]! - 0.5) < 0.01, "−6 dB of trim halves it");
});

test("a way that can't be worked out says why and stays out of the sum", () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const s = setWayXo(r.state, 1, { source: { kind: "datasheet", splice_hz: null, frd: null, zma: null, measuredOn: "half", phase: "minimum" } });
  // (No FRD: the link reader would turn that back into simulated; here it's asked for directly.)
  const res = simulateSpeaker(s, { file: () => null });
  assert.match(res.ways[1]!.problem ?? "", /FRD|driver parameters|box/);
  assert.ok(res.sum, "the woofer still sums");
  void viewOf;
});

test("the crossover side travels in links: defaults left out, values checked", async () => {
  const { canonical } = await import("../src/speaker.ts");
  const { decodeState, encodeState, compactState } = await import("../src/state.ts");
  const s = lr2(true);
  const back = canonical(decodeState(encodeState(s))!);
  assert.deepEqual(back.speaker!.ways, canonical(s).speaker!.ways);
  // A new way's crossover side is just its id and role in a link.
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const c = compactState(r.state) as { speaker: { ways: object[] } };
  assert.deepEqual(Object.keys(c.speaker.ways[1]!).sort(), ["id", "role"]);
  // Out-of-range values and unknown parts are dropped; a file source without its FRD goes back to simulated.
  const raw = JSON.parse(JSON.stringify(compactState(s)));
  raw.speaker.ways[1].network.push({ pos: "series", kind: "Q" }, { pos: "series", kind: "R", R: -5 });
  raw.speaker.ways[1].level_db = 99;
  raw.speaker.ways[0].source.frd = "nope";
  const odd = canonical(decodeState(encodeState(raw))!);
  assert.equal(odd.speaker!.ways[1]!.network.length, 3);
  assert.deepEqual(odd.speaker!.ways[1]!.network[2], { pos: "series", kind: "R" });
  assert.equal(odd.speaker!.ways[1]!.level_db, 0);
  assert.equal(odd.speaker!.ways[0]!.source.kind, "sim");
});

test("speed: a 3-way with networks simulates in well under a frame budget per change", () => {
  let s = lr2(true);
  const r = addWay(s, "mid", newWayFields(DEFAULT_STATE, mid, "sealed", 1));
  assert.ok(typeof r !== "string");
  s = r.state;
  // Timed against a one-way speaker run in the same loop, so a busy CI runner (which slowed whole
  // runs 2–8×) slows both alike: the ratio catches a real slowdown of the multi-way path, and the
  // fastest of several runs is what load rarely reaches.
  const one = DEFAULT_STATE;
  const time = (f: () => void) => {
    const t0 = performance.now();
    f();
    return performance.now() - t0;
  };
  for (let i = 0; i < 2; i++) {
    simulateSpeaker(one, { file: () => null });
    simulateSpeaker(s, { file: files, angles: [15, -15] });
  }
  const refs: number[] = [];
  const runs: number[] = [];
  for (let i = 0; i < 7; i++) {
    // 40 one-way runs take about as long as one 3-way run, so both samples see the same load.
    refs.push(time(() => {
      for (let k = 0; k < 40; k++) simulateSpeaker(one, { file: () => null });
    }));
    runs.push(time(() => simulateSpeaker(s, { file: files, angles: [15, -15] })));
  }
  const ms = Math.min(...runs);
  const ratio = (40 * ms) / Math.min(...refs);
  console.log(`# 3-way simulateSpeaker: ${ms.toFixed(1)} ms fastest, ${ratio.toFixed(1)}× a one-way speaker`);
  assert.ok(ratio < RATIO_3WAY, `${ratio.toFixed(1)}× a one-way speaker (${ms.toFixed(1)} ms)`);
});

test("default layout: centred, highest way on top, frames don't overlap; the baffle follows the woofer box's front", async () => {
  const { placements } = await import("../src/speakerSim.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, mid, "none", 1));
  assert.ok(typeof r !== "string");
  const p = placements(r.state, [530, 6.6], { width_cm: 40, height_cm: 60 });
  assert.equal(p[0]!.x_cm, 20);
  assert.ok(p[1]!.y_cm < p[0]!.y_cm, "tweeter above the woofer");
  const frame = (sd: number) => 1.3 * 2 * Math.sqrt(sd / Math.PI);
  assert.ok(p[0]!.y_cm - p[1]!.y_cm >= (frame(530) + frame(6.6)) / 2, "frames apart");
  const res = simulateSpeaker(r.state, { file: () => null });
  const v = r.state.volume;
  if (r.state.baffle.fromBox && v.shape === "box") assert.deepEqual(res.baffle, { width_cm: v.width_cm, height_cm: v.height_cm });
  // Typed positions win.
  const typed = setWayXo(r.state, 1, { x_cm: 5, y_cm: 9 });
  assert.deepEqual([placements(typed, [530, 6.6], { width_cm: 40, height_cm: 60 })[1]!.x_cm, placements(typed, [530, 6.6], { width_cm: 40, height_cm: 60 })[1]!.y_cm], [5, 9]);
});

test("excursion through each way's network, and the peak a series capacitor makes near the driver's resonance", async () => {
  const { wayExcursions } = await import("../src/speakerSim.ts");
  // 1 W into the mid's own 6 Ω (√6 V): watts now take the woofer's Re for every way (#791), so drive in volts.
  const base = { ...DEFAULT_STATE, drive: "volts" as const, volts: Math.sqrt(6) };
  const r = addWay(base, "mid", newWayFields(base, mid, "sealed", 1));
  assert.ok(typeof r !== "string");
  const plain = wayExcursions(r.state);
  assert.equal(plain.length, 2);
  assert.ok(plain[1]!.pctXmax && plain[1]!.pctXmax.length > 100);
  assert.equal(plain[1]!.peak, null, "no network, no network peak");
  // A small series capacitor (high-pass) a little above the mid's in-box resonance: it rings with the driver's impedance peak.
  const s = setWayXo(r.state, 1, { network: [{ pos: "series", kind: "C", C: 150 }] });
  const ex = wayExcursions(s);
  assert.ok(ex[1]!.peak, "excursion peak found");
  assert.ok(ex[1]!.peak!.ratio >= 1.3);
});

test("a file's own phase (makers', VituixCAD's way) is placed by the Layout; timed on the listening axis it isn't", () => {
  const PH = "d".repeat(16);
  const withPhase: Curve = { ...flat, phase: flat.f.map(() => 0) };
  const file = (id: string) => (id === PH ? withPhase : id === OHMS ? ohms : null);
  const two = (phase: WayXo["source"]["phase"]) => {
    const r = addWay(DEFAULT_STATE, "tweeter", newWay());
    assert.ok(typeof r !== "string");
    const src: WayXo["source"] = { kind: "datasheet", splice_hz: null, frd: PH, zma: OHMS, measuredOn: "speaker", phase };
    // The woofer 60 cm under the dome, heard 1 m away on the dome's axis: 16.6 cm further.
    let s = setWayXo(r.state, 0, { source: src, x_cm: 20, y_cm: 70, offset_mm: null });
    s = setWayXo(s, 1, { source: src, x_cm: 20, y_cm: 10, offset_mm: null });
    return simulateSpeaker({ ...ideal(s), baffle: { ...s.baffle, on: false }, speaker: { ...s.speaker!, listening: { distance_m: 1, x_cm: 20, y_cm: 10 } } }, { file });
  };
  const fromFile = two("file");
  const timed = two("timed");
  // Half a wavelength at 343.2 / (2 × 0.1662) ≈ 1033 Hz: the two cancel there when the path counts.
  const k = at(fromFile.f, 1033);
  assert.ok(dB(fromFile.sum![k]!) < dB(fromFile.sum![at(fromFile.f, 200)]!) - 15, `${dB(fromFile.sum![k]!)}`);
  assert.ok(Math.abs(dB(timed.sum![k]!) - 96.02) < 0.05, `${dB(timed.sum![k]!)}`);
  // No estimated acoustic offset on top of a file's own phase.
  assert.equal(fromFile.ways[0]!.offset_mm, 0);
});

test("links from before the phase choice: “includes timing” on reads as timed, off as minimum", async () => {
  const { speakerFrom } = await import("../src/speaker.ts");
  const way = (includesTiming: boolean) => ({ id: "w1", role: "woofer", source: { kind: "datasheet", frd: "e".repeat(16), includesTiming } });
  const read = (t: boolean) => speakerFrom({ ways: [way(t), { id: "w2", role: "tweeter" }], others: [{}] }, () => newWay())?.ways[0]?.source.phase;
  assert.equal(read(true), "timed");
  assert.equal(read(false), "minimum");
});

test("past a file's ends its own slope carries on (as in VituixCAD), never rising away from the file", () => {
  const STEEP = "c".repeat(16);
  const f: number[] = [];
  for (let x = 500; x <= 20000; x *= 2 ** (1 / 48)) f.push(x);
  // A dome's file from 500 Hz: 18 dB/octave below 1 kHz, flat above, and rising 3 dB/octave in its last octave.
  const steep: Curve = { f, v: f.map((x) => (x < 1000 ? 90 - 18 * Math.log2(1000 / x) : x > 10000 ? 90 + 3 * Math.log2(x / 10000) : 90)) };
  const file = (id: string) => (id === STEEP ? steep : id === OHMS ? ohms : null);
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const src: WayXo["source"] = { kind: "datasheet", splice_hz: null, frd: STEEP, zma: OHMS, measuredOn: "half", phase: "minimum" };
  const s = setWayXo(noBaffle(r.state), 1, { source: src, x_cm: 10, y_cm: 10, offset_mm: 0 });
  const res = simulateSpeaker(s, { file });
  const h = res.ways[1]!.h!;
  const lvl = (hz: number) => dB(h[at(res.f, hz)]!);
  // 18 dB/octave on below 500 Hz (it was a fixed 12): 2 octaves down is 36 dB under 500 Hz's level.
  assert.ok(Math.abs(lvl(500) - lvl(125) - 36) < 1, `${lvl(500) - lvl(125)}`);
  // The rising top isn't carried past 20 kHz: held level.
  assert.ok(Math.abs(lvl(30000) - lvl(19900)) < 0.3, `${lvl(30000) - lvl(19900)}`);
});

test("2.5-way: two equal woofers sharing a box each act in half of it, like one way with both drivers in that box", async () => {
  const { sharedBoxShares, wayExcursions } = await import("../src/speakerSim.ts");
  const wayOf = (n: 1 | 2) => newWayFields(DEFAULT_STATE, mid, "sealed", n);
  const one = { ...DEFAULT_STATE, ...wayOf(1) };
  const r = addWay(one, "woofer", { ...wayOf(1), designs: one.designs });
  assert.ok(typeof r !== "string");
  const shared = setWayXo(ideal(noBaffle(r.state)), 1, { sharesBoxWith: r.state.speaker!.ways[0]!.id });
  assert.deepEqual(sharedBoxShares(shared), [0.5, 0.5]);
  assert.deepEqual(sharedBoxShares(r.state), [1, 1]);
  const a = simulateSpeaker(shared, { file: () => null });
  // The same box with both drivers in one way (in parallel), and a muted second way so there's a speaker.
  const both = addWay({ ...DEFAULT_STATE, ...wayOf(2), designs: one.designs }, "tweeter", newWay());
  assert.ok(typeof both !== "string");
  const b = simulateSpeaker(ideal(noBaffle(both.state)), { file: () => null });
  // (Each way's response carries its own baffle step at its own place, so the response check stays low.)
  for (const hz of [30, 50, 80]) {
    const k = at(a.f, hz);
    const pair = dB({ re: a.ways[0]!.h![k]!.re + a.ways[1]!.h![k]!.re, im: a.ways[0]!.h![k]!.im + a.ways[1]!.h![k]!.im });
    assert.ok(Math.abs(pair - dB(b.ways[0]!.h![k]!)) < 0.1, `${hz} Hz: ${pair} vs ${dB(b.ways[0]!.h![k]!)}`);
  }
  // Cone excursion: the same shape as two drivers in the box (the drive differs by a constant, the load halving).
  // With the whole box each, the bass excursion was ~1.6× too high relative to 150 Hz.
  const xa = wayExcursions(shared)[0]!, xb = wayExcursions(ideal(noBaffle(both.state)))[0]!;
  const k0 = at(Array.from(xa.f), 150), ratio = xa.pctXmax![k0]! / xb.pctXmax![k0]!;
  for (let i = 0; i < xa.f.length; i++) if (xa.f[i]! < 300) assert.ok(Math.abs(xa.pctXmax![i]! / xb.pctXmax![i]! / ratio - 1) < 0.02, `${xa.f[i]} Hz`); // (box loss models differ by ~1 % at 10 Hz)
});

test("Filter (#1012): each way's electrical transfer, with level and polarity; times the driver it is the way's response", () => {
  const r = simulateSpeaker(lr2(true), { file: files });
  const k = at(r.f, 2000);
  const [w, t] = r.ways;
  // LR2 into 8 Ω: −6 dB per way at the crossover; two octaves out, 1 / (1 + 16) = −24.6 dB.
  assert.ok(Math.abs(dB(w!.filter![k]!) + 6) < 0.2, `${dB(w!.filter![k]!)}`);
  assert.ok(Math.abs(dB(t!.filter![k]!) + 6) < 0.2, `${dB(t!.filter![k]!)}`);
  const k8 = at(r.f, 8000);
  assert.ok(Math.abs(dB(w!.filter![k8]!) + 24.6) < 0.6, `${dB(w!.filter![k8]!)}`);
  // Inverted: the tweeter's filter is its network's transfer times −1.
  const tt = t!.transfer![k8]!, tf = t!.filter![k8]!;
  assert.ok(Math.abs(tf.re + tt.re) < 1e-9 && Math.abs(tf.im + tt.im) < 1e-9);
  // The way's response is the driver times its filter (placement then only delays it): the Filter chart and Speaker response agree.
  r.ways.forEach((x) => x.h!.forEach((h, i) => {
    const want = dB(x.source![i]!) + dB(x.filter![i]!);
    if (Number.isFinite(want) && want > 0) assert.ok(Math.abs(dB(h) - want) < 0.05, `${x.name} ${r.f[i]} Hz: ${dB(h)} vs ${want}`);
  }));
  // A level cut moves the filter by the same dB.
  const cut = simulateSpeaker(setWayXo(lr2(true), 1, { level_db: -3 }), { file: files });
  assert.ok(Math.abs(dB(cut.ways[1]!.filter![k8]!) - dB(tf) + 3) < 1e-9);
});

test("#1189: with one way, System works on the cabinet Build would make for the box, before Build has linked it", async () => {
  const { asBuilt, systemCabinet } = await import("../src/sim.ts");
  const { cabinetDepthCm } = await import("../src/speakerDirectivity.ts");
  const s = DEFAULT_STATE;
  // The demo: the calculator's own 40 × 50 × 45 cm isn't linked to the box in the speaker.
  assert.equal(s.volume.link, "none");
  assert.deepEqual([s.volume.width_cm, s.volume.height_cm, s.volume.depth_cm], [40, 50, 45]);
  const built = asBuilt(s);
  assert.notEqual(built.volume.link, "none");
  const before = simulateSpeaker(s, { file: () => null });
  // System's front and depth are Build's cabinet for the box (to the 0.1 cm it shows), not the calculator's default…
  const near = (x: number, y: number) => assert.ok(Math.abs(x - y) <= 0.05, `${x} vs ${y}`);
  near(before.baffle.width_cm, built.volume.width_cm);
  near(before.baffle.height_cm, built.volume.height_cm);
  assert.equal(cabinetDepthCm(s), built.volume.depth_cm);
  assert.ok(Math.abs(before.baffle.width_cm - 40) > 1);
  // …and the same once Build has linked it: opening Build no longer moves System's cabinet.
  const after = simulateSpeaker(built, { file: () => null });
  assert.deepEqual(after.baffle, before.baffle);
  assert.equal(cabinetDepthCm(built), cabinetDepthCm(s));
  // Only the cabinet's size is taken: the project itself isn't linked by looking at System.
  assert.equal(systemCabinet(s).link, built.volume.link);
  assert.equal(s.volume.link, "none");
  // A size somebody typed (an old link, the baffle step guide's 20 × 32 cm bookshelf) stays as typed.
  const typed: AppState = { ...s, volume: { ...s.volume, width_cm: 20, height_cm: 32 } };
  assert.deepEqual(simulateSpeaker(typed, { file: () => null }).baffle, { width_cm: 20, height_cm: 32 });
  assert.equal(systemCabinet(typed), typed.volume);
  assert.equal(cabinetDepthCm(typed), 45);
  // So does the default with a driver placed on it (a v1.4.0 link with Baffle step on).
  const placed: AppState = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, x_cm: 20, y_cm: 15 })) } };
  assert.deepEqual(simulateSpeaker(placed, { file: () => null }).baffle, { width_cm: 40, height_cm: 50 });
});

test("Rg (#1228): one amplifier's source resistance in front of every way's network, against what the amplifier sees", () => {
  const rg = 0.5;
  const base = simulateSpeaker(lr2(true), { file: files });
  const r = simulateSpeaker({ ...lr2(true), settings: { ...lr2(true).settings, rg } }, { file: files });
  for (let k = 0; k < r.f.length; k++) {
    const z = base.zin![k]!;
    const want = dB(z) - dB({ re: z.re + rg, im: z.im });
    r.ways.forEach((w, j) => {
      const got = dB(w.filter![k]!) - dB(base.ways[j]!.filter![k]!);
      assert.ok(Math.abs(got - want) < 1e-9, `${w.name} ${r.f[k]} Hz`);
      assert.ok(Math.abs(dB(w.h![k]!) - dB(base.ways[j]!.h![k]!) - want) < 1e-9);
    });
  }
  // Well below the crossover the tweeter's network takes nothing: the woofer sees 8 Ω behind 0.5 Ω, 20·log(8 / 8.5) dB, as its own tab has it.
  const k = at(r.f, 150);
  assert.ok(Math.abs(dB(r.ways[0]!.h![k]!) - dB(base.ways[0]!.h![k]!) - 20 * Math.log10(8 / 8.5)) < 0.01);
  // What the amplifier sees is the networks alone (Rg is the amplifier's).
  assert.deepEqual(r.zin, base.zin);
});

test("#1299, #1662: one way in System is its own tab's level with Watts “Into coil + cable”, Rg and a hot coil, set or heated by the drive", async () => {
  const { runDesigns, solveDriver, systemVoltsOf } = await import("../src/sim.ts");
  const { speakerDesign } = await import("../src/speaker.ts");
  const { SYSTEM_VOLTS } = await import("../src/speakerSim.ts");
  for (const driveModel of ["winisd", "circuit"] as const)
    for (const rg of [0, 0.5])
      for (const coil of [{}, { coilMode: "fixed" as const, coilTemp_C: 100 }, { coilMode: "heated" as const }]) {
        const s: AppState = { ...noBaffle(DEFAULT_STATE), drive: "watts", power: "coilMode" in coil && coil.coilMode === "heated" ? 200 : 1, settings: { ...DEFAULT_STATE.settings, rg, driveModel, ...coil } };
        const res = simulateSpeaker(s, { file: () => null });
        const v = viewOf(s, 0);
        const tab = runDesigns(v, solveDriver(v)).find((d) => d.design.id === speakerDesign(v, s.speaker.ways[0]!.inSpeaker)!.id)!.result;
        const w = res.ways[0]!;
        const p = w.placement;
        const l = res.listening;
        const path = 20 * Math.log10(l.distance_m / Math.hypot((l.x_cm - p.x_cm) / 100, (l.y_cm - p.y_cm) / 100, l.distance_m + w.offset_mm / 1000));
        const level = 20 * Math.log10(systemVoltsOf(s) / SYSTEM_VOLTS);
        for (const hz of [30, 60, 200]) {
          const k = at(res.f, hz);
          // The tab's curve at System's frequency (the two grids differ), log-interpolated.
          const j = tab.freq.findIndex((x) => x >= res.f[k]!);
          const t = Math.log(res.f[k]! / tab.freq[j - 1]!) / Math.log(tab.freq[j]! / tab.freq[j - 1]!);
          const want = tab.spl[j - 1]! + t * (tab.spl[j]! - tab.spl[j - 1]!);
          const gap = dB(w.h![k]!) + level - path - want;
          assert.ok(Math.abs(gap) < 0.02, `${driveModel}, Rg ${rg}, ${JSON.stringify(coil)}, ${hz} Hz: System − tab ${gap.toFixed(3)} dB`);
        }
      }
});

test("#1662: with the coil heated by the drive, System hears more drive, less network and less level as a hotter or cooler coil", async () => {
  const at60 = (s: AppState) => {
    const r = simulateSpeaker(s, { file: () => null });
    return dB(r.ways[0]!.h![at(r.f, 60)]!);
  };
  const base = noBaffle(DEFAULT_STATE);
  const of = (power: number, coilMode: "cold" | "heated", level_db = 0, ohm = 0): AppState => ({
    ...base,
    drive: "watts",
    power,
    settings: { ...base.settings, coilMode },
    speaker: { ...base.speaker, ways: base.speaker.ways.map((w) => ({ ...w, level_db, network: ohm ? [{ id: "r", pos: "series" as const, kind: "R" as const, R: ohm }] : [] })) } as AppState["speaker"],
  });
  // What the heat costs (dB): System's charts scale with the drive, so only the coil differs.
  const lost = (power: number, level_db = 0, ohm = 0) => at60(of(power, "cold", level_db, ohm)) - at60(of(power, "heated", level_db, ohm));
  assert.ok(lost(1) < 0.05);
  assert.ok(lost(200) > 0.3, `${lost(200)} dB at 200 W`);
  assert.ok(lost(400) > lost(200));
  assert.ok(lost(200, -10) < lost(200) / 3, "a way turned down 10 dB stays cooler");
  assert.ok(lost(200, 0, 8) < lost(200) / 2, "a resistor in line keeps the coil cooler");
});

test("#1662, #1850: a way on a file loses the level its hot coil costs (heated by the drive, or Fixed), as its simulation does; the network works into the hot coil", () => {
  type Coil = "cold" | "heated" | "fixed";
  const of = (coilMode: Coil, kind: "sim" | "datasheet", zma: string | null, network: WayXo["network"] = []): AppState => {
    const s: AppState = { ...ideal(noBaffle(DEFAULT_STATE)), drive: "watts", power: 200 };
    const source = kind === "sim" ? s.speaker.ways[0]!.source : ({ kind, splice_hz: null, frd: FLAT, zma, measuredOn: "half", phase: "minimum" } as WayXo["source"]);
    return setWayXo({ ...s, settings: { ...s.settings, coilMode, coilTemp_C: 120 } }, 0, { source, network });
  };
  const run = (...a: Parameters<typeof of>) => simulateSpeaker(of(...a), { file: files });
  for (const mode of ["heated", "fixed"] as const) {
    const lost = (hz: number, ...a: ["sim" | "datasheet", string | null, WayXo["network"]?]) => {
      const c = run("cold", ...a), h = run(mode, ...a);
      return dB(c.ways[0]!.h![at(c.f, hz)]!) - dB(h.ways[0]!.h![at(h.f, hz)]!);
    };
    for (const hz of [60, 200, 1000]) {
      assert.ok(lost(hz, "sim", null) > 0.1, `${hz} Hz: ${lost(hz, "sim", null)}`);
      assert.ok(Math.abs(lost(hz, "datasheet", null) - lost(hz, "sim", null)) < 1e-6, `${hz} Hz`);
    }
    // Behind a coil in line the hot way is quieter too, not louder into its higher impedance.
    const choke: WayXo["network"] = [{ pos: "series", kind: "L", L: 1.5, rL: 0 }];
    for (const zma of [null, OHMS]) for (const hz of [300, 1000, 2000, 8000]) assert.ok(lost(hz, "datasheet", zma, choke) > 0, `${hz} Hz, ${zma ? "ZMA" : "no ZMA"}: ${lost(hz, "datasheet", zma, choke)}`);
    // A ZMA's 8 Ω rises by the hot coil's extra ohms, as the simulated coil does.
    const rise = (zma: string | null) => {
      const c = run("cold", "datasheet", zma), h = run(mode, "datasheet", zma);
      const k = at(c.f, 1000);
      return h.ways[0]!.zBank![k]!.re - c.ways[0]!.zBank![k]!.re;
    };
    assert.ok(rise(null) > 0.1);
    assert.ok(Math.abs(rise(OHMS) - rise(null)) < 1e-6);
    assert.ok(Math.abs(lost(1000, "datasheet", OHMS) - 20 * Math.log10((8 + rise(OHMS)) / 8)) < 1e-3, "8 Ω over the hot coil's ohms");
  }
});
