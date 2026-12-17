import { test } from "node:test";
import assert from "node:assert/strict";
import { dataIssues, noCrossover, noCrossoverWay } from "../src/checksData.ts";
import { addWay, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const twoWay = (): AppState => {
  const r = addWay(DEFAULT_STATE, "tweeter");
  if (typeof r === "string") throw new Error(r);
  return r.state;
};

test("the default one-way project has no data issues", () => {
  assert.deepEqual(dataIssues(DEFAULT_STATE), []);
});

test("a way above the lowest with no crossover parts: one missing-data issue, in place of the network warning", () => {
  const s = twoWay();
  const t = s.speaker.ways[1]!.id;
  const issues = dataIssues(s);
  const no = issues.find((i) => i.kind === "no_crossover")!;
  assert.equal(no.id, `no_crossover:${t}`);
  assert.equal(no.tone, "missing");
  assert.deepEqual(no.actions.map((a) => a.id), ["show_system"]);
  assert.equal(issues.some((i) => i.kind === "network"), false);
  assert.equal(noCrossover(s, 0), false);
  assert.equal(noCrossover(s, 1), true);
  assert.equal(noCrossover(DEFAULT_STATE, 0), false);
});

test("a tweeter simulated with no maker's FRD, and with no capacitor in line: piston and network issues on its way", () => {
  const s0 = twoWay();
  // A coil alone: it has parts, but nothing keeps the bass out.
  const s: AppState = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, k) => (k === 1 ? { ...w, network: [{ pos: "series", kind: "L", L: 0.3, rL: 0.2 }] } : w)) } };
  assert.equal(noCrossover(s, 1), false);
  const t = s.speaker.ways[1]!.id;
  const kinds = dataIssues(s).map((i) => i.id);
  assert.ok(kinds.includes(`piston:${t}`), kinds.join());
  assert.ok(kinds.some((k) => k.startsWith(`network:${t}:`)), kinds.join());
  const piston = dataIssues(s).find((i) => i.kind === "piston")!;
  assert.equal(piston.tone, "missing");
  assert.deepEqual(piston.actions.map((a) => a.id), ["way_files", "way_trace"]);
});

test("T/S still needed: a missing-data issue for that way", () => {
  const s: AppState = { ...DEFAULT_STATE, ts: { fs: 30 } };
  const [i] = dataIssues(s).filter((x) => x.kind === "missing_ts");
  assert.equal(i!.id, `missing_ts:${s.speaker.ways[0]!.id}`);
  assert.equal(i!.tone, "missing");
  assert.match(i!.detail, /Still needed/);
});

test("stuffing: packed past the useful density, and filling a ported box", () => {
  const v = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const filled = { ...v, stuffing: { mode: "fill" as const, gL: 35, gain_pct: 0, qa: 10 } };
  const s: AppState = { ...DEFAULT_STATE, designs: [filled] as AppState["designs"] };
  const w = s.speaker.ways[0]!.id;
  const ids = dataIssues(s).map((i) => i.id).sort();
  assert.deepEqual(ids, [`stuffing_pack:${w}:${v.id}`, `stuffing_tuning:${w}:${v.id}`]);
});

test("no limit notes for a way with no crossover yet, found by id on any view (#1178)", () => {
  const s = twoWay();
  const [w, t] = s.speaker.ways.map((x) => x.id) as [string, string];
  assert.equal(noCrossoverWay(s, t), true);
  assert.equal(noCrossoverWay(s, w), false);
  // With the tweeter's screens open, way 1 is on top: still found by its id.
  assert.equal(noCrossoverWay(viewOf(s, 1), t), true);
  assert.equal(noCrossoverWay(viewOf(s, 1), w), false);
  assert.equal(noCrossoverWay(s, "gone"), false);
});
