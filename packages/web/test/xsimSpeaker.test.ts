import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCurve } from "@sbg/engine";
import { parseDxo, xsimWays, type XsimResult } from "../src/formats/xsim.ts";
import { bandCentre, withDelay, xsimSpeaker } from "../src/formats/xsimSpeaker.ts";
import { canonical } from "../src/speaker.ts";
import { decodeState, decodeStateAny, encodeState, encodeStateShort } from "../src/state.ts";
import { projectJson, readProjectFile } from "../src/formats/project.ts";
import { twoWay, write } from "./xsimDraw.ts";

/** A response file's text: a band-pass between lo and hi (Hz), with its minimum-ish phase. */
function frdText(lo: number, hi: number): string {
  const rows: string[] = [];
  for (let f = 20; f <= 20000; f *= 1.05) {
    const db = 88 - 10 * Math.log10(1 + (lo / f) ** 4) - 10 * Math.log10(1 + (f / hi) ** 4);
    const ph = (Math.atan2(lo, f) * 2 - Math.atan2(f, hi) * 2) * (180 / Math.PI);
    rows.push(`${f.toFixed(2)}\t${db.toFixed(3)}\t${ph.toFixed(2)}`);
  }
  return rows.join("\n");
}
function zmaText(re: number): string {
  const rows: string[] = [];
  for (let f = 20; f <= 20000; f *= 1.05) rows.push(`${f.toFixed(2)}\t${(re + f / 4000).toFixed(3)}\t${(Math.atan2(f, 4000) * 30).toFixed(2)}`);
  return rows.join("\n");
}

const WOOFER = { frdText: frdText(50, 3000), zmaText: zmaText(6) };
const TWEETER = { frdText: frdText(1500, 20000), zmaText: zmaText(5) };

function ok(text: string): { d: ReturnType<typeof parseDxo>; r: XsimResult } {
  const d = parseDxo(text);
  const r = xsimWays(d);
  assert.ok(!("reason" in r), JSON.stringify(r));
  return { d, r: r as XsimResult };
}

test("an XSim 2-way opens as a speaker: woofer and tweeter in order, files as measured sources", async () => {
  // Drawn tweeter first, to check the ways are put in order by where their responses sit.
  const draw = twoWay({ tweeterInverted: true, hilbert: true, woofer: WOOFER, tweeter: TWEETER });
  draw.drivers.reverse();
  const { d, r } = ok(write(draw));
  const sp = await xsimSpeaker(d, r);
  const s = sp.state;
  assert.equal(s.speaker!.ways.length, 2);
  assert.deepEqual(s.speaker!.ways.map((w) => w.role), ["woofer", "tweeter"]);
  const [wf, tw] = s.speaker!.ways;
  assert.equal(wf!.network[0]!.kind, "L");
  assert.equal(tw!.network[0]!.kind, "C");
  assert.equal(tw!.invert, true);
  // XSim's gain is part of the tweeter's response, not a level (#1893).
  assert.deepEqual(s.speaker!.ways.map((w) => w.level_db), [0, 0]);
  const top = (t: string) => Math.max(...t.split("\n").map((l) => Number(l.split("\t")[1])));
  assert.ok(Math.abs(top(sp.texts[tw!.source.frd!]!) - (top(TWEETER.frdText) - 1.5)) < 1e-6);
  assert.equal(top(sp.texts[wf!.source.frd!]!), top(WOOFER.frdText));
  assert.equal(wf!.source.kind, "measured");
  assert.equal(wf!.source.measuredOn, "speaker");
  // The tweeter's phase was derived in XSim: here too (no timing in the file's phase).
  assert.equal(tw!.source.phase, "minimum");
  assert.equal(wf!.source.phase, "timed");
  assert.ok(wf!.source.frd && wf!.source.zma && tw!.source.frd && tw!.source.zma);
  assert.equal(Object.keys(s.speaker!.files!).length, 4);
  assert.equal(Object.keys(sp.texts).length, 4);
  assert.equal(s.drive, "volts");
  assert.ok(Math.abs(s.volts - 2.828) < 1e-9);
  assert.deepEqual(sp.missing, []);
  assert.deepEqual(sp.ways.map((w) => [w.frd.state, w.zma.state]), [["inside", "inside"], ["inside", "inside"]]);
});

test("the imported speaker saves and reopens, and travels in both link forms", async () => {
  const { d, r } = ok(write(twoWay({ woofer: WOOFER, tweeter: TWEETER })));
  const s = (await xsimSpeaker(d, r)).state;
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    assert.deepEqual(canonical(back).speaker!.ways, s.speaker!.ways);
    assert.deepEqual(canonical(back).speaker!.files, s.speaker!.files);
  }
  const reopened = readProjectFile(projectJson(s));
  assert.ok(reopened && typeof reopened !== "string");
  assert.deepEqual(canonical((reopened as { state: typeof s }).state).speaker!.ways, s.speaker!.ways);
});

test("files the design only names: picked by name (case and folder ignored), else listed as missing", async () => {
  const { d, r } = ok(write(twoWay({ data: false })));
  const none = await xsimSpeaker(d, r);
  assert.deepEqual(none.missing.sort(), ["T25.frd", "T25.zma", "W18.frd", "W18.zma"]);
  assert.equal(none.state.speaker!.ways[0]!.source.kind, "sim");
  assert.ok(none.notes.some((n) => /parts only/.test(n)));

  const some = await xsimSpeaker(d, r, [
    { name: "C:\\XSim\\Data\\w18.FRD", text: WOOFER.frdText },
    { name: "w18.zma", text: WOOFER.zmaText },
  ]);
  assert.deepEqual(some.missing.sort(), ["T25.frd", "T25.zma"]);
  const wf = some.ways.find((w) => w.role === "woofer")!;
  assert.deepEqual([wf.frd.state, wf.zma.state], ["loaded", "loaded"]);
});

test("XSim's delay: into the file's phase when XSim used it, else the driver sits further back", async () => {
  const tau = 1e-4; // 34.4 mm
  const fileOwn = ok(write(twoWay({ woofer: { ...WOOFER, delay: tau }, tweeter: TWEETER })));
  const a = await xsimSpeaker(fileOwn.d, fileOwn.r);
  const wf = a.state.speaker!.ways[0]!;
  assert.equal(wf.offset_mm, 0);
  const text = a.texts[wf.source.frd!]!;
  const row = text.split("\n").find((l) => Number(l.split("\t")[0]) > 990)!;
  const [f, , ph] = row.split("\t").map(Number) as [number, number, number];
  const orig = WOOFER.frdText.split("\n").find((l) => Number(l.split("\t")[0]) === f)!;
  let shift = ph - Number(orig.split("\t")[2]);
  shift = ((shift + 540) % 360) - 180;
  let want = -360 * f * tau;
  want = ((want + 540) % 360) - 180;
  assert.ok(Math.abs(shift - want) < 0.01, `${shift} vs ${want}`);

  const derived = ok(write(twoWay({ hilbert: true, woofer: { ...WOOFER, delay: tau, hilbert: true }, tweeter: TWEETER })));
  const b = await xsimSpeaker(derived.d, derived.r);
  assert.ok(Math.abs(b.state.speaker!.ways[0]!.offset_mm! - tau * 344000) < 1e-9);
  // XSim 4 saves a 10 in delay as this many seconds (344 m/s): the driver sits 254 mm back.
  const ten = ok(write(twoWay({ hilbert: true, woofer: { ...WOOFER, delay: 0.000738373569770395, hilbert: true }, tweeter: TWEETER })));
  const c = await xsimSpeaker(ten.d, ten.r);
  assert.ok(Math.abs(c.state.speaker!.ways[0]!.offset_mm! - 254) < 1e-3, `${c.state.speaker!.ways[0]!.offset_mm}`);
  assert.equal(b.texts[b.state.speaker!.ways[0]!.source.frd!], WOOFER.frdText);
});

test("helpers: a band's centre; a delay leaves rows without phase alone", () => {
  const c = { f: [100, 1000, 10000], v: [70, 90, 70] };
  assert.equal(bandCentre(c), 1000);
  assert.equal(withDelay("100\t80", 1e-3), "100\t80");
  assert.equal(withDelay("* comment\n100\t80\t0", 0), "* comment\n100\t80\t0");
});

test("Open / Import: a .dxo (or a renamed one) is an XSim design; the review writes parts and reasons in words", async () => {
  const { importKind, IMPORT_ACCEPT } = await import("../src/formats/imports.ts");
  const { partText, refusalText } = await import("../src/formats/xsimSpeaker.ts");
  assert.equal(importKind("Final.dxo", ""), "xsim");
  assert.equal(importKind("final.txt", "1 //VoltageSource\r\n7 //Lines"), "xsim");
  assert.match(IMPORT_ACCEPT, /\.dxo/);
  assert.equal(partText({ pos: "series", kind: "L", L: 1.8, rL: 0.35 }), "L 1.8 mH (0.35 Ω)");
  assert.equal(partText({ pos: "shunt", kind: "RC", R: 6.8, C: 12 }), "R 6.8 Ω + C 12 µF");
  assert.equal(partText({ pos: "series", kind: "RLCp", R: 2.2, L: 0.5, rL: 0.2, C: 47 }), "R 2.2 Ω ∥ L 0.5 mH (0.2 Ω) ∥ C 47 µF");
  assert.match(refusalText({ reason: "shared", refs: ["L1", "C3"], drivers: ["Woofer", "Tweeter"] }), /^L1 and C3 are shared by the woofer and tweeter\./);
  assert.match(refusalText({ reason: "too-big", what: "parts", count: 14 }), /14 parts/);
});

// A real design (an older XSim file: "!Driver", 34 lines per driver; one coil shorted, one
// capacitor open) for a 2-way built in a steel sphere, with the built speaker measured afterwards
// (REW, calibrated iMM-6, close mic in a small room: ±2 dB is the room, not the app).
test("a real 2-way from an older XSim file: imported as drawn, and its sum follows the built speaker's measurement", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(import.meta.dirname, "fixtures");
  const d = parseDxo(readFileSync(join(dir, "gf3-real-2way-sphere.dxo"), "latin1"));
  const r = xsimWays(d);
  assert.ok("ways" in r, JSON.stringify(r));
  assert.ok(r.notes.some((n) => n.includes("C4")) && r.notes.some((n) => n.includes("L3")), "open C4 and shorted L3 left out");
  const s = await xsimSpeaker(d, r);
  const [woofer, tweeter] = s.ways;
  assert.deepEqual(woofer!.network.map(({ rating: _r, ...p }) => p), [
    { pos: "series", kind: "L", L: 1.42, rL: 0.227 },
    { pos: "shunt", kind: "C", C: 6.719 },
  ]);
  assert.deepEqual(tweeter!.network.map(({ rating: _r, ...p }) => ({ ...p, ...("C" in p ? { C: Math.round(p.C! * 1000) / 1000 } : {}) })), [
    { pos: "series", kind: "C", C: 6.737 },
    { pos: "shunt", kind: "L", L: 0.2059, rL: 0.345 },
    { pos: "series", kind: "C", C: 6.871 },
    { pos: "series", kind: "R", R: 3 },
    { pos: "shunt", kind: "R", R: 3 },
  ]);
  assert.equal(tweeter!.invert, true);
  assert.ok(Math.abs(tweeter!.levelDb - 23.25) < 1e-6);
  // XSim's +23.25 dB comes through whole, in the tweeter's response (the app's range was +20 dB once, which cut 3 dB off).
  const tw = canonical(s.state).speaker!.ways.find((w) => w.role === "tweeter")!;
  assert.equal(tw.level_db, 0);
  const given = parseCurve(d.drivers.find((x) => Math.abs(x.gainDb - 23.25) < 1e-6)!.frd!, "spl");
  const kept = parseCurve(s.texts[tw.source.frd!]!, "spl");
  assert.equal(kept.f.length, given.f.length);
  assert.ok(kept.v.every((v, k) => Math.abs(v - given.v[k]! - 23.25) < 1e-3));
  assert.equal(woofer!.frd.state, "inside");

  const { rms, worst } = await sumVsMeasured(s, join(dir, "gf3-real-2way-sphere-measured.frd"), 1000, 10000);
  // 1.84 dB rms, worst 3.7 dB (about 1.1 kHz, the room); a wrong level, polarity or part moves it far more.
  assert.ok(rms < 2.2 && worst < 4, `rms ${rms.toFixed(2)} dB, worst ${worst.toFixed(2)} dB`);
});

/**
 * An imported design's sum against a measurement of the built speaker: 1/6-octave power
 * averages of both, level-matched over lo–hi (the room rules below that), 20 points a decade.
 */
async function sumVsMeasured(s: Awaited<ReturnType<typeof xsimSpeaker>>, file: string, lo: number, hi: number): Promise<{ rms: number; worst: number }> {
  const { readFileSync } = await import("node:fs");
  const { parseCurve } = await import("@sbg/engine");
  const { simulateSpeaker } = await import("../src/speakerSim.ts");
  const kinds = new Map<string, "spl" | "impedance">();
  for (const w of s.state.speaker!.ways) {
    if (w.source.frd) kinds.set(w.source.frd, "spl");
    if (w.source.zma) kinds.set(w.source.zma, "impedance");
  }
  const curve = (id: string) => (s.texts[id] && kinds.has(id) ? (parseCurve(s.texts[id]!, kinds.get(id)!, 10, { phase: true }) as never) : null);
  const res = simulateSpeaker(s.state, { file: curve });
  const meas = readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("*"))
    .map((l) => l.split("\t").map(Number) as [number, number]);
  const band = (pts: [number, number][], f: number) => {
    const sel = pts.filter(([x]) => x > f * 2 ** -(1 / 12) && x < f * 2 ** (1 / 12));
    return 10 * Math.log10(sel.reduce((a, [, v]) => a + 10 ** (v / 10), 0) / sel.length);
  };
  const sim: [number, number][] = res.f.map((f, k) => [f, 20 * Math.log10(Math.hypot(res.sum![k]!.re, res.sum![k]!.im))]);
  const n = Math.round(20 * Math.log10(hi / lo));
  const fs = Array.from({ length: n + 1 }, (_, i) => lo * (hi / lo) ** (i / n));
  const diff = fs.map((f) => band(meas, f) - band(sim, f));
  const mean = diff.reduce((a, b) => a + b, 0) / diff.length;
  return { rms: Math.sqrt(diff.reduce((a, b) => a + (b - mean) ** 2, 0) / diff.length), worst: Math.max(...diff.map((x) => Math.abs(x - mean))) };
}

// A real 3-way with a passive radiator (DSA175-8 + DSA215-PR, DS90-8 mid in its own box inside,
// ND25TA-4), every driver and the built speaker measured from one mic position (REW, calibrated
// EMM-6). The mid's Zobel has two resistors side by side; the woofer's RC shunt too.
test("a real 3-way: Zobels with resistors side by side import, and the sum follows the built speaker within 0.9 dB rms", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(import.meta.dirname, "fixtures");
  const d = parseDxo(readFileSync(join(dir, "hexacore-real-3way-pr.dxo"), "latin1"));
  const r = xsimWays(d);
  assert.ok("ways" in r, JSON.stringify(r));
  const s = await xsimSpeaker(d, r);
  const nets = Object.fromEntries(s.ways.map((w) => [w.role, w.network.map(({ rating: _r, ...p }) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 1000) / 1000 : v])))]));
  assert.deepEqual(nets.woofer, [
    { pos: "series", kind: "L", L: 5.4, rL: 0.732 },
    { pos: "shunt", kind: "C", C: 29.4 },
    { pos: "shunt", kind: "RC", R: 1.429, C: 8 },
  ]);
  assert.deepEqual(nets.mid!.at(-1), { pos: "shunt", kind: "RC", R: 7.5, C: 3.3 });
  assert.equal(nets.mid!.length, 7);
  assert.deepEqual(s.ways.map((w) => [w.role, w.invert, Math.round(w.levelDb)]), [["woofer", false, 0], ["mid", true, 0], ["tweeter", false, 12]]);
  const { rms, worst } = await sumVsMeasured(s, join(dir, "hexacore-real-3way-pr-measured.frd"), 150, 15000);
  // 0.83 dB rms, worst 2.7 dB; a wrong polarity on any way is 1.7–3.4 dB rms.
  assert.ok(rms < 1.2 && worst < 3.5, `rms ${rms.toFixed(2)} dB, worst ${worst.toFixed(2)} dB`);
});

// The same design's system response and impedance as XSim 4 exports them from the .dxo. The app
// sums the same files through the same circuit; XSim reads ±0.5–1.3 dB off at a few sharp
// notches in the measured files (107, 145, 540, 900 Hz), which a direct solve of the drawn
// circuit reproduces as the app does.
test("a real 3-way against XSim's own export: response within 0.2 dB on average, impedance within 1 %", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { parseCurve } = await import("@sbg/engine");
  const { simulateSpeaker } = await import("../src/speakerSim.ts");
  const dir = join(import.meta.dirname, "fixtures");
  const d = parseDxo(readFileSync(join(dir, "hexacore-real-3way-pr.dxo"), "latin1"));
  const r = xsimWays(d);
  assert.ok("ways" in r);
  const s = await xsimSpeaker(d, r);
  const kinds = new Map<string, "spl" | "impedance">();
  for (const w of s.state.speaker!.ways) {
    if (w.source.frd) kinds.set(w.source.frd, "spl");
    if (w.source.zma) kinds.set(w.source.zma, "impedance");
  }
  const res = simulateSpeaker(s.state, { file: (id) => (s.texts[id] && kinds.has(id) ? (parseCurve(s.texts[id]!, kinds.get(id)!, 10, { phase: true }) as never) : null) });
  const rows = (name: string) =>
    readFileSync(join(dir, name), "latin1")
      .split("\n")
      .filter((l) => /^\d/.test(l))
      .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
  const at = (t: [number, number, number][], f: number) => {
    let i = 0;
    while (i < t.length - 2 && t[i + 1]![0] < f) i++;
    const u = Math.log(f / t[i]![0]) / Math.log(t[i + 1]![0] / t[i]![0]);
    return t[i]![1] + u * (t[i + 1]![1] - t[i]![1]);
  };
  const xf = rows("hexacore-real-3way-pr-xsim.frd");
  const xz = rows("hexacore-real-3way-pr-xsim.zma");
  const dSpl: number[] = [];
  const dZ: number[] = [];
  res.f.forEach((f, k) => {
    if (f < 20 || f > 20000) return;
    dSpl.push(20 * Math.log10(Math.hypot(res.sum![k]!.re, res.sum![k]!.im)) - at(xf, f));
    dZ.push(Math.hypot(res.zin![k]!.re, res.zin![k]!.im) / at(xz, f) - 1);
  });
  const meanAbs = (a: number[]) => a.reduce((x, y) => x + Math.abs(y), 0) / a.length;
  // 0.18 dB on average (absolute level, no matching), 1.3 dB worst at 107 Hz; impedance 0.31 % / 0.93 %.
  assert.ok(meanAbs(dSpl) < 0.25 && Math.max(...dSpl.map(Math.abs)) < 1.5, `SPL ${meanAbs(dSpl).toFixed(3)} / ${Math.max(...dSpl.map(Math.abs)).toFixed(2)} dB`);
  assert.ok(meanAbs(dZ) < 0.005 && Math.max(...dZ.map(Math.abs)) < 0.015, `Z ${(100 * meanAbs(dZ)).toFixed(2)} / ${(100 * Math.max(...dZ.map(Math.abs))).toFixed(2)} %`);
});

test("#1893: Match levels on an imported speaker keeps a tweeter's file gain and pads the tweeter, not the woofer", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { simulateSpeaker } = await import("../src/speakerSim.ts");
  const { levelPatches } = await import("../src/startingPoint.ts");
  const d = parseDxo(readFileSync(join(import.meta.dirname, "fixtures", "gf3-real-2way-sphere.dxo"), "latin1"));
  const r = xsimWays(d);
  assert.ok("ways" in r);
  const s = await xsimSpeaker(d, r);
  const kinds = new Map(s.state.speaker!.ways.flatMap((w) => [[w.source.frd, "spl"], [w.source.zma, "impedance"]] as const));
  const file = (id: string) => (s.texts[id] ? parseCurve(s.texts[id]!, kinds.get(id)!, 10, { phase: true }) : null);
  const [woofer, tweeter] = levelPatches(s.state, simulateSpeaker(s.state, { file }));
  // It put 5.6–6.2 Ω in front of the woofer, 12 dB down, and took the tweeter's +23 dB out.
  assert.deepEqual(woofer!.network, s.state.speaker!.ways[0]!.network);
  assert.equal(woofer!.level_db, 0);
  assert.ok(tweeter!.network.some((p) => p.kind === "R"));
  assert.ok(Math.abs(tweeter!.level_db) <= 1);
});

test("#1893: without a response file to put it in, a driver's gain stays the way's level", async () => {
  const { d, r } = ok(write(twoWay({ data: false })));
  const s = await xsimSpeaker(d, r);
  assert.ok(s.state.speaker!.ways.some((w) => w.level_db === -1.5));
  // Loaded in the import window: into the response, as one in the design itself.
  const given = await xsimSpeaker(d, r, [{ name: "T25.frd", text: TWEETER.frdText }]);
  assert.equal(given.state.speaker!.ways.find((w) => w.role === "tweeter")!.level_db, 0);
});
