import { test } from "node:test";
import assert from "node:assert/strict";
import type { Curve } from "@sbg/engine";
import { hardLoadOf, levelSigOf, levelsStale, seenInSystem, setMatchedSig, systemIssues } from "../src/checksSystem.ts";
import { addWay, canonical, newWay, setWayXo, type WayXo } from "../src/speaker.ts";
import { checksSimFrom, curvesOf, needsSpeakerChecks, resultIsCurrent, SpeakerChecksRunner, speakerChecksSim, type SpeakerChecksReply, type SpeakerChecksRequest, type SpeakerChecksWorkerLike } from "../src/speakerChecks.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

// Flat files (90 dB, 8 Ω) and an LR2 at 2 kHz with the tweeter in phase: a deep dip at the crossover.
const FLAT = "a".repeat(16);
const OHMS = "b".repeat(16);
const flat: Curve = { f: [10, 100, 1000, 10000, 40000], v: [90, 90, 90, 90, 90] };
const ohms: Curve = { f: [10, 100, 1000, 10000, 40000], v: [8, 8, 8, 8, 8], phase: [0, 0, 0, 0, 0] };
const files = (id: string) => (id === FLAT ? flat : id === OHMS ? ohms : null);

function lr2(invertTweeter: boolean): AppState {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const src: WayXo["source"] = { kind: "datasheet", splice_hz: null, frd: FLAT, zma: OHMS, measuredOn: "half", phase: "minimum" };
  const L = (8 / (Math.PI * 2000)) * 1000;
  const C = 1e6 / (4 * Math.PI * 2000 * 8);
  const place = { x_cm: 10, y_cm: 10, offset_mm: 0 };
  const s0 = { ...r.state, baffle: { ...r.state.baffle, on: false } };
  let s = setWayXo(s0, 0, { source: src, ...place, network: [{ pos: "series", kind: "L", L, rL: 0 }, { pos: "shunt", kind: "C", C }] });
  s = setWayXo(s, 1, { source: src, ...place, invert: invertTweeter, network: [{ pos: "series", kind: "C", C }, { pos: "shunt", kind: "L", L, rL: 0 }] });
  return s;
}

const level = { ref: false, driveText: "2.83 V" };
const issuesOf = (s: AppState) => {
  const sim = speakerChecksSim(s, files, new Set());
  return systemIssues({ project: canonical(s), result: sim.result, excursion: sim.excursion, level });
};

/** A worker that answers when told to, with structuredClone both ways as postMessage does. */
class FakeWorker implements SpeakerChecksWorkerLike {
  onmessage: ((e: { data: SpeakerChecksReply }) => void) | null = null;
  inbox: SpeakerChecksRequest[] = [];
  postMessage(m: SpeakerChecksRequest) {
    this.inbox.push(structuredClone(m));
  }
  answer(k = this.inbox.length - 1) {
    const m = this.inbox[k]!;
    const sim = speakerChecksSim(m.s, (id) => m.curves[id] ?? null, new Set(m.silent));
    this.onmessage?.({ data: structuredClone({ id: m.id, sim }) });
  }
  terminate() {}
}

test("System's findings (#1182): an in-phase LR2 has a sum dip at the crossover; inverted, none", () => {
  const bad = issuesOf(lr2(false)).filter((i) => i.kind === "sum_dip");
  assert.equal(bad.length, 1);
  assert.match(bad[0]!.id, /^sum_dip:\d+$/);
  assert.equal(bad[0]!.group.label, "System · Response");
  assert.equal(issuesOf(lr2(true)).filter((i) => i.kind === "sum_dip").length, 0);
});

test("A sum dip that a flipped polarity takes away offers the flip: the higher way, named; done, the dip is gone", () => {
  const dip = issuesOf(lr2(false)).find((i) => i.kind === "sum_dip")!;
  const flip = dip.actions.find((a) => a.id === "invert");
  assert.deepEqual(flip && { label: flip.label, data: flip.data }, { label: "Invert the tweeter", data: 1 });
  const s = lr2(false);
  const done = setWayXo(s, flip!.data!, { invert: !canonical(s).speaker.ways[flip!.data!]!.invert });
  assert.equal(issuesOf(done).filter((i) => i.kind === "sum_dip").length, 0);
});

test("A sum dip no flip takes away (the tweeter's offset) offers no flip", () => {
  // The tweeter 12 cm back: flipped either way the sum still dips near the crossover.
  const dips = issuesOf(setWayXo(lr2(true), 1, { offset_mm: 120 })).filter((i) => i.kind === "sum_dip");
  assert.equal(dips.length, 1);
  assert.ok(!dips[0]!.actions.some((a) => a.id === "invert"));
});

test("System's findings from the worker are the same as on the page (structuredClone both ways)", () => {
  const s = lr2(false);
  const w = new FakeWorker();
  const r = new SpeakerChecksRunner(() => w);
  let got: ReturnType<typeof speakerChecksSim> | null = null;
  assert.equal(r.request(s, curvesOf(s, files), [], (x) => (got = x), () => assert.fail("failed")), true);
  // Only the curves the sim reads go to the worker.
  assert.deepEqual(Object.keys(w.inbox[0]!.curves).sort(), [FLAT, OHMS]);
  w.answer();
  const fromWorker = systemIssues({ project: canonical(s), result: got!.result, excursion: got!.excursion, level });
  const here = issuesOf(s);
  assert.deepEqual(fromWorker.map((i) => [i.id, i.title, i.detail, i.value?.text]), here.map((i) => [i.id, i.title, i.detail, i.value?.text]));
});

test("System's findings: only the newest request's reply is used", () => {
  const s = lr2(false);
  const w = new FakeWorker();
  const r = new SpeakerChecksRunner(() => w);
  const seen: number[] = [];
  r.request(s, curvesOf(s, files), [], () => seen.push(1), () => {});
  r.request(s, curvesOf(s, files), [], () => seen.push(2), () => {});
  w.answer(0);
  w.answer(1);
  assert.deepEqual(seen, [2]);
});

test("System's findings: a way's result that lags the project (a way just added) gives none", () => {
  const s = lr2(false);
  const sim = speakerChecksSim(s, files, new Set());
  const one = { ...sim.result, ways: sim.result.ways.slice(0, 1) };
  assert.deepEqual(systemIssues({ project: canonical(s), result: one, excursion: sim.excursion, level }), []);
});

test("the speaker's sim runs for Checks with two ways, or one way with crossover parts", () => {
  assert.equal(needsSpeakerChecks(DEFAULT_STATE), false);
  assert.equal(needsSpeakerChecks(lr2(true)), true);
  assert.equal(needsSpeakerChecks(setWayXo(DEFAULT_STATE, 0, { network: [{ pos: "series", kind: "L", L: 1, rL: 0 }] })), true);
});

test("levels to match again: counted only once System has been seen, until matched again", () => {
  // A speaker of its own (its ways' ids), so other tests' memory doesn't reach it.
  const s = setWayXo(lr2(true), 1, { level_db: -1 });
  assert.equal(levelsStale(s), false, "never seen in System");
  seenInSystem(s);
  assert.equal(levelsStale(s), false);
  const moved = { ...s, baffle: { ...s.baffle, width_cm: s.baffle.width_cm + 5 } };
  assert.equal(levelsStale(moved), true);
  assert.ok(systemIssues({ project: canonical(moved), ...(() => { const x = speakerChecksSim(moved, files, new Set()); return { result: x.result, excursion: x.excursion }; })(), level }).some((i) => i.id === "levels"));
  setMatchedSig(moved, levelSigOf(moved));
  assert.equal(levelsStale(moved), false);
});

test("System's findings: no past-Xmax note for a way with no crossover parts yet (#1178, as in Checks)", () => {
  const at = (s: AppState) => {
    const c = canonical(s);
    const sim = speakerChecksSim(s, files, new Set());
    const over = { f: new Float64Array([50, 100]), pctXmax: new Float64Array([150, 120]), peak: null, xmax_mm: 3 };
    const excursion = c.speaker.ways.map((w) => ({ id: w.id, ...over }));
    return systemIssues({ project: c, result: sim.result, excursion, level: { ref: true, driveText: "20 V" } }).filter((i) => i.kind === "xmax_ref");
  };
  const s = lr2(true);
  assert.equal(at(s).length, 2);
  const tw = canonical(s).speaker.ways[1]!;
  const bare = at(setWayXo(s, 1, { network: [] }));
  assert.deepEqual(bare.map((i) => i.id), [`xmax_ref:${canonical(s).speaker.ways[0]!.id}`]);
  assert.ok(!bare.some((i) => i.id.endsWith(tw.id)));
});

test("#1254 T-005: a lone woofer with no parts gets the same Checks with System open or not", () => {
  // System's own sim does find a hard load here (the coil's Le at a few hundred Hz)…
  const sim = speakerChecksSim(DEFAULT_STATE, files, new Set());
  const hard = hardLoadOf(canonical(DEFAULT_STATE), sim.result)!;
  // …and it is right: Re 3.4 Ω + Le 1.2 mH at ~520 Hz is 5.2 Ω at 49°, an EPDR of 1.7 Ω.
  assert.ok(Math.abs(hard.epdr - 1.7) < 0.1 && hard.hz > 400 && hard.hz < 700, `${hard.epdr} Ω at ${hard.hz} Hz`);
  // But Checks doesn't run the speaker's sim for one way without parts, so System being open mustn't add it.
  assert.equal(checksSimFrom(DEFAULT_STATE, true), null);
  assert.equal(checksSimFrom(DEFAULT_STATE, false), null);
  assert.equal(checksSimFrom(lr2(true), true), "system");
  assert.equal(checksSimFrom(lr2(true), false), "worker");
});

// The e2e two-way fixture (System's charts and the mockup's boards): a woofer on the box model
// alone above 533 Hz and a tweeter usable from 1.5 kHz, crossed at 894 Hz, in the gap.
const twoWay = async () => {
  const { readFileSync } = await import("node:fs");
  const { decodeStateAny } = await import("../src/state.ts");
  const hash = readFileSync(new URL("../e2e/surfaces.ts", import.meta.url), "utf8").match(/const TWO_WAY =\s*"([^"]+)"/)![1]!;
  return (await decodeStateAny(hash))!;
};

test("Less clutter #1345 item 4: the gap issue carries the gap line's two fixes (the lower way's FRD, cross at the gap's edge)", async () => {
  const s = await twoWay();
  const gap = issuesOf(s).find((i) => i.kind === "xo_gap")!;
  assert.ok(gap, "the fixture has a gap");
  assert.deepEqual(
    gap.actions.map((a) => [a.id, a.label, a.data]),
    [
      ["show_system", "Show the crossover", undefined],
      ["way_files", "Load the Woofer's FRD", undefined],
      ["cross_at", "Cross at 1.5 kHz", 1500],
    ],
  );
  // The FRD fix only where the lower way runs on the box model there.
  const loaded = setWayXo(s, 0, { source: { kind: "datasheet", splice_hz: null, frd: FLAT, zma: OHMS, measuredOn: "half", phase: "minimum" } });
  const sim = speakerChecksSim(loaded, files, new Set());
  const after = systemIssues({ project: canonical(loaded), result: sim.result, excursion: sim.excursion, level }).find((i) => i.kind === "xo_gap");
  assert.ok(!after || !after.actions.some((a) => a.id === "way_files"));
});

test("Less clutter #1345 item 6: a way on the box model alone gets a model_only issue with the hint's text and the piston issue's two fixes", async () => {
  const s = await twoWay();
  const issues = issuesOf(s);
  const m = issues.filter((i) => i.kind === "model_only");
  assert.equal(m.length, 1, "the woofer only: the tweeter's top is the piston issue's");
  assert.equal(m[0]!.id, `model_only:${canonical(s).speaker.ways[0]!.id}`);
  assert.equal(m[0]!.tone, "missing");
  assert.equal(m[0]!.group.label, "Woofer · Driver");
  assert.equal(m[0]!.title, "Box model alone above 533 Hz");
  assert.equal(m[0]!.detail, "Box model alone above 533 Hz: load the maker's FRD to finish.");
  assert.deepEqual(m[0]!.actions.map((a) => [a.id, a.label]), [["way_files", "Load FRD/ZMA…"], ["way_trace", "Trace from the datasheet…"]]);
  // One way: no crossover, so no hint and no issue (System's `one`).
  assert.equal(issuesOf(DEFAULT_STATE).filter((i) => i.kind === "model_only").length, 0);
});

test("Less clutter #1345 Batch A: each former inline issue line is a marker that opens Checks (items 4, 6, 32, 36, 38)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  // [file, kind]: the marker is there and its old line is gone.
  const moved: [string, string][] = [
    ["SystemView.tsx", "xo_gap"],
    ["SystemView.tsx", "piston"],
    ["SystemView.tsx", "model_only"],
    ["LineBody.tsx", "line_fold"],
  ];
  for (const [f, kind] of moved) {
    const text = src(f);
    assert.match(text, new RegExp(`<IssueMark[^>]*id=\\{\`${kind}:`), `${f}: a marker for ${kind}`);
    assert.doesNotMatch(text, new RegExp(`<IssueLine[^>]*id=\\{\`${kind}:`), `${f}: no line for ${kind}`);
  }
  assert.doesNotMatch(src("SystemView.tsx"), /Box model alone above \{/, "the hint is now the model_only issue");
  assert.doesNotMatch(src("InSpeakerCard.tsx"), /PistonNotice/);
  // The chuffing chip gives way to the port issue's marker (the Port row, a bandpass chamber's Port Ø).
  const designs = src("Designs.tsx");
  assert.match(designs, /markBefore=\{portOver \? <IssueMark id=\{boxIssue\("port", v\.id\)\} \/>/);
  assert.equal((designs.match(/sizeMark=\{over\(/g) ?? []).length, 2, "front and rear chamber ports");
  const { CHECK_KINDS } = await import("../src/telemetrySchema.ts");
  for (const [, k] of moved) assert.ok((CHECK_KINDS as readonly string[]).includes(k), `${k} is a Checks kind`);
});

test("#1309 review: Checks works the result out again when a way is muted in System", () => {
  const s = DEFAULT_STATE;
  const last = { s, opened: 1, silent: "" };
  assert.equal(resultIsCurrent(last, s, 1, ""), true);
  assert.equal(resultIsCurrent(last, s, 1, "w1"), false);
  assert.equal(resultIsCurrent(last, s, 2, ""), false);
  assert.equal(resultIsCurrent(null, s, 1, ""), false);
});
