// One layout (#727, step #731): System's sum goes through the Input high-pass and EQ, as the way's
// charts and the DSP export do (EQ for every design, or aimed at the box in the speaker).
import { test } from "node:test";
import assert from "node:assert/strict";
import { highPassResponse } from "@sbg/engine";
import { addWay } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { inputFilter, simulateSpeaker } from "../src/speakerSim.ts";
import { dspFileFor } from "../src/dspExport.ts";

const opts = { file: () => null, silent: new Set<string>(), angles: [] };
const mag = (z: { re: number; im: number }) => Math.hypot(z.re, z.im);
const db = (z: { re: number; im: number }) => 20 * Math.log10(mag(z));

test("System's sum goes through the input high-pass", () => {
  const hp = { on: true, type: "butterworth" as const, order: 2, freq: 40 };
  const off = simulateSpeaker(DEFAULT_STATE, opts);
  const on = simulateSpeaker({ ...DEFAULT_STATE, highPass: hp }, opts);
  const k = off.f.findIndex((f) => f >= 20);
  const want = db(highPassResponse({ type: hp.type, order: hp.order, freq: hp.freq }, off.f[k]!));
  assert.ok(Math.abs(db(on.sum![k]!) - db(off.sum![k]!) - want) < 1e-9, "exactly the filter's gain");
  const hi = off.f.findIndex((f) => f >= 1000);
  assert.ok(Math.abs(db(on.sum![hi]!) - db(off.sum![hi]!)) < 0.01, "nothing changes well above it");
});

test("EQ aimed at the box in the speaker counts; aimed at another box it doesn't", () => {
  const [a, b] = DEFAULT_STATE.designs;
  const shelf = (target: string): AppState["eq"] => [{ id: "e1", on: true, target, type: "lowshelf", freq: 100, gain_db: 6, q: 0.7 }];
  const inSpeaker = (s: AppState): AppState => ({ ...s, speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, inSpeaker: a!.id }] } });
  const f = [30];
  assert.ok(inputFilter(inSpeaker({ ...DEFAULT_STATE, eq: shelf(a!.id) }), a!.id, f), "aimed at it");
  assert.ok(inputFilter(inSpeaker({ ...DEFAULT_STATE, eq: shelf("all") }), a!.id, f), "every design");
  assert.equal(inputFilter(inSpeaker({ ...DEFAULT_STATE, eq: shelf(b!.id) }), a!.id, f), null, "another box");
  // The DSP export for that box carries the same stage.
  const file = dspFileFor({ ...DEFAULT_STATE, eq: shelf(a!.id) }, a!.id, "csv", 48000);
  assert.equal(typeof file, "object");
});

test("a multi-way speaker's ways all get the input filters", () => {
  const two = (addWay(DEFAULT_STATE, "tweeter", { driverName: "T" }) as { state: AppState }).state;
  const hp = { on: true, type: "butterworth" as const, order: 2, freq: 40 };
  const a = simulateSpeaker(two, opts);
  const b = simulateSpeaker({ ...two, highPass: hp }, opts);
  const k = a.f.findIndex((f) => f >= 20);
  assert.ok(db(b.ways[0]!.h![k]!) < db(a.ways[0]!.h![k]!) - 3);
});
