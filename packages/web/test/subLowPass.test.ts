// #1111 step 2: a subwoofer-only speaker's input low-pass (the receiver's or plate amplifier's crossover).
import { test } from "node:test";
import assert from "node:assert/strict";
import { biquadsDb, dspBiquads, lowPassResponse } from "@sbg/engine";
import { dspFiltersFor } from "../src/dspExport.ts";
import { lowPassOf, subOnly } from "../src/sim.ts";
import { decodeState, DEFAULT_STATE, encodeState, type AppState } from "../src/state.ts";
import { loadBand } from "../src/systemCurves.ts";

const db = (h: { re: number; im: number }) => 10 * Math.log10(h.re * h.re + h.im * h.im);

test("low-pass response: Butterworth −3 dB and Linkwitz-Riley −6 dB at the corner, the textbook magnitudes elsewhere", () => {
  for (const f of [20, 80, 200, 400]) {
    const bw4 = db(lowPassResponse({ type: "butterworth", order: 4, freq: 80 }, f));
    assert.ok(Math.abs(bw4 - -10 * Math.log10(1 + (f / 80) ** 8)) < 1e-9, `BW4 ${f} Hz`);
    const lr4 = db(lowPassResponse({ type: "linkwitz-riley", order: 4, freq: 80 }, f));
    assert.ok(Math.abs(lr4 - -20 * Math.log10(1 + (f / 80) ** 4)) < 1e-9, `LR4 ${f} Hz`);
  }
  assert.ok(Math.abs(db(lowPassResponse({ type: "linkwitz-riley", order: 4, freq: 80 }, 80)) + 6.0206) < 1e-3);
});

test("DSP biquads: the low-pass after the high-pass, matching the analog filter in band", () => {
  const lp = { type: "linkwitz-riley" as const, order: 4, freq: 80 };
  const bq = dspBiquads({ type: "butterworth", order: 4, freq: 19 }, [], 48000, lp);
  assert.deepEqual(bq.map((b) => b.label), ["Butterworth high-pass 24 dB/oct 19 Hz (1/2)", "Butterworth high-pass 24 dB/oct 19 Hz (2/2)", "Linkwitz-Riley low-pass 24 dB/oct 80 Hz (1/2)", "Linkwitz-Riley low-pass 24 dB/oct 80 Hz (2/2)"]);
  const lpOnly = dspBiquads(null, [], 48000, lp);
  for (const f of [30, 80, 160]) assert.ok(Math.abs(biquadsDb(lpOnly, f, 48000) - db(lowPassResponse(lp, f))) < 0.01, `${f} Hz`);
});

/** The default project as a subwoofer-only speaker with the low-pass on. */
function sub(on = true): AppState {
  return { ...DEFAULT_STATE, lowPass: { ...DEFAULT_STATE.lowPass, on }, speaker: { ...DEFAULT_STATE.speaker, ways: DEFAULT_STATE.speaker.ways.map((w) => ({ ...w, role: "subwoofer" as const })) } };
}

test("only a subwoofer-only speaker's low-pass counts: charts, DSP export, the hard-load band", () => {
  assert.deepEqual(DEFAULT_STATE.lowPass, { on: false, type: "linkwitz-riley", order: 4, freq: 80 });
  assert.equal(subOnly(sub()), true);
  assert.deepEqual(lowPassOf(sub()), { type: "linkwitz-riley", order: 4, freq: 80 });
  assert.equal(lowPassOf(sub(false)), null);
  // A woofer (or any other speaker): ignored.
  assert.equal(lowPassOf({ ...DEFAULT_STATE, lowPass: { ...DEFAULT_STATE.lowPass, on: true } }), null);
  const d = DEFAULT_STATE.designs[0]!.id;
  assert.deepEqual(dspFiltersFor(sub(), d).lp, { type: "linkwitz-riley", order: 4, freq: 80 });
  assert.equal(dspFiltersFor(sub(false), d).lp, null);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }], 80), [20, 200]);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }], 120), [20, 300]);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }], null), [20, 200]);
});

test("the link keeps the low-pass; old links open with it off", () => {
  const s = sub();
  assert.deepEqual(decodeState(encodeState(s))!.lowPass, s.lowPass);
  assert.deepEqual(decodeState(encodeState(DEFAULT_STATE))!.lowPass, DEFAULT_STATE.lowPass);
});
