import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLES } from "./examples.ts";
import { driverInputOf, runDesigns, simOptionsOf, solveDriver } from "../packages/web/src/sim.ts";
import { scoreLine, tuneLine } from "../packages/web/src/lineopt.ts";

/**
 * The sealed Qtc, MLTL and group delay guides quote the app's simulation of their examples: these are the
 * headline numbers, so a change to the engine or the database that moves them fails here and
 * the guide gets updated with it.
 */
type Tuple<T, N extends number, A extends T[] = []> = A["length"] extends N ? A : Tuple<T, N, [...A, T]>;
/** The first n items, checked to be there, so destructuring them needs no `!`. */
function take<T, N extends number>(xs: readonly T[], n: N): Tuple<T, N> {
  assert.ok(xs.length >= n, `expected at least ${n} items, got ${xs.length}`);
  return xs.slice(0, n) as Tuple<T, N>;
}
const run = (name: string) => {
  const s = EXAMPLES[name]!();
  return runDesigns(s, solveDriver(s));
};
const at = (f: Float64Array, y: ArrayLike<number>, x: number) => {
  const i = f.findIndex((v) => v >= x);
  const t = (x - f[i - 1]!) / (f[i]! - f[i - 1]!);
  return y[i - 1]! + t * (y[i]! - y[i - 1]!);
};
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} (guide says ${b})`);

test("sealed Qtc guide: box sizes, F3, level at 25 Hz and max SPL at 30 Hz", () => {
  const rows = run("qtc-example");
  const want = [
    { vb: 32.9, f3: 58.9, l25: -10.5, max30: 100.2 },
    { vb: 19.3, f3: 56.5, l25: -11.6, max30: 100.2 },
    { vb: 10.6, f3: 55.5, l25: -13.9, max30: 100.2 },
    { vb: 5.7, f3: 59.1, l25: -17.5, max30: 97.0 },
    { vb: 3.6, f3: 65.7, l25: -20.8, max30: 93.8 },
  ];
  rows.forEach((d, i) => {
    const r = d.result;
    const w = want[i]!;
    assert.equal(d.design.vb_l, w.vb, d.design.name);
    near(r.summary.f3!, w.f3, 0.06, `${d.design.name} F3`);
    near(at(r.freq, r.spl, 25) - r.summary.referenceSpl, w.l25, 0.06, `${d.design.name} at 25 Hz`);
    near(at(r.freq, r.maxSpl, 30), w.max30, 0.06, `${d.design.name} max SPL at 30 Hz`);
  });
});

test("MLTL guide: the worked example and the port, driver position and stuffing tables", () => {
  const s = EXAMPLES["mltl-example"]!();
  type Line = Parameters<typeof scoreLine>[1];
  const driver = driverInputOf(s, solveDriver(s));
  const sim = simOptionsOf(s);
  const peak = (r: { freq: Float64Array }, y: ArrayLike<number>) => Math.max(...Array.from(y).filter((_, i) => r.freq[i]! >= 10 && r.freq[i]! <= 200));
  const one = (d: (typeof s.designs)[number]) => runDesigns({ ...s, designs: [d] }, solveDriver(s))[0]!.result;
  const [ported, empty, mltl] = s.designs as [(typeof s.designs)[number], Line, Line];
  // The worked example: port length, tuning, F3, cone, port air speed (and the lines' ripple).
  for (const [d, len, fb, f3, x, v, ripple] of [
    [ported, 27.2, 39.8, 43.3, 4.9, 10.5, null],
    [empty, 19.1, 43.3, 40.8, 5.2, 14.2, 15.8],
    [mltl, 19.1, 40.0, 44.7, 3.8, 8.9, 0.6],
  ] as const) {
    const r = one(d);
    near(d.kind === "line" ? d.portLength_cm : d.kind === "vented" ? d.length_cm : NaN, len, 0.06, `${d.name} port length`);
    near(r.summary.fb!, fb, 0.06, `${d.name} tuning`);
    near(r.summary.f3!, f3, 0.06, `${d.name} F3`);
    near(peak(r, r.excursionMm), x, 0.06, `${d.name} cone`);
    near(peak(r, r.portVelocity!), v, 0.06, `${d.name} air speed`);
    if (ripple !== null) near(scoreLine(driver, d as Line, sim)!.ripple, ripple, 0.06, `${d.name} ripple`);
  }
  // The ported box's ripple, measured as a line's is (scoreLine): peak to peak from 1.5 × F3 to 400 Hz.
  const flat = runDesigns({ ...s, designs: [ported], highPass: { ...s.highPass, on: false } }, solveDriver(s))[0]!.result;
  const band = Array.from(flat.spl).filter((_, i) => flat.freq[i]! >= Math.max(1.5 * flat.summary.f3!, 40) && flat.freq[i]! <= 400);
  near(Math.max(...band) - Math.min(...band), 1.0, 0.06, "the ported box's ripple");
  near(one({ ...mltl, portLength_cm: 27.2 }).summary.fb!, 35.6, 0.06, "with the ported box's port");
  const retuned = (d: Line) => {
    const t = tuneLine(driver, d, d.targetFb, sim);
    if (typeof t === "string") throw new Error(t);
    return t;
  };
  for (const [dia, len, v, f3, ripple] of [[5, 8.4, 18.8, 44.9, 0.4], [6, 12.5, 13.1, 44.9, 0.5], [9, 29.6, 6.0, 44.3, 1.2], [10, 36.7, 4.9, 44.0, 1.7]] as const) {
    const d = retuned({ ...mltl, portDiameter_cm: dia });
    const r = one(d);
    near(d.portLength_cm, len, 0.06, `${dia} cm port: length`);
    near(peak(r, r.portVelocity!), v, 0.06, `${dia} cm port: air speed`);
    near(r.summary.f3!, f3, 0.06, `${dia} cm port: F3`);
    near(scoreLine(driver, d, sim)!.ripple, ripple, 0.06, `${dia} cm port: ripple`);
  }
  const length = mltl.sections.reduce((a, x) => a + x.length_cm, 0);
  for (const [pos, f3, ripple, x] of [[0, 44.8, 2.5, 3.4], [0.1, 44.6, 1.9, 3.5], [0.2, 44.6, 0.5, 3.7], [1 / 3, 45.0, 1.2, 3.9], [0.5, 46.5, 2.0, 4.4]] as const) {
    const d = { ...mltl, driverAt_cm: Math.round(pos * length * 10) / 10 };
    const r = one(d);
    near(r.summary.f3!, f3, 0.06, `driver at ${pos}: F3`);
    near(scoreLine(driver, d, sim)!.ripple, ripple, 0.06, `driver at ${pos}: ripple`);
    near(peak(r, r.excursionMm), x, 0.06, `driver at ${pos}: cone`);
  }
  // Stuffed from the closed end: a quarter (behind the driver), two thirds, the whole line.
  for (const [to, kg, f3, ripple] of [
    [1, 0, 39.6, 16.3],
    [1 / 4, 4, 40.1, 5.6], [1 / 4, 8, 40.2, 3.7], [1 / 4, 12, 40.1, 2.8],
    [2 / 3, 4, 41.9, 1.7], [2 / 3, 8, 43.4, 1.0], [2 / 3, 12, 44.7, 0.6],
    [1, 4, 44.7, 1.6], [1, 8, 49.0, 1.0], [1, 12, 55.6, 1.3],
  ] as const) {
    const part = mltl.sections[0]!;
    const sections = [{ ...part, length_cm: length * to, fill_kgm3: kg }, ...(to < 1 ? [{ ...part, length_cm: length * (1 - to), fill_kgm3: 0 }] : [])];
    const d = retuned({ ...mltl, sections });
    near(one(d).summary.f3!, f3, 0.06, `${kg} kg/m³ to ${to}: F3`);
    near(scoreLine(driver, d, sim)!.ripple, ripple, 0.06, `${kg} kg/m³ to ${to}: ripple`);
  }
});

test("group delay guide: the text's claims about the three boxes (its numbers come from the engine at build)", () => {
  const [se, hi, lo] = take(run("group-delay").map((d) => d.result), 3);
  const gd = (r: typeof se, hz: number) => at(r.freq, r.groupDelayMs, hz);
  const pk = (r: typeof se) => { let m = -Infinity, mf = 0; r.freq.forEach((f, i) => { if (f >= 15 && f <= 200 && r.groupDelayMs[i]! > m) { m = r.groupDelayMs[i]!; mf = f; } }); return [m, mf] as const; };
  assert.deepEqual(run("group-delay").map((d) => d.design.vb_l), [38.9, 50, 83.5]);
  // The low-tuned box: the biggest peak, below 25 Hz; within about 1.7 ms of sealed from 40 Hz up, lower above 45 Hz.
  assert.ok(pk(lo)[0] > pk(hi)[0] && pk(lo)[1] < 25, "low-tuned: biggest peak, low down");
  for (const hz of [40, 50, 60, 80]) assert.ok(Math.abs(gd(lo, hz) - gd(se, hz)) <= 1.75, `low-tuned near sealed at ${hz} Hz`);
  for (const hz of [50, 60, 80]) assert.ok(gd(lo, hz) < gd(se, hz), `low-tuned below sealed at ${hz} Hz`);
  // The high-tuned box: 15–18 ms from 40 to 50 Hz, a ~5.5 dB hump near 51 Hz; under 1.5 cycles everywhere.
  for (const hz of [40, 45, 50]) assert.ok(gd(hi, hz) >= 15 && gd(hi, hz) <= 18, `high-tuned at ${hz} Hz`);
  let si = 0; hi.freq.forEach((f, k) => { if (f < 200 && hi.spl[k]! > hi.spl[si]!) si = k; });
  near(hi.spl[si]! - hi.summary.referenceSpl, 5.5, 0.3, "high-tuned hump");
  for (const r of [se, hi, lo]) r.freq.forEach((f, k) => { if (f >= 20 && f <= 200) assert.ok((r.groupDelayMs[k]! * f) / 1000 < 1.5, "under 1.5 cycles"); });
  // The sealed box 4–6 ms from 40 to 60 Hz; the low-tuned 3–7.5.
  for (const hz of [40, 50, 60]) assert.ok(gd(se, hz) >= 3.5 && gd(se, hz) <= 6.2 && gd(lo, hz) >= 3 && gd(lo, hz) <= 7.5, `ranges at ${hz} Hz`);
  // The filter adds delay to all three.
  run("group-delay-subsonic").forEach((d, i) => assert.ok(at(d.result.freq, d.result.groupDelayMs, 40) > gd([se, hi, lo][i]!, 40), "filter adds delay"));
});

test("one 15 vs two 10s guide: one project (the pair as the comparison driver), max SPL and limits on the same amplifier, at 28.3 V, and the pair in series", () => {
  const F = [20, 25, 30, 35, 40, 45, 50, 60, 80];
  const rows = run("subs-example");
  assert.deepEqual(rows.map((d) => d.label), ["100 L sealed · RSS390HF-4", "150 L ported, 22 Hz · RSS390HF-4", "100 L sealed · 2 × RSS265HF-4", "150 L ported, 22 Hz · 2 × RSS265HF-4"]);
  // The tables come from the engine at build (site/liveNumbers.ts); the text's claims: the 15 ahead in the deep
  // bass (about the 2.4 dB displacement ratio), the pair ahead higher up (by up to about 1.6 dB), ported the same at 20–25 Hz.
  const mx = (i: number, hz: number) => at(rows[i]!.result.freq, rows[i]!.result.maxSpl, hz);
  for (const hz of [20, 25, 30]) near(mx(0, hz) - mx(2, hz), 2.5, 0.2, `sealed 15 ahead at ${hz} Hz`);
  for (const hz of [45, 50, 60, 80]) assert.ok(mx(2, hz) > mx(0, hz) && mx(2, hz) - mx(0, hz) < 1.7, `sealed pair ahead at ${hz} Hz`);
  for (const hz of [20, 25]) near(mx(1, hz), mx(3, hz), 0.06, `ported same at ${hz} Hz`);
  const limit = (r: (typeof rows)[number]["result"], hz: number) => r.limitedBy[r.freq.findIndex((f) => f >= hz)];
  assert.equal(limit(rows[0]!.result, 30), "xmax");
  assert.equal(limit(rows[0]!.result, 50), "amp");
  assert.equal(limit(rows[2]!.result, 40), "xmax");
  assert.equal(limit(rows[2]!.result, 50), "thermal");
  assert.equal(limit(rows[3]!.result, 25), "port");
  const peak = (r: (typeof rows)[number]["result"], y: ArrayLike<number>) => { let m = -Infinity; r.freq.forEach((f, i) => { if (f >= 10 && f <= 200) m = Math.max(m, y[i]!); }); return m; };
  // At 28.3 V: F3, Qtc, level, excursion, port speed.
  // At 28.3 V: the pair louder at 80 Hz, the 10s past Xmax and the 15 under it, the pair's port faster (and over 17 m/s).
  const [o15, p15, s10, p10] = take(rows.map((d) => d.result), 4);
  assert.ok(at(s10.freq, s10.spl, 80) - at(o15.freq, o15.spl, 80) > 1.5, "pair louder at 80 Hz");
  assert.ok(peak(o15, o15.excursionMm) < 14 && peak(s10, s10.excursionMm) > 12.3 && peak(p10, p10.excursionMm) > 12.3, "the 10s past Xmax, the 15 under");
  assert.ok(peak(p10, p10.portVelocity!) > peak(p15, p15.portVelocity!), "pair's port faster");
  // The amplifier at 80 Hz: the 15 at 37.4 V and about 367 W; the pair at about 15 A and 471 W.
  near(at(rows[0]!.result.freq, rows[0]!.result.ampAtMax.watts, 80), 367, 1, "15 watts at 80 Hz");
  near(at(rows[2]!.result.freq, rows[2]!.result.ampAtMax.amps, 80), 15.2, 0.06, "pair amps at 80 Hz");
  near(at(rows[2]!.result.freq, rows[2]!.result.ampAtMax.watts, 80), 471, 1, "pair watts at 80 Hz");
  // Per watt into Re they're within 0.2 dB: 86.7 and 86.9 dB (with the 0.1 Ω of amp and cable).
  near(rows[0]!.result.summary.referenceSpl - 10 * Math.log10(28.3 ** 2 / 3), 86.7, 0.06, "15 per watt");
  near(rows[2]!.result.summary.referenceSpl - 10 * Math.log10(28.3 ** 2 / 1.75), 86.9, 0.06, "pair per watt");
  // In series (8 Ω) the pair is amplifier-limited: 110.2 dB at 80 Hz sealed, 3.7 below the 15.
  const ser = run("subs-series");
  assert.equal(ser[2]!.label, "100 L sealed · 2 × RSS265HF-4 in series");
  near(at(ser[2]!.result.freq, ser[2]!.result.maxSpl, 80), 110.2, 0.06, "series pair at 80 Hz");
  assert.equal(limit(ser[2]!.result, 60), "amp");
  // Where the lines cross.
  const f = rows[0]!.result.freq;
  const cross = f.find((hz, i) => hz > 30 && rows[0]!.result.maxSpl[i]! < rows[2]!.result.maxSpl[i]!)!;
  near(cross, 42.7, 0.5, "crossover");
});

test("one 15 vs two 10s guide: the sealed box each wants for Qtc 0.707", async () => {
  const { sizeAllForDriver } = await import("../packages/web/src/presets.ts");
  const { withDriver } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const sealed = (id: string, drivers: number) => sizeAllForDriver({ ...withDriver(DEFAULT_STATE, id), drivers }).state.designs.find((d) => d.kind === "sealed")!.vb_l;
  assert.equal(sealed("dayton-audio/rss390hf-4", 1), 133.3);
  assert.equal(sealed("dayton-audio/rss265hf-4", 2), 79.6);
});

test("power compression guide: loss at the same voltage, the hump and the excursion at 120 and 180 °C", () => {
  const [cold, warm, hot] = take(["coil-20", "coil-120", "coil-180"].map((n) => run(n)[0]!.result), 3);
  const spl = (r: typeof cold, hz: number) => at(r!.freq, r!.spl, hz);
  near(spl(cold, 25), 107.1, 0.06, "cold at 25 Hz");
  const loss: Record<number, [number, number]> = { 20: [1.7, 2.7], 25: [2.2, 3.4], 30: [1.4, 2.1], 40: [0.6, 0.9], 50: [0.9, 1.4], 60: [1.4, 2.2], 80: [2.0, 3.1], 100: [2.4, 3.6], 150: [2.7, 4.0] };
  for (const [hz, [l120, l180]] of Object.entries(loss)) {
    near(spl(cold, Number(hz)) - spl(warm, Number(hz)), l120, 0.06, `loss at ${hz} Hz, 120 °C`);
    near(spl(cold, Number(hz)) - spl(hot, Number(hz)), l180, 0.06, `loss at ${hz} Hz, 180 °C`);
  }
  const hump = (r: typeof cold) => {
    const ref = spl(r, 150);
    let best = -99;
    for (let i = 0; i < r!.freq.length; i++) if (r!.freq[i]! < 300) best = Math.max(best, r!.spl[i]! - ref);
    return best;
  };
  near(hump(warm), 1.49, 0.06, "hump at 120 °C");
  near(hump(hot), 2.45, 0.06, "hump at 180 °C");
  [8.75, 8.04, 7.66].forEach((mm, i) => near(at([cold, warm, hot][i]!.freq, [cold, warm, hot][i]!.excursionMm, 35), mm, 0.02, `excursion at 35 Hz, box ${i}`));
});

test("DVC wiring guide: the same driver in series and parallel, with and without 0.15 Ω of amp + cable", () => {
  const withRg = (name: string, rg: number) => {
    const s = EXAMPLES[name]!();
    const t = { ...s, settings: { ...s.settings, rg } };
    return runDesigns(t, solveDriver(t)).map((d) => d.result);
  };
  // Rows: series sealed, series ported, parallel sealed, parallel ported.
  const w = withRg("dvc-watts", 0.15);
  const w0 = withRg("dvc-watts", 0);
  const v = withRg("dvc-volts", 0.15);
  const v0 = withRg("dvc-volts", 0);
  const F = [20, 25, 30, 40, 50, 60, 80, 100, 150];
  // Without resistance, the same power gives the same SPL either way, and the same voltage 6 dB more in parallel.
  for (const box of [0, 1]) {
    F.forEach((hz) => {
      near(at(w0[box + 2]!.freq, w0[box + 2]!.spl, hz), at(w0[box]!.freq, w0[box]!.spl, hz), 0.01, `same power, no Rg, box ${box} at ${hz} Hz`);
      near(at(v0[box + 2]!.freq, v0[box + 2]!.spl, hz) - at(v0[box]!.freq, v0[box]!.spl, hz), 6.02, 0.01, `same voltage, no Rg, box ${box} at ${hz} Hz`);
    });
  }
  // What the 0.15 Ω costs at the same rated power: the guide's 0.1–0.3 dB in series and 0.3–1.1 dB in parallel.
  const loss = (k: number) => F.map((hz) => at(w[k]!.freq, w[k]!.spl, hz) - at(w0[k]!.freq, w0[k]!.spl, hz));
  for (const k of [0, 1]) loss(k).forEach((db) => assert.ok(db <= -0.07 && db >= -0.3, `series loss ${db}`));
  for (const k of [2, 3]) loss(k).forEach((db) => assert.ok(db <= -0.3 && db >= -1.12, `parallel loss ${db}`));
  // Same gain: parallel 5.2–5.8 dB louder with the 0.15 Ω.
  for (const box of [0, 1]) F.forEach((hz) => {
    const d = at(v[box + 2]!.freq, v[box + 2]!.spl, hz) - at(v[box]!.freq, v[box]!.spl, hz);
    assert.ok(d >= 5.19 && d <= 5.8, `same voltage, box ${box} at ${hz} Hz: ${d}`);
  });
  // Impedance: a quarter in parallel; 4.25–16.3 Ω in series in the sealed box, peak at 52.7 Hz.
  near(Math.max(...w[0]!.impedanceOhm), 16.3, 0.05, "series sealed impedance peak");
  near(Math.max(...w[2]!.impedanceOhm), 4.07, 0.02, "parallel sealed impedance peak");
  near(Math.min(...w[2]!.impedanceOhm), 1.06, 0.01, "parallel sealed impedance minimum");
  // Max SPL on the Kicker: series amp-limited, parallel at the coil rating; +1.46 dB without Rg, 0.6–1.2 dB with it, 0 where the port limits.
  const max = (r: (typeof w)[number], hz: number) => at(r.freq, r.maxSpl, hz);
  const lim = (r: (typeof w)[number], hz: number) => r.limitedBy[r.freq.findIndex((f) => f >= hz)];
  assert.equal(lim(w[0]!, 50), "amp");
  assert.equal(lim(w[2]!, 50), "thermal");
  assert.equal(lim(w[1]!, 25), "port");
  assert.equal(lim(w[3]!, 25), "port");
  near(max(w0[2]!, 50) - max(w0[0]!, 50), 1.46, 0.02, "max SPL gain without Rg");
  for (const box of [0, 1]) [30, 40, 50, 60, 80, 100, 150].forEach((hz) => {
    const d = max(w[box + 2]!, hz) - max(w[box]!, hz);
    assert.ok(d >= 0.6 && d <= 1.25, `max SPL gain, box ${box} at ${hz} Hz: ${d}`);
  });
  near(max(w[3]!, 25), max(w[1]!, 25), 0.01, "port-limited at 25 Hz");
});

test("round vs slot port guide: tuning, end correction, air speed, compression, max SPL and pipe resonance", async () => {
  const { ventedFb, portLengthForFb, portPipeResonance, portEffectiveLength } = await import("../packages/engine/src/index.ts");
  const lumped = run("port-shape").map((d) => d.result);
  const pipes = run("port-shape-pipes").map((d) => d.result);
  [35.0, 35.0, 30.6].forEach((fb, i) => near(lumped[i]!.summary.fb!, fb, 0.05, `box ${i + 1} tuning`));
  // The end-correction table: the slot at 41.9 cm in 40 L, and the length for 35 Hz.
  const slot = { shape: "slot" as const, width_cm: 25.5, height_cm: 3.18, length_cm: 41.9 };
  const table: [number, number, number][] = [[0.732, 35.0, 41.9], [0.849, 34.6, 40.7], [0.888, 34.5, 40.4], [1.2, 33.4, 37.2], [1.5, 32.5, 34.1], [2.227, 30.6, 26.7]];
  for (const [k, fb, len] of table) {
    near(ventedFb(40, slot, 1, k), fb, 0.05, `slot tuning with K ${k}`);
    near(portLengthForFb(40, slot, 35, 1, k), len, 0.05, `slot length for 35 Hz with K ${k}`);
  }
  near(portEffectiveLength(slot) * 100, 49.3, 0.05, "slot effective length");
  near(portPipeResonance(slot), 347, 1.5, "slot pipe resonance");
  [[15, 765], [20, 625], [26, 513], [30, 458]].forEach(([l, f]) => near(portPipeResonance({ shape: "round", diameter_cm: 10.16, length_cm: l! }), f!, 1, `4in tube ${l} cm`));
  // Air speed, compression and max SPL at 350 W.
  const vmax = (r: (typeof lumped)[number]) => Math.max(...Array.from(r.portVelocity!).filter((_, i) => r.freq[i]! > 15));
  near(vmax(lumped[0]!), 11.0, 0.1, "flared port mouth speed");
  near(vmax(lumped[1]!), 21.6, 0.1, "slot speed");
  near(lumped[0]!.summary.portCompression!.db, 0.68, 0.05, "flared port compression");
  near(lumped[1]!.summary.portCompression!.db, 1.68, 0.05, "slot compression");
  const want = [[105.7, 109.7, 112.3], [102.3, 106.3, 109.8]];
  want.forEach((row, i) => [30, 35, 40].forEach((hz, k) => near(at(lumped[i]!.freq, lumped[i]!.maxSpl, hz), row[k]!, 0.06, `box ${i + 1} max SPL at ${hz} Hz`)));
  // Pipe resonance: a peak near 347 Hz for the round port, near 268 Hz for the longer slot.
  const peakNear = (r: (typeof pipes)[number], lo: number, hi: number) => {
    let best = -Infinity, f = 0;
    r.freq.forEach((x, i) => { if (x > lo && x < hi && r.spl[i]! > best) { best = r.spl[i]!; f = x; } });
    return f;
  };
  near(peakNear(pipes[0]!, 300, 400), 347, 6, "round port pipe peak");
  near(peakNear(pipes[2]!, 230, 300), 268, 6, "longer slot pipe peak");
});

test("Hofmann's Iron Law guide: efficiency, the law's constant, same-box SPL at 1 W and max SPL", async () => {
  const { alignmentDriver } = await import("../packages/web/src/sim.ts");
  const { ventedAlignmentFor } = await import("../packages/web/src/presets.ts");
  const { withDriver, ventedWith, byKind } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const c = 343.2;
  const k: number[] = [];
  for (const [id, db, vb, fb, f3] of [["bc-speakers/18sw115-8ohm", 94.8, 70.4, 41.1, 49.0], ["dayton-audio/ss18-22", 88.9, 167.9, 22.1, 22.9]] as const) {
    const s = withDriver({ ...DEFAULT_STATE, power: 1 }, id);
    const v = solveDriver(s).values;
    const eta = ((4 * Math.PI ** 2) / c ** 3) * v.fs! ** 3 * (v.vas_l! / 1000) / v.qes!;
    near(112.1 + 10 * Math.log10(eta), db, 0.06, `${id} 1 W efficiency`);
    const a = ventedAlignmentFor(alignmentDriver(solveDriver(s), s)!, 1)!;
    assert.equal(a.name, "QB3");
    near(a.vb_l, vb, 0.06, `${id} QB3 volume`);
    near(a.fb, fb, 0.06, `${id} QB3 tuning`);
    const box = { ...ventedWith(byKind(DEFAULT_STATE, "vented") as never, "QB3", Math.round(a.vb_l * 10) / 10, Math.round(a.fb * 10) / 10, { shape: "round", diameter_cm: 15 }), id: "x" };
    const r = runDesigns({ ...s, designs: [box] }, solveDriver(s))[0]!.result;
    near(r.summary.f3!, f3, 0.06, `${id} QB3 F3`);
    k.push(eta / (r.summary.f3! ** 3 * (a.vb_l / 1000)));
  }
  near(10 * Math.log10(k[1]! / k[0]!), 0.3, 0.05, "the two drivers' Iron Law constants");
  near(k[0]! * 1e6, 2.26, 0.01, "PA kη"); near(k[1]! * 1e6, 2.40, 0.01, "home kη");
  // Both drivers in both ported boxes and the sealed box, at 1 W; rows: B&C (PA, home), Dayton (PA, home).
  const P = run("iron-law").map((d) => d.result);
  const S = run("iron-law-sealed").map((d) => d.result);
  const spl = (r: (typeof P)[number], hz: number) => at(r.freq, r.spl, hz);
  const want: [typeof P[number], number[]][] = [
    [P[0]!, [81.2, 87.8, 93.0, 94.5, 95.3]], [P[2]!, [80.1, 86.6, 93.7, 90.3, 89.6]],
    [P[1]!, [84.7, 86.2, 88.3, 93.7, 94.9]], [P[3]!, [85.3, 87.0, 88.4, 89.5, 89.3]],
    [S[0]!, [79.8, 82.3, 85.7, 93.3, 94.8]], [S[1]!, [80.6, 82.9, 85.7, 89.1, 89.1]],
  ];
  want.forEach(([r, row], i) => [25, 30, 40, 100, 150].forEach((hz, j) => near(spl(r, hz), row[j]!, 0.06, `row ${i} at ${hz} Hz`)));
  near(P[3]!.summary.f3!, 26.2, 0.1, "home box F3 with the Dayton");
  near(P[0]!.summary.f3!, 34.9, 0.1, "PA box F3 with the B&C");
  // Max SPL: ported home box and sealed.
  const max = (r: (typeof P)[number], hz: number) => at(r.freq, r.maxSpl, hz);
  [[20, 0], [25, 0.6], [30, -0.3], [40, 0.4], [60, 2.9], [100, 5.4]].forEach(([hz, d]) => near(max(P[1]!, hz!) - max(P[3]!, hz!), d!, 0.06, `home box max SPL difference at ${hz} Hz`));
  [[15, -4.6], [20, -3.8], [30, -1.9]].forEach(([hz, d]) => near(max(S[0]!, hz!) - max(S[1]!, hz!), d!, 0.06, `sealed max SPL difference at ${hz} Hz`));
});

test("baffle step guide: loss, step frequency, compensation, excursion and max SPL", async () => {
  const { baffleStepFrequency } = await import("../packages/engine/src/index.ts");
  const { baffleOf } = await import("../packages/web/src/sim.ts");
  const r = (name: string) => run(name)[0]!.result;
  const ib = r("baffle-ib"), free = r("baffle-free"), eq3 = r("baffle-eq3"), pas = r("baffle-passive");
  const spl = (x: typeof ib, hz: number) => at(x.freq, x.spl, hz);
  [[40, 87.4], [100, 87.8], [200, 87.9], [500, 87.9]].forEach(([hz, v]) => near(spl(ib, hz!), v!, 0.06, `infinite baffle at ${hz} Hz`));
  [[40, 81.5], [100, 82.4], [200, 83.9], [300, 85.3], [500, 87.6], [1000, 89.5]].forEach(([hz, v]) => near(spl(free, hz!), v!, 0.06, `free-standing at ${hz} Hz`));
  [[40, -5.8], [100, -5.4], [200, -4.0], [300, -2.6]].forEach(([hz, v]) => near(spl(free, hz!) - spl(ib, hz!), v!, 0.06, `loss at ${hz} Hz`));
  const s = EXAMPLES["baffle-free"]!();
  const b = baffleOf(s, solveDriver(s).values.sd_cm2)!;
  near(baffleStepFrequency(b), 271, 1, "step frequency");
  near(free.summary.f3!, 31.1, 0.06, "F3 unchanged");
  // +3 dB shelf: level, F3 and excursion at 2.83 V.
  near(spl(eq3, 40), 84.5, 0.06, "+3 dB shelf at 40 Hz");
  near(spl(eq3, 100), 85.1, 0.06, "+3 dB shelf at 100 Hz");
  near(eq3.summary.f3!, 27.8, 0.06, "+3 dB shelf F3");
  near(at(free.freq, free.excursionMm, 40), 1.54, 0.02, "excursion at 40 Hz");
  near(at(eq3.freq, eq3.excursionMm, 40), 2.16, 0.02, "excursion at 40 Hz with +3 dB");
  // Passive 2.4 mH ∥ 5.6 Ω: 81–84 dB from 40 Hz to 1 kHz.
  near(spl(pas, 40), 81.2, 0.06, "passive at 40 Hz");
  [60, 100, 200, 300, 500, 1000].forEach((hz) => { const v = spl(pas, hz); assert.ok(v >= 81.9 && v <= 84.2, `passive at ${hz} Hz: ${v}`); });
  // Max SPL: infinite baffle vs free-standing.
  [[30, 95.9, 90.0], [50, 97.6, 91.9], [100, 103.3, 97.9]].forEach(([hz, a, f]) => {
    near(at(ib.freq, ib.maxSpl, hz!), a!, 0.06, `max SPL infinite baffle at ${hz} Hz`);
    near(at(free.freq, free.maxSpl, hz!), f!, 0.06, `max SPL free-standing at ${hz} Hz`);
  });
  // The step for other baffles.
  const shape = (width: number, height: number, x: number, y: number) => baffleStepFrequency({ ...b, width: width / 100, height: height / 100, x: x / 100, y: y / 100 });
  near(shape(20, 20, 10, 10), 340, 3, "20 cm square");
  near(shape(30, 30, 15, 15), 217, 3, "30 cm square");
  near(shape(20, 100, 10, 25), 186, 3, "20 × 100 tower");
});

test("shaped cabinets guide: four shapes sized to the same net volume, their sizes, modes and the shortcuts' errors", async () => {
  const { grossVolume, insideLongest_cm, lowestMode_hz } = await import("../packages/engine/src/index.ts");
  const { shapeOf, volumeFor, linkedDesign } = await import("../packages/web/src/sim.ts");
  const want = {
    "shape-box": { dims: [49.3, 79.7, 30.4], gross: 93.2, net: 83.4, outer: 119, foot: 0.15, long: 76.1, mode: 226 },
    "shape-tube": { dims: [36.8, 98.5], gross: 90.48, net: 83.5, outer: 97, foot: 0.11, long: 90.9, mode: 189 },
    "shape-sphere": { dims: [58.7], gross: 90.48, net: 83.5, outer: 106, foot: 0.27, long: 55.7, mode: 409 },
    "shape-wedge": { dims: [53.2, 53.2, 31.9, 31.9, 63.9], gross: 93.28, net: 83.5, outer: 118, foot: 0.28, long: 60.3, mode: 285 },
  } as const;
  for (const [name, w] of Object.entries(want)) {
    const s = EXAMPLES[name]!();
    const v = s.volume;
    const dims = v.shape === "box" ? [v.width_cm, v.height_cm, v.depth_cm] : v.shape === "cylinder" ? [v.diameter_cm, v.height_cm] : v.shape === "sphere" ? [v.diameter_cm] : [v.width_cm, v.depth_cm, v.topWidth_cm, v.topDepth_cm, v.height_cm];
    assert.deepEqual(dims, w.dims, `${name} size`);
    const r = volumeFor(s, linkedDesign(s));
    const sh = shapeOf(v);
    near(r.gross_l, w.gross, 0.006, `${name} gross`);
    near(r.net_l, w.net, 0.06, `${name} net`);
    near(grossVolume(sh, 0), w.outer, 0.5, `${name} outside volume`);
    const foot = v.shape === "box" || v.shape === "frustum" ? v.width_cm * v.depth_cm : Math.PI * (v.diameter_cm / 2) ** 2;
    near(foot / 10000, w.foot, 0.005, `${name} floor space (m²)`);
    near(insideLongest_cm(sh, v.wall_mm), w.long, 0.05, `${name} longest run`);
    near(lowestMode_hz(sh, v.wall_mm, 343.6), w.mode, 0.5, `${name} lowest mode`);
    const d = run(name)[0]!.result.summary;
    near(d.fb!, 23.8, 0.05, `${name} tuning`);
    near(d.f3!, 24.4, 0.05, `${name} F3`);
    assert.equal(run(name)[0]!.design.kind, "vented");
  }
  // Deductions: driver 3.01 L, port 4.02 L, bracing 2.80 L.
  const box = volumeFor(EXAMPLES["shape-box"]!(), linkedDesign(EXAMPLES["shape-box"]!()));
  assert.deepEqual(box.deductions.map((x) => Math.round(x.litres * 100) / 100), [3.01, 4.02, 2.8]);
  // The tube entered wrongly.
  const tube = EXAMPLES["shape-tube"]!();
  const as = (patch: Partial<typeof tube.volume>) => { const t = { ...tube, volume: { ...tube.volume, ...patch } }; return { net: volumeFor(t, linkedDesign(t)).net_l, fb: runDesigns(t, solveDriver(t))[0]!.result.summary.fb! }; };
  near(as({ capWall_mm: null }).net, 89.8, 0.05, "caps = wall");
  near(as({ capWall_mm: null }).fb, 22.9, 0.05, "caps = wall tuning");
  near(as({ diameter_cm: 35.6 }).net, 77.5, 0.05, "ID as OD");
  near(as({ diameter_cm: 35.6 }).fb, 24.7, 0.05, "ID as OD tuning");
  // Standing waves across a tube, the pipe resonance.
  near((1.8412 * 343.6) / (Math.PI * 0.356), 565, 1, "tube across");
  // The shortcuts: the frustum formula on a wedge, and upright walls on a pyramid.
  const wedge = (q: number) => grossVolume({ kind: "frustum", bottomWidth_cm: 60, bottomDepth_cm: 60, topWidth_cm: 60, topDepth_cm: 60 * q, height_cm: 50 });
  const naive = (q: number) => (50 / 3) * (3600 + 3600 * q + Math.sqrt(3600 * 3600 * q)) / 1000;
  near(wedge(0), 90, 1e-9, "wedge to an edge");
  near(naive(0), 60, 1e-9, "frustum formula on it");
  near((naive(0.5) / wedge(0.5) - 1) * 100, -1.9, 0.05, "half-deep top");
  near(grossVolume({ kind: "frustum", bottomWidth_cm: 50, bottomDepth_cm: 50, topWidth_cm: 0, topDepth_cm: 0, height_cm: 40 }, 18), 22.0, 0.05, "pyramid inside");
  // A sloping board is t / cos θ wide across: 45°, and the example's tapered box.
  near(18 / Math.cos(Math.PI / 4), 25.5, 0.05, "18 mm at 45°");
  const wv = EXAMPLES["shape-wedge"]!().volume;
  const slope = Math.atan((wv.width_cm - wv.topWidth_cm) / 2 / wv.height_cm);
  near((slope * 180) / Math.PI, 9.5, 0.05, "example slope");
  near(18 / Math.cos(slope), 18.25, 0.005, "18 mm at the example slope");
  // The car wedge: exact against the shortcut and against the tapered shape.
  const car = { kind: "wedge", width_cm: 80, height_cm: 38, topDepth_cm: 25, bottomDepth_cm: 40 } as const;
  near(grossVolume(car, 18), 75.6, 0.005, "car wedge");
  near((76.4 * 34.4 * (32.5 - 3.6)) / 1000, 75.95, 0.005, "car wedge shortcut");
  near(((76.4 * 34.4 * (32.5 - 3.6)) / 1000 / grossVolume(car, 18) - 1) * 100, 0.47, 0.005, "shortcut error");
  const tapered = grossVolume({ kind: "frustum", bottomWidth_cm: 80, bottomDepth_cm: 40, topWidth_cm: 80, topDepth_cm: 25, height_cm: 38 }, 18);
  near((tapered / grossVolume(car, 18) - 1) * 100, 0.2, 0.05, "tapered shape on a car wedge");
  near(90 - Math.atan2(380, 150) * 180 / Math.PI, 21.5, 0.05, "bevel");
});

test("amplifier matching guide: the text's claims about the amp's limits, the sub's load and the four wirings (its numbers come from the engine and site/figures.ts at build)", async () => {
  const { ampLimitsFromRatings, ampPowerInto } = await import("../packages/web/src/ampRating.ts");
  const { figure } = await import("./figures.ts");
  // The Crown XLS 1002 as a voltage and a current limit, per channel and bridged (the datasheet table is typed).
  const ch = ampLimitsFromRatings([{ watts: 350, ohms: 4 }, { watts: 550, ohms: 2 }])!;
  assert.deepEqual(ch, { volts: 37.4, amps: 16.6 });
  assert.deepEqual(ampLimitsFromRatings([{ watts: 700, ohms: 8 }, { watts: 1100, ohms: 4 }]), { volts: 74.8, amps: 16.6 });
  assert.ok(ampPowerInto(ch, 8) < 215, "the 8 Ω rating sits above the model's curve");
  near(Math.sqrt(215 * 8), 41.5, 0.05, "8 Ω rating's voltage");
  // The sub's rating as a voltage, and the amp's 4 Ω watts in the sub's V²/Re terms (typed arithmetic in the text).
  near(Math.sqrt(400 * 3.1), 35.2, 0.05, "volts for 400 W into Re");
  near(37.4 ** 2 / 3.1, 451, 0.5, "350 W @ 4 Ω as V²/Re");
  near(20 * Math.log10(37.4 / 35.2), 0.53, 0.005, "XLS 1002 headroom");
  near(20 * Math.log10(45.8 / 35.2), 2.29, 0.005, "XLS 1502 headroom");
  near((2 * 37.4 ** 2) / 3.1, 902, 1, "clipped to a square wave, V²/Re");
  // Headroom section: a sine's peak, pink noise (6 dB crest) under the same peak, its power on Re.
  near(37.4 * Math.SQRT2, 52.9, 0.05, "XLS 1002 peak volts");
  near((37.4 * Math.SQRT2) / 2, 26.4, 0.05, "pink noise (peaks twice the RMS) average under that peak");
  near(((37.4 * Math.SQRT2) / 2) ** 2 / 3.1, 226, 1, "that average on the sub's Re");
  near(45.8 * Math.SQRT2, 64.8, 0.05, "XLS 1502 peak volts");
  near((45.8 * Math.SQRT2) / 2, 32.4, 0.05, "XLS 1502 pink average");
  near(((45.8 * Math.SQRT2) / 2) ** 2 / 3.1, 338, 1, "XLS 1502 pink average on Re");
  const v = figure("amp-matching").values as Record<string, number>;
  const r = (name: string) => run(name)[0]!.result;
  const one = r("amp-one"), par = r("amp-parallel"), ser = r("amp-series"), bri = r("amp-bridged");
  // A "4 Ω" sub just under 80 % of 4 Ω at its lowest; the parallel pair dips under 2 Ω.
  assert.ok(v.oneMinPct! < 80 && v.oneMinPct! > 75, "just below IEC's 80 %");
  assert.ok(v.parZTune! < 2 && v.parMin! < v.parZTune!, "parallel dips under 2 Ω");
  // At the tuning the port's throat limits first (#1227), under the amp's current; the amp's current is the limit
  // just above the tuning and again higher up, where the pair wants more than it has.
  assert.ok(v.ampFrom! > 23.8 && v.ampTo! < 30 && v.ampAgain! > 60, "current-limited just above the tuning and higher up");
  assert.ok(v.wantTune! < 16.6 && v.wantPeak! > 20, "under the amp's current at the tuning, past it higher up");
  assert.ok(v.shortTune! < 0.5 && v.short150! > v.short100! && v.short100! > 0.8, "small at the tuning, bigger up top");
  // The four wirings: series on one channel is voltage-limited and barely louder than one sub; bridged and parallel ~6 dB up.
  const m = (x: typeof one, f: number) => at(x.freq, x.maxSpl, f);
  assert.ok(m(ser, 30) - m(one, 30) < 1, "series barely louder than one sub");
  near(m(bri, 30) - m(ser, 30), 5.5, 0.5, "bridged 5.5 dB over series at 30 Hz");
  assert.ok(Math.abs(m(par, 30) - m(bri, 30)) < 0.5, "parallel and bridged alike at 30 Hz");
  assert.ok(ser.limitedBy[ser.freq.findIndex((f) => f >= 30)] === "amp" && !bri.limitedBy.includes("amp"), "series hits the amp; bridged never does");
  assert.ok(v.peakBri! < v.peakPar! && v.peakSer! < v.peakOne!, "bridged and series draw less current");
});


test("sealed / ported / PR guide: presets, rules of thumb, the three boxes at 350 W with and without a filter", async () => {
  const { sizeAllForDriver } = await import("../packages/web/src/presets.ts");
  const { boxSuits } = await import("../packages/web/src/boxType.ts");
  const { withDriver, prParams, BOX_TYPES } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  // The presets still give the example's boxes (so the guide can't drift from the app).
  let s0 = withDriver({ ...DEFAULT_STATE, power: 350 }, "dayton-audio/rss265hf-4");
  s0 = { ...s0, designs: s0.designs.map((d) => (d.kind === "pr" ? ({ ...d, prName: "Dayton Audio RSS265-PR", params: prParams("dayton-audio/rss265-pr"), count: 2, extra: [] } as typeof d) : d)) };
  const sized = sizeAllForDriver(s0);
  const by = (k: string) => sized.state.designs.find((d) => d.kind === k) as any;
  assert.equal(by("sealed").vb_l, BOX_TYPES.sealed_l); assert.equal(by("sealed").preset, "Qtc 0.707");
  assert.equal(by("vented").vb_l, BOX_TYPES.vented_l); assert.equal(by("vented").targetFb, BOX_TYPES.fb); assert.equal(by("vented").preset, "QB3");
  assert.equal(by("pr").addedMass_g, 164);
  assert.match(sized.changed.join("\n"), /a 7\.5 cm flared port \(still over the chuffing line at its 350 W rating\)/);
  // The textbook box the guide mentions: Keele's formula with the app's Qts (from Qes and Qms).
  const qts = (0.53 * 3.06) / (0.53 + 3.06);
  near(15 * qts ** 2.87 * 54, 82.8, 0.05, "Keele Vb");
  near(54 / ((0.707 / qts) ** 2 - 1), 37.3, 0.05, "Qtc 0.707: Vas / ((Qtc/Qts)² − 1)");
  // The rules of thumb for the three drivers in the table.
  const suits = [boxSuits(29.6, 0.69, 3.25)!, boxSuits(25.6, 0.53, 3.06)!, boxSuits(35, 0.4, 1.87)!];
  assert.deepEqual(suits.map((b) => [Math.round(b.ebp), Math.round(b.qts * 100) / 100, b.text]), [
    [43, 0.57, "leans sealed, ported can work too"], [48, 0.45, "leans sealed, ported can work too"], [88, 0.33, "leans ported, sealed can work too"],
  ]);
  // The three boxes, filtered (the example) and not.
  const all = (name: string) => run(name).map((d) => d.result as any);
  const [se, po, pr] = take(all("box-types-example"), 3);
  const [se0, po0, pr0] = take(all("box-types-nofilter"), 3);
  const ix = (r: any, hz: number) => (r.freq as Float64Array).findIndex((f) => f >= hz);
  const peak = (r: any, k: string, lo = 10, hi = 500) => { let b = { v: -1, f: 0 }; r.freq.forEach((f: number, i: number) => { if (f >= lo && f <= hi && r[k][i] > b.v) b = { v: r[k][i], f }; }); return b; };
  const dip = (r: any, lo: number, hi: number) => { let b = { v: 1e9, f: 0 }; r.freq.forEach((f: number, i: number) => { if (f >= lo && f <= hi && r.excursionMm[i] < b.v) b = { v: r.excursionMm[i], f }; }); return b; };
  // Values in the text come from the engine at build (site/liveNumbers.ts); these are its claims.
  assert.ok(po.summary.f3 < pr.summary.f3 && pr.summary.f3 < se.summary.f3, "ported deepest, then PR, then sealed");
  assert.ok(se.summary.f3 / po.summary.f3 > 1.9, "ported a full octave below sealed");
  const v = run("box-types-example")[1]!.design as any; assert.equal(v.length_cm, 50.5);
  assert.ok(peak(po, "portVelocity").v < 17, "port under the chuffing line at 350 W");
  for (const hz of [20, 25, 30, 40]) assert.ok(po.maxSpl[ix(po, hz)] > Math.max(se.maxSpl[ix(se, hz)], pr.maxSpl[ix(pr, hz)]), `ported loudest at ${hz} Hz`);
  const gap = (hz: number) => at(po.freq, po.maxSpl, hz) - at(se.freq, se.maxSpl, hz);
  assert.ok(gap(25) > 10 && gap(40) < 4, "a big lead at 25 Hz, a small one at 40 Hz");
  // Cone travel: with the filter all three still over Xmax; without it the ported cone > 3 × Xmax, PR next, sealed least.
  for (const r of [se, po, pr]) assert.ok(peak(r, "excursionMm").v > 12.3, "over Xmax with the filter");
  assert.ok(peak(po0, "excursionMm").v > 3 * 12.3 && peak(pr0, "excursionMm").v < peak(po0, "excursionMm").v && peak(se0, "excursionMm").v < peak(pr0, "excursionMm").v, "no filter: ported > PR > sealed");
  assert.ok(peak(pr0, "prExcursionMm").v > 24 && peak(pr, "prExcursionMm").v < 24, "PRs just past their 24 mm Xmax without the filter, under it with");
  near(dip(po, 18, 30).v, 6.27, 0.05, "ported dip"); near(dip(po, 18, 30).f, 22.5, 0.3, "at");
  // Group delay at 40 Hz within about 1 ms with the filter.
  assert.ok(Math.abs(at(po.freq, po.groupDelayMs, 40) - at(se.freq, se.groupDelayMs, 40)) < 1.5, "GD at 40 Hz close");
  // Watts each box takes before its first limit (from the 350 W the slider shows).
  const w = (r: any, hz: number) => 350 * 10 ** ((r.maxSpl[ix(r, hz)] - r.spl[ix(r, hz)]) / 10);
  ([[se, 183, 284], [po, 373, 278], [pr, 291, 276]] as const).forEach(([r, a, b], k) => { near(w(r, 25), a, 1, `W at 25 Hz ${k}`); near(w(r, 40), b, 1, `W at 40 Hz ${k}`); });
  // Where the sealed box out-plays the others, and the PR's notch.
  const below = (a: any) => { let f0 = 0; a.freq.forEach((f: number, i: number) => { if (f >= 10 && f <= 30 && a.maxSpl[i] < se.maxSpl[i]) f0 = f; }); return f0; };
  near(below(po), 15.6, 0.3, "sealed beats ported below"); near(below(pr), 19.2, 0.3, "sealed beats PR below");
  near(19.6 * Math.sqrt(200 / 350), 14.8, 0.05, "PR resonance with 150 g");
  // The PR's other tunings: the preset's 164 g, and three disks.
  for (const [m, fb, f3] of [[164, 22.4, 23.15], [225, 20.7, 26.21]]) {
    const s = EXAMPLES["box-types-example"]!();
    const t = { ...s, designs: [{ ...s.designs[2]!, addedMass_g: m } as any] };
    const r = runDesigns(t, solveDriver(t))[0]!.result;
    near(r.summary.fb!, fb!, 0.05, `fb with ${m} g`); near(r.summary.f3!, f3!, 0.05, `F3 with ${m} g`);
  }
});

test("car subwoofer guide: what the text says about the three boxes (its numbers come from the engine at build: site/liveNumbers.ts)", () => {
  const peak = (f: Float64Array, y: ArrayLike<number>, lo: number, hi: number) => {
    let m = -Infinity, mf = 0;
    f.forEach((q, i) => { if (q >= lo && q <= hi && y[i]! > m) { m = y[i]!; mf = q; } });
    return [m, mf] as const;
  };
  const car = run("car-example");
  const out = run("car-nocabin");
  const [se, p33, p28] = take(car.map((d) => d.result), 3);
  const hump = (r: typeof se) => peak(r.freq, r.spl, 15, 200)[0] - at(r.freq, r.spl, 80);
  const xPeak = (r: typeof se) => peak(r.freq, r.excursionMm, 10, 200)[0];
  // "All three boxes reach the low 20s" in the car.
  car.forEach((d) => assert.ok(d.f3Room! > 19 && d.f3Room! < 25, `${d.design.name} F3 in the car ${d.f3Room}`));
  // "The ported boxes … sit 5–7 dB higher at 30–40 Hz with a hump"; the sealed box has the smallest hump.
  for (const p of [p33, p28]) for (const f of [30, 40]) {
    const d = at(p.freq, p.spl, f) - at(se.freq, se.spl, f);
    assert.ok(d > 4.5 && d < 7.5, `ported over sealed at ${f} Hz: ${d}`);
  }
  assert.ok(hump(se) < Math.min(hump(p33), hump(p28)), "sealed hump smallest");
  // The table's bold cells: the 28 Hz box loudest at 25 and 30 Hz, the 33 Hz box at 40 Hz.
  for (const f of [25, 30]) assert.ok(at(p28.freq, p28.spl, f) > Math.max(at(se.freq, se.spl, f), at(p33.freq, p33.spl, f)), `28 Hz box loudest at ${f} Hz`);
  assert.ok(at(p33.freq, p33.spl, 40) > Math.max(at(se.freq, se.spl, 40), at(p28.freq, p28.spl, 40)), "33 Hz box loudest at 40 Hz");
  // "Tuning lower … moves the hump down … makes it smaller."
  assert.ok(peak(p28.freq, p28.spl, 15, 200)[1] < peak(p33.freq, p33.spl, 15, 200)[1] && hump(p28) < hump(p33), "28 Hz hump lower and smaller");
  // "The sealed curve is the only one that crosses the red Xmax line"; "28 Hz box just under".
  assert.ok(xPeak(se) > 12.3 && xPeak(p33) < 12.3 && xPeak(p28) < 12.3 && xPeak(p28) > 11.5, "only sealed over Xmax");
  // Max SPL: the sealed box cone-limited up to 45 Hz; the 28 Hz box limited by power at 25 and 30 Hz.
  se.freq.forEach((f, i) => { if (f >= 10 && f <= 44) assert.equal(se.limitedBy[i], "xmax", `sealed at ${f} Hz`); });
  for (const f of [25, 30]) assert.equal(p28.limitedBy[p28.freq.findIndex((q) => q >= f)], "thermal", `28 Hz box at ${f} Hz`);
  // Both ports under the 17 m/s chuffing line.
  for (const p of [p33, p28]) assert.ok(peak(p.freq, p.portVelocity!, 10, 200)[0] < 17, "port under 17 m/s");
  // Out of the car: "the sealed box … is 14 dB down at 25 Hz"; the ported boxes "nearly flat" (humps under 2 dB).
  const [oSe, o33, o28] = take(out.map((d) => d.result), 3);
  const down25 = at(oSe.freq, oSe.spl, 80) - at(oSe.freq, oSe.spl, 25);
  assert.ok(down25 > 13.5 && down25 < 15, `sealed 25 Hz out of the car: ${down25}`);
  assert.ok(hump(o33) < 2 && hump(o28) < 2, "ported nearly flat out of the car");
  // "The excursion and port speed are exactly the same in the car and out of it."
  car.forEach((d, i) => {
    assert.deepEqual(Array.from(out[i]!.result.excursionMm), Array.from(d.result.excursionMm), `${d.design.name} excursion`);
    if (d.result.portVelocity) assert.deepEqual(Array.from(out[i]!.result.portVelocity!), Array.from(d.result.portVelocity), `${d.design.name} port speed`);
  });
  // No subsonic filter: the ported cones reach about 36 mm at 15 Hz, the sealed one 16 mm.
  const s0 = EXAMPLES["car-example"]!();
  const s = { ...s0, highPass: { ...s0.highPass, on: false } };
  const bare = runDesigns(s, solveDriver(s));
  [15.9, 35.9, 36.2].forEach((x, i) => near(at(bare[i]!.result.freq, bare[i]!.result.excursionMm, 15), x, 0.6, `${bare[i]!.design.name} at 15 Hz, no filter`));
});

test("compare drivers guide: RSS265HF-4 vs RSS265HO-4 at 350 W in 30 L sealed and 50 L ported at 26 Hz, and the boxes the app sizes for each", async () => {
  const peak = (f: Float64Array, y: ArrayLike<number>) => { let m = -Infinity; f.forEach((q, i) => { if (q >= 10 && q <= 300) m = Math.max(m, y[i]!); }); return m; };
  const rows = run("compare-example");
  assert.deepEqual(rows.map((d) => d.label), ["Sealed 30 L · RSS265HF-4", "Ported 50 L, 26 Hz · RSS265HF-4", "Sealed 30 L · RSS265HO-4", "Ported 50 L, 26 Hz · RSS265HO-4"]);
  // The numbers in the guide come from the engine at build (site/liveNumbers.ts); these are its claims.
  const [hfS, hfP, hoS, hoP] = take(rows.map((d) => d.result), 4);
  const spl = (r: typeof hfS, f: number) => at(r.freq, r.spl, f);
  const max = (r: typeof hfS, f: number) => at(r.freq, r.maxSpl, f);
  const between = (v: number, lo: number, hi: number, what: string) => assert.ok(v >= lo - 0.05 && v <= hi + 0.05, `${what}: ${v} (guide says ${lo}–${hi})`);
  // "Above 100 Hz all four curves sit together … the HO's only 0.7 dB less sensitive"; "within 1.6 dB at 100 Hz".
  near(hfS.summary.referenceSpl - hoS.summary.referenceSpl, 0.7, 0.06, "HO less sensitive");
  const at100 = rows.map((d) => spl(d.result, 100));
  assert.ok(Math.max(...at100) - Math.min(...at100) <= 1.65, "four curves within 1.6 dB at 100 Hz");
  // Sealed: the HF wins, 1.9–2.7 dB louder from 30 to 60 Hz; the HO over-damped.
  assert.ok(hfS.summary.f3! < hoS.summary.f3!, "HF sealed deeper");
  for (const f of [30, 40, 60]) between(spl(hfS, f) - spl(hoS, f), 1.9, 2.7, `sealed HF over HO at ${f} Hz`);
  // Ported: the HO a little deeper and louder at 25 Hz; the HF 2.5–2.7 dB louder from 40 to 60 Hz.
  assert.ok(hoP.summary.f3! < hfP.summary.f3! && spl(hoP, 25) > spl(hfP, 25), "HO ported deeper, louder at 25 Hz");
  for (const f of [40, 60]) between(spl(hfP, f) - spl(hoP, f), 2.5, 2.7, `ported HF over HO at ${f} Hz`);
  // "Between −0.8 and +1.3 dB of its passband from 30 Hz up" (HF ported, relative; up to 200 Hz, the sub's band).
  hfP.freq.forEach((f, i) => { if (f >= 30 && f <= 200) between(hfP.spl[i]! - hfP.summary.referenceSpl, -0.8, 1.3, `HF ported at ${f} Hz`); });
  // The HF past Xmax in both boxes, the HO in neither.
  const xPeak = (r: typeof hfS) => peak(r.freq, r.excursionMm);
  assert.ok(xPeak(hfS) > 12.3 && xPeak(hfP) > 12.3 && xPeak(hoS) < 12.3 && xPeak(hoP) < 12.3, "only the HF over Xmax");
  // Sealed ceilings the same within 0.2 dB (25–40 Hz); the HO's ported ceiling 2–3 dB higher at 25–30 Hz (2.5–3.0 before #1227's throat rule); the HO needs more volts.
  for (const f of [25, 30, 40]) assert.ok(Math.abs(max(hfS, f) - max(hoS, f)) <= 0.25, `sealed ceilings at ${f} Hz`);
  for (const f of [25, 30]) between(max(hoP, f) - max(hfP, f), 2.0, 3.0, `ported HO ceiling over HF at ${f} Hz`);
  assert.ok(at(hoS.freq, hoS.ampAtMax.volts, 30) > at(hfS.freq, hfS.ampAtMax.volts, 30), "HO needs more volts");
  // The ports under the chuffing line; both 67.4 cm (the text gives it).
  for (const d of [rows[1]!, rows[3]!]) {
    assert.ok(peak(d.result.freq, d.result.portVelocity!) < 17, `${d.label} port speed`);
    near((d.design as { length_cm: number }).length_cm, 67.4, 0.06, `${d.label} port length`);
  }
  // Size all for each driver: the boxes each one wants.
  const { sizeAllForDriver } = await import("../packages/web/src/presets.ts");
  const { withDriver } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const own = (id: string) => {
    const s = sizeAllForDriver(withDriver({ ...DEFAULT_STATE, power: 350 }, id)).state;
    return runDesigns(s, solveDriver(s)).filter((d) => d.design.kind === "sealed" || d.design.kind === "vented").map((d) => [d.vb_l, (d.design as { targetFb?: number }).targetFb ?? null, Math.round(d.result.summary.f3! * 10) / 10]);
  };
  assert.deepEqual(own("dayton-audio/rss265hf-4"), [[39.8, null, 41.1], [86.4, 22.3, 20.2]]);
  assert.deepEqual(own("dayton-audio/rss265ho-4"), [[10.6, null, 54.9], [19, 29.5, 31.6]]);
});

test("T/S parameters guide: DSA215-8 vs RSS210HF-4 at 21.7 V in the DSA215-8's own boxes, the presets, and the arithmetic in the text", async () => {
  const peak = (f: Float64Array, y: ArrayLike<number>) => { let m = -Infinity; f.forEach((q, i) => { if (q >= 10 && q <= 400) m = Math.max(m, y[i]!); }); return m; };
  const rows = run("ts-example");
  assert.deepEqual(rows.map((d) => d.label), ["Sealed 10.7 L · DSA215-8", "Ported 18 L, 41.7 Hz · DSA215-8", "Sealed 10.7 L · RSS210HF-4", "Ported 18 L, 41.7 Hz · RSS210HF-4"]);
  // The numbers come from the engine at build (site/liveNumbers.ts); the text's claims:
  const [dS, dP, rS, rP] = take(rows.map((d) => d.result), 4);
  // Each driver flat in its own boxes; the RSS210HF-4 bumps sealed (Qtc ~1) and booms ported (a ~6 dB hump near 57 Hz).
  assert.ok(Math.abs(dS.summary.qtc! - 0.707) < 0.03 && rS.summary.qtc! > 1, "Qtc: DSA215-8 ~0.707, RSS210HF-4 over 1");
  const rise = (r: typeof dS) => peak(r.freq, r.spl) - r.summary.referenceSpl;
  assert.ok(rise(dS) < 1 && rise(dP) < 1 && rise(rP) > 5, "flat vs booming");
  // The DSA215-8: early sealed roll-off, the port extends it; the RSS210HF-4 deeper sealed; the DSA215-8 louder (~4 dB).
  assert.ok(dP.summary.f3! < dS.summary.f3! && rS.summary.f3! < dS.summary.f3!, "F3 order");
  near(dS.summary.referenceSpl - rS.summary.referenceSpl, 3.9, 0.3, "DSA215-8 louder by about 4 dB");
  // Excursion: the DSA215-8 just at Xmax sealed, over it ported below tuning; the RSS210HF-4 under 9 mm sealed, over it ported.
  near(peak(dS.freq, dS.excursionMm), 5.5, 0.2, "DSA215-8 sealed at Xmax");
  assert.ok(peak(dP.freq, dP.excursionMm) > 5.5 && peak(rS.freq, rS.excursionMm) < 9 && peak(rP.freq, rP.excursionMm) > 9, "excursion claims");
  // Ports: the DSA215-8 a little over 17 m/s, the RSS210HF-4 well over; both 16.1 cm; the ported max SPL the same at 40 Hz (port-limited).
  const pk = (r: typeof dS) => peak(r.freq, r.portVelocity!);
  assert.ok(pk(dP) > 17 && pk(dP) < 20 && pk(rP) > 24, "port speeds");
  for (const d of [rows[1]!, rows[3]!]) near((d.design as { length_cm: number }).length_cm, 16.1, 0.06, `${d.label} port length`);
  near(at(dP.freq, dP.maxSpl, 40), at(rP.freq, rP.maxSpl, 40), 0.06, "ported max SPL equal at 40 Hz");
  // Size all for each driver: the example's boxes are the DSA215-8's.
  const { sizeAllForDriver } = await import("../packages/web/src/presets.ts");
  const { withDriver } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const own = (id: string) => {
    const s = sizeAllForDriver(withDriver({ ...DEFAULT_STATE, power: 80 }, id)).state;
    return runDesigns(s, solveDriver(s)).filter((d) => d.design.kind === "sealed" || d.design.kind === "vented").map((d) => [d.vb_l, (d.design as { targetFb?: number }).targetFb ?? null]);
  };
  assert.deepEqual(own("dayton-audio/dsa215-8"), [[10.7, null], [18, 41.7]]);
  assert.deepEqual(own("dayton-audio/rss210hf-4"), [[47.4, null], [80.9, 20.5]]);
  // The text's arithmetic: Qes from the parts, EBP, amplifier volts, efficiency ratio.
  near((2 * Math.PI * 35 * 0.0346 * 5.9) / 10.6 ** 2, 0.4, 0.001, "Qes");
  near(35 / 0.4, 87.5, 1e-9, "EBP");
  near(Math.sqrt(80 * 5.9), 21.7, 0.05, "volts");
  near(10 * Math.log10((35 ** 3 * 37.4) / 0.4 / ((29.6 ** 3 * 23.7) / 0.69)), 6.5, 0.05, "efficiency ratio dB");
  near(10 * Math.log10(5.9 / 3.1), 2.8, 0.05, "same volts into 3.1 vs 5.9 Ω");
  // The app's passband level per watt (into Re) matches the reference efficiency formula,
  // 112.0 + 10·log10(9.78e-10 · Vas · Fs³ / Qes) dB at 1 W, 1 m, half space: 88.0 and 81.4 dB.
  const perWatt = (i: number, re: number) => rows[i]!.result.summary.referenceSpl - 10 * Math.log10(21.7 ** 2 / re);
  const eta = (fs: number, vas: number, qes: number) => 112.02 + 10 * Math.log10((9.7822e-10 * vas * fs ** 3) / qes);
  near(eta(35, 37.4, 0.4), 88.0, 0.05, "DSA215-8 from η0");
  near(eta(29.6, 23.7, 0.69), 81.4, 0.05, "RSS210HF-4 from η0");
  near(perWatt(0, 5.9), eta(35, 37.4, 0.4), 0.2, "DSA215-8 app vs η0");
  near(perWatt(2, 3.1), eta(29.6, 23.7, 0.69), 0.3, "RSS210HF-4 app vs η0");
});

test("design assistant guide: the home-subwoofer defaults still put the example's driver and PR box first, and it opens to the example's boxes", async () => {
  const { TS_PARAMS } = await import("../packages/engine/src/index.ts");
  const { loadDatabase } = await import("../packages/db-tools/src/load.ts");
  const { prCandidate } = await import("./drivers.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const { evaluateDriver, goalFor, openResults, prefilter, prShortlist, rankResults, shortlistAllOrders } = await import("../packages/web/src/assistant.ts");
  const { limitsOf } = await import("../packages/web/src/sim.ts");
  const db = loadDatabase();
  const rows = db.drivers.map(({ id, data: d, flags }) => ({
    id, brand: d.brand, model: d.model, type: d.type, ohms: d.nominal_ohms,
    coil_ohms: d.voice_coils === 2 ? (d.ts_wiring === "series" ? d.nominal_ohms / 2 : d.nominal_ohms * 2) : undefined,
    size_in: d.size_in, fs: d.ts.fs, qts: d.ts.qts ?? (d.ts.qms * d.ts.qes) / (d.ts.qms + d.ts.qes), vas_l: d.ts.vas_l, xmax_mm: d.ts.xmax_mm,
    pe_w: d.ts.pe_w, sd_cm2: d.ts.sd_cm2, flags: flags.length ? flags.map((f) => f.code) : undefined,
  }));
  const recs = new Map(db.drivers.map((e) => [e.id, e.data]));
  const loaded = (id: string) => {
    const rec = recs.get(id)!;
    const ts: Record<string, number> = {};
    for (const k of Object.keys(TS_PARAMS)) { const v = (rec.ts as unknown as Record<string, number | undefined>)[k]; if (typeof v === "number") ts[k] = v; }
    return { name: `${rec.brand} ${rec.model}`, brand: rec.brand, nominal_ohms: rec.nominal_ohms, ts, le_mh: rec.ts.le_mh, xmax_mm: rec.ts.xmax_mm, pe_w: rec.ts.pe_w,
      dvcWiring: rec.voice_coils === 2 ? (rec.ts_wiring ?? "parallel") : undefined, cutout_mm: rec.physical?.cutout_mm, depth_mm: rec.physical?.depth_mm };
  };
  const goal = goalFor("home", "balanced");
  const cands = prefilter(rows as never, goal);
  const base = DEFAULT_STATE;
  let res = cands.flatMap((r) => evaluateDriver(base, r, loaded(r.id) as never, goal));
  // PR boxes are tried for the app's shortlist: the best drivers under every sort, not only Balanced.
  res = [...res, ...shortlistAllOrders(res, goal, (r) => prShortlist(r, cands)).flatMap((r) => evaluateDriver(base, r, loaded(r.id) as never, goal, "pr", db.passiveRadiators.map(prCandidate)))];
  const ranked = rankResults(res, goal);
  const top = ranked[0]!;
  assert.deepEqual([top.driverId, top.box, top.vb_l, top.fb, top.pr?.name, top.pr?.count, top.pr?.addedMass_g, top.over], ["dayton-audio/rss315ho-44", "pr", 43.5, 23, "Dayton Audio RSS315-PR", 2, 723, []]);
  near(top.f3, 24.94, 0.06, "PR F3");
  // Within its limits from 20 Hz up, but its cone and PRs pass Xmax below that: the card says so.
  assert.deepEqual(top.subsonic, { below_hz: 20, safe_w: 80 });
  assert.equal(top.pr!.prUse, 0.81);
  const mine = ranked.filter((r) => r.driverId === top.driverId);
  const ported = mine.find((r) => r.box === "vented")!;
  const sealed = mine.find((r) => r.box === "sealed")!;
  assert.deepEqual(ported.over, ["port"]);
  assert.equal(ported.safe_w, 37);
  assert.equal(sealed.vb_l, 23.6);
  assert.equal(ranked.findIndex((r) => r.driverId === "18-sound/18ntlw5000-8ohm" && r.box === "vented") + 1, 13);
  assert.equal(ranked.indexOf(sealed) + 1, 6);
  assert.equal(ranked.indexOf(ported) + 1, 736);
  assert.equal(sealed.subsonic, undefined);
  // Re-sorted: Deepest and Loudest on the same results; Smallest sizes the boxes again.
  const deep = rankResults(res, { ...goal, priority: "deep" })[0]!;
  assert.deepEqual([deep.driverId, deep.box, deep.vb_l, Math.round(deep.f3 * 10) / 10, deep.pr?.name, deep.over], ["diamond-audio/hxp102", "pr", 38.8, 19.2, "SB Acoustics SB34NRX-00", []]);
  const loud = rankResults(res, { ...goal, priority: "loud" })[0]!;
  assert.deepEqual([loud.driverId, loud.box, loud.vb_l, loud.loud_db, loud.pr?.name], ["earthquake-sound/sws-12x", "pr", 80, 109.5, "Dayton Audio RSS390-PR"]);
  const sgoal = goalFor("home", "small");
  const scands = prefilter(rows as never, sgoal);
  let sres = scands.flatMap((r) => evaluateDriver(base, r, loaded(r.id) as never, sgoal));
  sres = [...sres, ...shortlistAllOrders(sres, sgoal, (r) => prShortlist(r, scands)).flatMap((r) => evaluateDriver(base, r, loaded(r.id) as never, sgoal, "pr", db.passiveRadiators.map(prCandidate)))];
  const small = rankResults(sres, sgoal)[0]!;
  assert.deepEqual([small.driverId, small.box, small.vb_l, small.pr?.name, small.pr?.count, small.pr?.addedMass_g], ["gladen/sigma-sswx10", "pr", 18.4, "SEAS SL26R", 2, 628]);
  assert.ok(small.notes.some((n) => n.includes("won't all fit")));
  // The counts the guide gives for these defaults.
  const grade = (g: string) => ranked.filter((r) => (g === "over" ? r.over.length > 0 : g === "deep" ? !r.over.length && !!r.deep : !r.over.length && !r.deep)).length;
  assert.deepEqual([cands.length, ranked.length, grade("ok"), grade("deep"), grade("over")], [1068, 2029, 594, 86, 1349]);
  // Opening it with ported too, plus the sealed box, gives the example's designs.
  const opened = openResults(DEFAULT_STATE, loaded(top.driverId) as never, [top, ported, sealed], goal);
  const ex = EXAMPLES["assistant-example"]!();
  const strip = (d: object) => { const { id: _i, name: _n, ...x } = d as Record<string, unknown>; return x; };
  assert.deepEqual(opened.designs.map(strip), ex.designs.map(strip));
  assert.deepEqual([opened.power, opened.dvc], [ex.power, ex.dvc]);
  // The example at 300 W.
  const rows3 = run("assistant-example");
  const l = rows3.map((d) => limitsOf(d.result, ex.xmax_mm, false));
  near(l[0]!.x!, 9.53, 0.01, "PR cone");
  near(l[0]!.xpr!.mm, 13.96, 0.01, "PR travel");
  near(l[1]!.x!, 8.71, 0.01, "ported cone");
  near(l[1]!.vp!, 37.7, 0.06, "ported port speed");
  near(l[2]!.x!, 10.30, 0.01, "sealed cone");
  [24.9, 24.1, 42.9].forEach((f3, i) => near(rows3[i]!.result.summary.f3!, f3, 0.06, `${rows3[i]!.label} F3`));
  [106.8, 107.4, 101.0].forEach((db30, i) => near(at(rows3[i]!.result.freq, rows3[i]!.result.spl, 30), db30, 0.06, `${rows3[i]!.label} at 30 Hz`));
  // The trap: below 20 Hz the PR box's cone passes Xmax; a 24 dB/oct 18 Hz high-pass filter fixes it.
  near(at(rows3[0]!.result.freq, rows3[0]!.result.excursionMm, 15), 21.0, 0.06, "PR cone at 15 Hz");
  near(Math.max(...Array.from(rows3[2]!.result.excursionMm)), 11.3, 0.06, "sealed cone, 10 Hz up");
  const hp = { ...ex, highPass: { on: true, type: "butterworth" as const, order: 4, freq: 18 } };
  const withHp = runDesigns(hp, solveDriver(hp))[0]!.result;
  near(at(withHp.freq, withHp.excursionMm, 15), 9.1, 0.06, "PR cone at 15 Hz, filtered");
  near(withHp.summary.f3!, 25.5, 0.06, "PR F3, filtered");
});

test("passive radiator guide: the QB3 box, the finder's picks, the DS215-PR's tuning, excursion and the port it replaces", async () => {
  const { evaluatePrCandidates, rankPrResults, portLengthForFb } = await import("../packages/engine/src/index.ts");
  const { loadDatabase } = await import("../packages/db-tools/src/load.ts");
  const { prCandidate } = await import("./drivers.ts");
  const { driverInputOf, simOptionsOf, checkFromHz, airOf } = await import("../packages/web/src/sim.ts");
  const { prTuning, sizeAllForDriver } = await import("../packages/web/src/presets.ts");
  const { withDriver } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const s = EXAMPLES["pr-example"]!();
  // The box is the driver's QB3 preset.
  const vented = sizeAllForDriver(withDriver(DEFAULT_STATE, "dayton-audio/dsa215-8")).state.designs.find((d) => d.kind === "vented") as any;
  assert.deepEqual([vented.vb_l, vented.targetFb, vented.preset], [18, 41.7, "QB3"]);
  // The finder's three picks the guide lists.
  const res = rankPrResults([...evaluatePrCandidates(driverInputOf(s, solveDriver(s)), loadDatabase().passiveRadiators.map(prCandidate), { vb_l: 18, targetFb: 41.7, losses: { ql: s.settings.losses.ql, qa: s.settings.losses.qa }, sim: simOptionsOf(s), fMin: checkFromHz(s.highPass.on) })].flat());
  const pick = (name: string, count: number) => res.find((r) => r.name === name && r.count === count)!;
  for (const [name, count, g, f3, use] of [["Dayton Audio DSA270-PR", 1, 79, 50.7, 47], ["Dayton Audio DS215-PR", 1, 4, 52.5, 74], ["SB Acoustics SB20PFC-00", 2, 48, 50.4, 39]] as const) {
    const r = pick(name, count);
    assert.equal(Math.round(r.addedMass_g!), g, name); near(r.f3!, f3, 0.06, `${name} F3`); assert.equal(Math.round(r.prUse! * 100), use, name);
  }
  near(prTuning(s.designs[1] as any, 18, airOf(s)).bare(), 42.8, 0.06, "DS215-PR bare tuning");
  // The example at 35 W with the 30 Hz filter.
  const [po, pr] = take(runDesigns(s, solveDriver(s)).map((d) => d.result), 2);
  const max = (r: typeof po, k: "excursionMm" | "prExcursionMm" | "portVelocity") => Math.max(...Array.from(r[k]!).filter((_, i) => r.freq[i]! >= 10));
  // The numbers come from the engine at build; the claims: the port goes a little deeper, both within limits, the PR under its 75 % band.
  assert.ok(po.summary.f3! < pr.summary.f3! && pr.summary.f3! - po.summary.f3! < 6, "port a little deeper");
  assert.ok(max(pr, "excursionMm") < 5.5 && max(pr, "prExcursionMm") < 0.75 * 11, "within limits, PR under the band");
  // The port table: plain tubes for 41.7 Hz in 18 L.
  for (const [dia, len, v] of [[5, 15.1, 21.5], [6, 22.6, 14.9], [7, 31.6, 11.0]]) {
    const L = portLengthForFb(18, { shape: "round", diameter_cm: dia!, length_cm: 10 } as never, 41.7);
    near(L, len!, 0.06, `${dia} cm port length`);
    const t = { ...s, designs: [{ ...s.designs[0]!, diameter_cm: dia, length_cm: Math.round(L * 10) / 10 } as never] };
    near(max(runDesigns(t, solveDriver(t))[0]!.result, "portVelocity"), v!, 0.06, `${dia} cm port speed`);
  }
});

test("port, group delay and subsonic guides: their Keele box against the app's QB3 preset for the RSS315HF-4", async () => {
  const { alignmentDriver } = await import("../packages/web/src/sim.ts");
  const { ventedAlignmentFor } = await import("../packages/web/src/presets.ts");
  const { withDriver } = await import("./examples.ts");
  const { DEFAULT_STATE } = await import("../packages/web/src/state.ts");
  const s = withDriver(DEFAULT_STATE, "dayton-audio/rss315hf-4");
  const qb3 = ventedAlignmentFor(alignmentDriver(solveDriver(s), s)!, 1)!;
  near(qb3.vb_l, 75.6, 0.05, "QB3 Vb"); near(qb3.fb, 24.4, 0.05, "QB3 Fb");
  const keele = ventedAlignmentFor({ ...alignmentDriver(solveDriver(s), s)!, style: "textbook" }, 1)!;
  assert.equal(keele.name, "Keele"); near(keele.vb_l, 83.5, 0.05, "Keele Vb"); near(keele.fb, 23.8, 0.05, "Keele Fb");
});

test("deep-bass zone picture: the 8NDL51 passes Xmax only below 0.7 × its tuning at 55 W", async () => {
  const { limitsOf } = await import("../packages/web/src/sim.ts");
  const s = EXAMPLES["deep-bass-example"]!();
  const r = run("deep-bass-example")[0]!.result;
  near(r.summary.fb!, 59.3, 0.1, "tuning");
  const l = limitsOf(r, s.xmax_mm, false);
  assert.deepEqual(l.over, [], "not over");
  assert.ok(l.deep, "graded deep bass");
  near(l.deep!.below_hz, 41.6, 0.06, "zone edge");
  near(l.deep!.x_mm, 7.3, 0.06, "cone in the zone");
  assert.ok(l.x! < s.xmax_mm, "within Xmax above the zone");
});

test("every example gives each design its own id", () => {
  for (const [k, f] of Object.entries(EXAMPLES)) {
    const ids = f().designs.map((d) => d.id);
    assert.equal(new Set(ids).size, ids.length, k);
  }
});

test("Linkwitz Transform guide: the text's claims about the three boxes (its numbers come from the engine at build)", () => {
  const [lt, small, big] = take(run("lt-example").map((d) => d.result), 3);
  const pk = (y: ArrayLike<number>, f: Float64Array) => Math.max(...Array.from(y).filter((_, i) => f[i]! >= 10 && f[i]! <= 200));
  // The LT goes deepest, about 12 Hz below the big box; the small box alone is shallowest.
  assert.ok(lt.summary.f3! < big.summary.f3! - 10 && big.summary.f3! < small.summary.f3!, "F3 order");
  // Same max SPL at 25 Hz (within 0.2 dB): the LT doesn't make it louder.
  const m = [lt, small, big].map((r) => at(r.freq, r.maxSpl, 25));
  assert.ok(Math.max(...m) - Math.min(...m) <= 0.2, `max SPL at 25 Hz: ${m}`);
  // The small box needs the same amplifier with or without the LT, and more than the big box.
  near(at(lt.freq, lt.ampAtMax.volts, 25), at(small.freq, small.ampAtMax.volts, 25), 0.5, "LT and no-EQ volts at 25 Hz");
  assert.ok(at(small.freq, small.ampAtMax.watts, 25) > 2 * at(big.freq, big.ampAtMax.watts, 25), "the small box needs over twice the power");
  // The filter keeps the LT inside Xmax (12.3 mm) at 40 W; the boost is under about 12 dB.
  assert.ok(pk(lt.excursionMm, lt.freq) < 12.3, "LT inside Xmax");
  assert.ok(40 * Math.log10(small.summary.fc! / 25) < 12.2, "boost to 25 Hz about 12 dB or less");
  // Group delay: up at 20 Hz, down at 40 Hz, by a few ms.
  const gd = (r: typeof lt, hz: number) => at(r.freq, r.groupDelayMs, hz);
  assert.ok(gd(lt, 20) > gd(small, 20) && gd(lt, 20) - gd(small, 20) < 10, "LT adds a few ms at 20 Hz");
  assert.ok(gd(lt, 40) < gd(small, 40), "LT lowers it at 40 Hz");
});

test("isobaric guide: the text's claims about the single driver and the pair (its numbers come from the engine at build)", () => {
  const [single] = take(run("iso-single").map((d) => d.result), 1);
  const [par, parBig] = take(run("iso-pair").map((d) => d.result), 2);
  const [ser] = take(run("iso-series").map((d) => d.result), 1);
  const s60 = (r: typeof single) => at(r.freq, r.spl, 60);
  // Half the box, about the same response.
  for (const r of [par, ser]) {
    near(r.summary.f3!, single.summary.f3!, 1.5, "pair F3");
    near(r.summary.qtc!, single.summary.qtc!, 0.04, "pair Qtc");
  }
  // 3 dB less per watt either way; the same max SPL.
  for (const r of [par, ser]) {
    near(s60(single) - s60(r), 3, 0.5, "3 dB per watt");
    for (const f of [25, 30, 40]) near(at(r.freq, r.maxSpl, f), at(single.freq, single.maxSpl, f), 0.1, `max SPL at ${f} Hz`);
  }
  // Parallel: same volts, twice the amps. Series: twice the volts, same amps.
  const va = (r: typeof single) => [at(r.freq, r.ampAtMax.volts, 30), at(r.freq, r.ampAtMax.amps, 30)] as const;
  near(va(par)[0], va(single)[0], 2, "parallel volts");
  near(va(par)[1] / va(single)[1], 2, 0.1, "parallel amps ×2");
  near(va(ser)[0] / va(single)[0], 2, 0.1, "series volts ×2");
  // In the full box the pair is over-damped.
  assert.ok(parBig.summary.qtc! < 0.66, "pair in 37.3 L over-damped");
});

test("box stuffing guide: the text's claims about the stuffed sealed and filled ported boxes (its numbers come from the engine at build)", () => {
  const [empty, stuffed, big] = take(run("stuffing-sealed").map((d) => d.result), 3);
  const [lossy, over] = take(run("stuffing-sealed-losses").map((d) => d.result), 2);
  const rel = (r: typeof empty, hz: number) => at(r.freq, r.spl, hz) - r.summary.referenceSpl;
  // Stuffing closes only part of the gap: F3 under 1 Hz lower with losses, about 1 dB more at 30 Hz, less hump.
  const df3 = empty.summary.f3! - lossy.summary.f3!;
  assert.ok(df3 > 0 && df3 < 1, `F3 drop ${df3}`);
  near(rel(lossy, 30) - rel(empty, 30), 1, 0.4, "30 Hz gain");
  assert.ok(lossy.summary.qtc! < stuffed.summary.qtc! && stuffed.summary.qtc! < empty.summary.qtc!, "Qtc falls with stuffing and losses");
  assert.ok(big.summary.f3! < lossy.summary.f3!, "the full-size box still goes deeper");
  assert.ok(over.summary.f3! > empty.summary.f3!, "overstuffed is worse than empty");
  // Ported: filling tunes lower, gains at the very bottom, loses at 60 Hz, F3 rises, upper impedance peak drops.
  const [pe] = take(run("stuffing-ported-empty").map((d) => d.result), 1);
  const [pf] = take(run("stuffing-ported-filled").map((d) => d.result), 1);
  assert.ok(pf.summary.fb! < pe.summary.fb! - 2, "tunes lower");
  assert.ok(rel(pf, 30) > rel(pe, 30) && rel(pf, 60) < rel(pe, 60) - 1, "reshaped, not killed");
  assert.ok(pf.summary.f3! > pe.summary.f3! + 5, "F3 rises");
});

test("box losses guide: the text's claims about leakage, absorption and port losses (its numbers come from the engine at build)", () => {
  const r = (k: string) => run(k)[0]!.result;
  const qls = [100, 20, 10, 7, 5, 3].map((q) => r(`losses-ql${q}`));
  const pk = (x: typeof qls[0], lo: number, hi: number) => Math.max(...Array.from(x.impedanceOhm).filter((_, i) => x.freq[i]! >= lo && x.freq[i]! <= hi));
  // More leakage: higher F3, lower peaks, same tuning.
  for (let i = 1; i < qls.length; i++) {
    assert.ok(qls[i]!.summary.f3! > qls[i - 1]!.summary.f3!, "F3 rises");
    assert.ok(pk(qls[i]!, 10, 39) < pk(qls[i - 1]!, 10, 39) && pk(qls[i]!, 40, 200) < pk(qls[i - 1]!, 40, 200), "peaks drop");
    near(qls[i]!.summary.fb!, qls[0]!.summary.fb!, 0.05, "tuning stays");
  }
  // Ql 100 → 7–10: F3 up 4–6 Hz, about 1 dB at 40 Hz.
  const [q100, , q10, q7] = take(qls, 4);
  assert.ok(q10!.summary.f3! - q100!.summary.f3! >= 3.5 && q7!.summary.f3! - q100!.summary.f3! <= 6.5, "4–6 Hz");
  // Qa hits the upper peak hardest, Qp the lower one.
  const qa = r("losses-qa10"), qp = r("losses-qp10");
  assert.ok(pk(qa, 40, 200) < pk(q10!, 40, 200) - 5, "Qa: upper peak drops sharply");
  assert.ok(pk(qp, 10, 39) < pk(q10!, 10, 39) - 5, "Qp: lower peak drops");
  // Sealed: Ql 10 costs a few Hz.
  const d = r("losses-sealed-ql10").summary.f3! - r("losses-sealed-ql100").summary.f3!;
  assert.ok(d > 2 && d < 6, `sealed F3 +${d}`);
});

test("port chuffing guide: the text's claims about the six ports (its numbers come from the engine at build)", () => {
  const ports = run("port-sizes").map((d) => d.result);
  const v = (r: (typeof ports)[0]) => Math.max(...Array.from(r.portVelocity!).filter((_, i) => r.freq[i]! >= 10 && r.freq[i]! <= 200));
  const [p75, p10, p125, p15, slot, flared] = take(ports.map(v), 6);
  // Wider is slower; the verdicts against the 17 m/s line.
  assert.ok(p75! > 40 && p10! > 25 && p125! > 17 && p125! < 20, "too fast / chuffs / borderline");
  for (const q of [p15!, slot!, flared!]) assert.ok(q < 17, "quiet");
  // The slot is about as quiet as the 15 cm tube; the flares bring the 10 cm port's ends under the line.
  near(slot!, p15!, 3, "slot vs 15 cm");
  assert.ok(flared! < p10! / 2, "flared ends much slower than the plain 10 cm port");
  // The quiet ports are two to three times the 44 cm inside depth.
  const len = run("port-sizes").map((d) => (d.design as { length_cm: number }).length_cm);
  for (const i of [3, 4]) assert.ok(len[i]! > 2 * 40 && len[i]! < 3 * 44, `port ${i + 1} length ${len[i]}`);
});

test("subsonic filter guide: the text's claims about the five filter settings (its numbers come from the engine at build)", () => {
  const xmax = 14.3;
  const r = (k: string) => run(k)[0]!.result;
  const xpk = (x: ReturnType<typeof r>) => Math.max(...Array.from(x.excursionMm).filter((_, i) => x.freq[i]! >= 10 && x.freq[i]! <= 200));
  const off = r("subsonic-off"), hp12 = r("subsonic-12-20"), hp15 = r("subsonic-24-15"), hp18 = r("subsonic-24-18"), on = r("subsonic-on");
  assert.ok(xpk(off) > 2 * xmax, "no filter: over twice Xmax");
  assert.ok(xpk(hp15) > xmax, "24 dB/oct at 15 Hz still over");
  for (const x of [hp12, hp18, on]) assert.ok(xpk(x) < xmax, "within Xmax");
  assert.ok(xpk(on) < xpk(hp18) && xpk(hp18) < xpk(hp15), "higher filter, less excursion");
  // The 24 dB/oct at 20 Hz filter costs about a hertz of F3; 12 dB/oct costs more for similar protection.
  const cost = on.summary.f3! - off.summary.f3!;
  assert.ok(cost > 0.5 && cost < 2, `F3 cost ${cost}`);
  assert.ok(hp12.summary.f3! > on.summary.f3!, "12 dB/oct cuts more wanted bass");
  // The filter adds group delay at 25 Hz.
  assert.ok(at(on.freq, on.groupDelayMs, 25) > at(off.freq, off.groupDelayMs, 25) + 10, "group delay rises");
});

test("port tuning guide: the text's claims about volume, end correction and flares (its numbers come from the engine at build)", () => {
  const t = run("port-tuning-tables").map((d) => d.result.summary.fb!);
  // Less net volume, higher tuning; about 5 % higher Fb per 10 % less volume; a 10 % bigger box tunes lower.
  assert.ok(t[0]! < t[1]! && t[1]! < t[2]! && t[2]! < t[3]!, "tuning rises as volume is taken out");
  near(t[3]! / t[0]!, Math.sqrt(16.2 / 14.1), 0.01, "Fb ∝ 1/√V");
  assert.ok(t[4]! < t[0]! - 1, "bigger box tunes low");
  assert.ok(t[5]! > t[0]!, "flared ends tune higher at the same length");
  // More end correction, lower tuning.
  const k = ["port-tuning-k0614", "port-tuning-tables", "port-tuning-k085", "port-tuning-k1", "port-tuning-k12"].map((x) => run(x)[0]!.result.summary.fb!);
  for (let i = 1; i < k.length; i++) assert.ok(k[i]! < k[i - 1]!, "K up, Fb down");
  // Small's check: fL × fH ≈ Fs × Fb within 1 %.
  const r = run("port-tuning-example")[0]!.result;
  const pk = (lo: number, hi: number) => { let m = -Infinity, mf = 0; r.freq.forEach((f, i) => { if (f >= lo && f <= hi && r.impedanceOhm[i]! > m) { m = r.impedanceOhm[i]!; mf = f; } }); return mf; };
  const fb = r.summary.fb!;
  near(pk(10, fb) * pk(fb, 200) / (EXAMPLES["port-tuning-example"]!().ts.fs! * fb), 1, 0.01, "fL·fH / Fs·Fb");
});

test("transmission line guide: the text's claims about the three lines and the stuffing (its numbers come from the engine at build)", () => {
  const [tl, otl, mltl] = take(run("tl-example"), 3);
  const L = (d: typeof tl) => d!.design as Extract<typeof d.design, { kind: "line" }>;
  // Offset deepest and biggest; MLTL smallest and smoothest, its F3 within 1 Hz of the classic TL's; all within Xmax 5.5 mm at 25 W.
  for (const d of [tl, mltl]) assert.ok(otl!.result.summary.f3! < d!.result.summary.f3! - 3, "the offset TL goes deepest");
  near(tl!.result.summary.f3!, mltl!.result.summary.f3!, 1, "classic TL and MLTL F3");
  assert.ok(L(mltl).vb_l > L(tl).vb_l / 2 && L(mltl).vb_l < L(tl).vb_l * 0.6, "not much over half the classic TL");
  assert.ok(L(otl).vb_l > L(tl).vb_l && L(tl).vb_l > L(mltl).vb_l, "volume order");
  for (const d of [tl, otl, mltl]) assert.ok(Math.max(...Array.from(d!.result.excursionMm).filter((_, i) => d!.result.freq[i]! >= 10 && d!.result.freq[i]! <= 200)) < 5.5, "within Xmax");
  // The classic TL is shorter than a quarter wave at Fs (about 245 cm).
  assert.ok(L(tl).sections.reduce((a, x) => a + x.length_cm, 0) < 245 * 0.8, "shorter than λ/4");
  // Stuffing the first two thirds: each step smooths the response and costs a little bass; a little does most of the work.
  const score = (k: string, n = 0) => {
    const s = EXAMPLES[k]!();
    return scoreLine(driverInputOf(s, solveDriver(s)), s.designs[n] as Parameters<typeof scoreLine>[1], simOptionsOf(s))!;
  };
  const rows = [score("tl-stuff-0"), score("tl-stuff-2"), score("tl-example", 1), score("tl-stuff-8")];
  for (const n of [0, 1]) assert.ok(score("tl-example", 2).ripple < score("tl-example", n).ripple / 5, "the MLTL is by far the smoothest");
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i]!.ripple < rows[i - 1]!.ripple && rows[i]!.f3 > rows[i - 1]!.f3, "smoother, less bass");
  assert.ok(rows[0]!.ripple - rows[1]!.ripple > rows[1]!.ripple - rows[3]!.ripple, "a little stuffing does most of the work");
});

test("simulation vs measurement guide: the text's claims about tolerances, baffle step and a hot coil (its numbers come from the engine at build)", () => {
  const r = (k: string) => run(k)[0]!.result;
  const base = r("losses-ql10");
  const f3 = (k: string) => r(k).summary.f3!;
  // Tolerance moves the F3 of this small ported box by up to more than 10 Hz.
  assert.ok(f3("tol-fs-up") - base.summary.f3! > 10, "Fs +15 %: over 10 Hz higher");
  assert.ok(f3("tol-fs-down") < base.summary.f3! && f3("tol-vas-down") < base.summary.f3!, "Fs or Vas down: deeper");
  assert.ok(f3("tol-vas-up") > base.summary.f3! && f3("tol-qes-down") > base.summary.f3! && f3("tol-qes-up") < base.summary.f3!, "the other directions");
  // Baffle step: 4–6 dB less in the bass, less higher up.
  const bs = (hz: number) => at(base.freq, base.spl, hz) - at(r("sim-baffle").freq, r("sim-baffle").spl, hz);
  for (const hz of [40, 50, 60]) assert.ok(bs(hz) > 4 && bs(hz) < 6.5, `baffle step at ${hz} Hz: ${bs(hz)}`);
  assert.ok(bs(300) < bs(50) / 2, "smaller at 300 Hz");
  // A coil at 100 °C: 1–2 dB less across the bass.
  for (const hz of [40, 100]) {
    const d = at(base.freq, base.spl, hz) - at(r("sim-hot").freq, r("sim-hot").spl, hz);
    assert.ok(d > 0.7 && d < 2.5, `hot coil at ${hz} Hz: ${d}`);
  }
});

test("guide figures: the claims their captions and text make (the numbers come from site/figures.ts at build)", async () => {
  const { figure } = await import("./figures.ts");
  const n = (name: string, key: string) => figure(name).values[key] as number;
  // One 15 or two 10s: both boxes cross within a hertz of each other; series never gets near zero; the 15's sealed lead is the displacement ratio.
  assert.ok(Math.abs(n("subs-difference", "crossSealed") - n("subs-difference", "crossPorted")) < 1, "same crossing");
  assert.ok(n("subs-difference", "seriesMin") > 2, "series pair never near");
  near(n("subs-difference", "sealedLead"), 20 * Math.log10(1.16 / 0.88), 0.1, "displacement ratio");
  // Cabin gain: smaller cabins lift more and start higher.
  const at30 = [180, 250, 350, 450].map((cm) => n("car-cabin-length", `at30_${cm}`));
  for (let i = 1; i < at30.length; i++) assert.ok(at30[i]! < at30[i - 1]!, "smaller cabin, more lift");
  // Box + cabin: the sealed box's in-car response stays within a few dB from 30 to 80 Hz; the ported box humps.
  assert.ok(n("car-cabin-sum", "sealedRipple") < 4 && n("car-cabin-sum", "portedRipple") > 7, "sealed flat, ported humps");
  // Baffle step: off-centre lowers the peak and nearly removes the dip; the step costs 5–6 dB of maximum SPL at 50 Hz.
  assert.ok(n("baffle-step-placement", "offPeak") < n("baffle-step-placement", "centredPeak") - 0.5, "lower peak");
  assert.ok(n("baffle-step-placement", "offDip") > -0.5 && n("baffle-step-placement", "centredDip") < -1, "dip all but gone");
  assert.ok(n("baffle-step-placement", "maxLoss50") > 5 && n("baffle-step-placement", "maxLoss50") < 6.5, "max SPL cost");
  // Crossover guide: the two-way's LR4 starting point (on its baffle, no baffle-step part) sums within a few dB from 300 Hz to 10 kHz
  // (4.6 dB), crossing near 1.2 kHz; flipping the tweeter dips the sum there (2 dB: on the box models the ways are not quite in step).
  assert.ok(n("two-way-sum", "spread") < 5, "flat within a few dB");
  assert.ok(n("two-way-sum", "xo") > 900 && n("two-way-sum", "xo") < 1600, "crossing near 1.2 kHz");
  assert.ok(n("two-way-sum", "notchDb") >= 1.5 && Math.abs(Math.log2(n("two-way-sum", "notchHz") / n("two-way-sum", "xo"))) < 0.5, "a dip at the crossover");
  // Amp matching: a fivefold swing in watts at one voltage, while the SPL stays within 1.5 dB.
  assert.ok(n("amp-matching-watts", "wMax") / n("amp-matching-watts", "wMin") > 5, "fivefold");
  assert.ok(n("amp-matching-watts", "splSpread") < 1.5, "SPL steady");
  // Amp: the knee where current and voltage limits meet sits between 2 and 2.5 Ω; parallel subs dip under 2 Ω.
  assert.ok(n("amp-matching", "knee") > 2 && n("amp-matching", "knee") < 2.5 && n("amp-matching", "parMin") < 2, "knee and dip");
  near(n("amp-matching", "serMin") / n("amp-matching", "oneMin"), 2, 0.05, "series doubles the load");
  // T/S: the bigger-Vas driver needs the smaller box, by a lot.
  assert.ok(n("ts-box-size", "vasA") > n("ts-box-size", "vasB") && n("ts-box-size", "vbA") < n("ts-box-size", "vbB") / 3, "Vas isn't box size");
  // Tapered boxes: the upright-wall shortcut is high (most for a pyramid); the frustum formula on a wedge is a third low.
  near(n("shaped-cabinets-shortcuts", "uprightMax"), 19, 1, "upright shortcut");
  near(n("shaped-cabinets-shortcuts", "wedgeMin"), 100 / 3, 0.01, "frustum on a wedge");
  // DVC: 0.15 Ω costs parallel about 1 dB, series a third of a dB at most; parallel loses least at resonance.
  assert.ok(n("dvc-wiring", "sealedSeriesMax") < 0.4 && n("dvc-wiring", "sealedParallelMax") > 0.9 && n("dvc-wiring", "sealedParallelMin") < 0.4, "who pays for the 0.15 Ω");
});

test("open baffle guide: what the text says about the board, the EQ, the drivers and the frames", async () => {
  const { fillLive } = await import("./liveNumbers.ts");
  const { dipoleEq } = await import("../packages/web/src/dipoleEq.ts");
  const v = (ex: string, d: number, m: string) => {
    const t = fillLive(`{{num:${ex}/${d}/${m}:3}}`).replace("−", "-");
    return Number(t);
  };
  const word = (ex: string, d: number, m: string) => fillLive(`{{num:${ex}/${d}/${m}}}`);
  const E = "ob-example";
  // The dipole slope: the gap to the wall grows by about 6 dB from 80 to 40 Hz; above the peak the board is louder.
  const gap = (f: number) => v(E, 3, `spl@${f}`) - v(E, 1, `spl@${f}`);
  near(gap(40) - gap(80), 6.2, 1, "about 6 dB more lost an octave down");
  assert.ok(v(E, 1, "spl@300") > v(E, 3, "spl@300"), "the board briefly plays louder than the wall above the peak");
  // The textbook path is too long: front → edge → back is W + t = 51.8 cm; tools using it predict 1.5–5 dB more bass.
  const d = v(E, 1, "obd");
  assert.ok(d < 51.8 && 20 * Math.log10(51.8 / d) >= 1.4, `D ${d} cm is shorter than 51.8 cm`);
  // The real peak: lower than c/2D and louder than +6 dB by about 5 dB; matches a free monopole below c/6D; cross over under ~180 Hz.
  assert.ok(v(E, 1, "obpeak") < v(E, 1, "c2d") && v(E, 1, "cross") < v(E, 1, "c6d"), "peak and monopole-equal point below the textbook's");
  near(v(E, 1, "rise") - 6, 5, 0.8, "the extra 5 dB at the peak");
  near(v(E, 1, "obpeak") / 2, 178, 6, "half the dipole peak, about 180 Hz");
  // Width matters (30 → 70 cm about doubles D, about 6 dB), height barely (90 → 120 cm well under 1 dB; 60 → 90 cm more).
  near(v("ob-widths", 3, "obd") / v("ob-widths", 1, "obd"), 2, 0.2, "70 cm board's path about twice the 30 cm board's");
  near(v("ob-widths", 3, "rel@40") - v("ob-widths", 1, "rel@40"), 6, 0.6, "6 dB for doubling D");
  assert.ok(v("ob-heights", 3, "rel@40") - v("ob-heights", 2, "rel@40") < 0.6, "90 → 120 cm tall barely moves the bass");
  assert.ok(v("ob-heights", 2, "rel@40") - v("ob-heights", 1, "rel@40") > 0.8, "60 → 90 cm tall still pays a little");
  // Driver near a corner: lower, broader peak, less bass, shorter path.
  assert.ok(v("ob-position", 2, "rise") < v("ob-position", 1, "rise") - 2 && v("ob-position", 2, "rel@40") < v("ob-position", 1, "rel@40") && v("ob-position", 2, "obd") < v("ob-position", 1, "obd"), "corner: lower peak, less bass");
  // The Dipole EQ: wanted 12 dB, cut back to Xmax at 100 W; F3 drops; max SPL unchanged; the wall's ceiling about 18 dB higher at 30 Hz (eight drivers).
  const s = EXAMPLES[E]!();
  const plain = { ...s, eq: [] };
  assert.match(dipoleEq(plain, solveDriver(plain), "d2")!.note, /cut from \+12 dB/);
  near(v(E, 2, "xin"), 0, 0.05, "the EQ'd cone right at Xmax");
  assert.ok(v(E, 2, "f3") < v(E, 1, "f3") - 20, "EQ lowers F3");
  near(v(E, 2, "max@30"), v(E, 1, "max@30"), 0.05, "EQ doesn't move the ceiling");
  near(v(E, 3, "max@30") - v(E, 1, "max@30"), 18.06, 1.2, "the wall's ceiling at 30 Hz: three doublings (8 drivers)");
  assert.equal(word(E, 1, "limit@30"), "Xmax");
  assert.equal(word(E, 1, "limit@36"), "power", "above about 35 Hz the 500 W rating is the limit");
  // The board doesn't change the cone: same excursion, impedance and (bass) group delay as in the wall.
  const runs = runDesigns(s, solveDriver(s));
  const [b, , w] = take(runs.map((x) => x.result), 3);
  b!.excursionMm.forEach((x, i) => near(x, w!.excursionMm[i]!, 0.01, "same excursion on the board and in the wall"));
  const zPeak = (r: typeof b) => r!.freq[r!.impedanceOhm.indexOf(Math.max(...r!.impedanceOhm.filter((_, i) => r!.freq[i]! < 100)))]!;
  near(zPeak(b), 19.5, 0.3, "impedance peak at Fs on the board");
  near(zPeak(w), 19.5, 0.3, "impedance peak at Fs in the wall");
  for (const f of [30, 60, 100]) near(at(b!.freq, b!.groupDelayMs, f), at(w!.freq, w!.groupDelayMs, f), 0.5, `group delay at ${f} Hz`);
  assert.ok(v(E, 2, "xmaxW") < v(E, 1, "xmaxW"), "the shelf brings Xmax down to a lower power");
  // Drivers: Qts 0.70 gives no more bass than Qts 0.43; Qts 1.08 wins a few dB; the passive ones reach Xmax at tens of watts.
  assert.ok(v("ob-qts-mid", 1, "rel@40") <= v("ob-qts-low", 1, "rel@40"), "Qts 0.70 no better than 0.43");
  near(v("ob-qts-high", 1, "rel@40") - v("ob-qts-low", 1, "rel@40"), 4.5, 1.5, "Qts 1.08 wins a few dB");
  for (const q of ["ob-qts-mid", "ob-qts-high"]) assert.ok(v(q, 1, "xmaxW") >= 10 && v(q, 1, "xmaxW") < 100, `${q}: Xmax at tens of watts`);
  assert.ok(v("ob-qts-low", 1, "xmaxW") > 300, "the long-throw driver takes hundreds of watts");
  // Frames: about 5 dB more bass, the path more than half as long again, a tall peak at the duct resonance.
  for (const n of [2, 3]) {
    near(v("ob-frames", n, "rel@40") - v("ob-frames", 1, "rel@40"), 5.5, 1, `frame ${n}: about 5 dB more bass`);
    assert.ok(v("ob-frames", n, "obd") > 1.5 * v("ob-frames", 1, "obd"), `frame ${n}: path more than half as long again`);
    assert.ok(v("ob-frames", n, "rise") > v("ob-frames", 1, "rise"), `frame ${n}: a taller peak`);
  }
  near(v("ob-frames", 2, "risef") / v("ob-frames", 2, "obq"), 1, 0.1, "U-frame's peak is its duct resonance");
});

test("battery speaker guide: the pack's volts, the radiators, the mass, the boost and the claims about them", async () => {
  const { BATTERY, cleanVolts } = await import("./examples.ts");
  const { figure } = await import("./figures.ts");
  const { fillLive } = await import("./liveNumbers.ts");
  const { loadDatabase } = await import("../packages/db-tools/src/load.ts");
  const r = (name: string) => run(name)[0]!.result;
  type R = ReturnType<typeof r>;
  const peak = (x: R, y: ArrayLike<number>, lo = 10, hi = 200) => Math.max(...Array.from(y).filter((_, i) => x.freq[i]! >= lo && x.freq[i]! <= hi));
  const max = (x: R, f: number) => at(x.freq, x.maxSpl, f);
  // The chip: 25 W into 4 Ω at 14.4 V and 10 % THD, ÷ 1.25 unclipped (TI SLOS708G); the 21 V row agrees.
  near(Math.sqrt((25 / 1.25) * 4), 8.94, 0.01, "clean volts at 14.4 V"); near(8.94 / 14.4, BATTERY.cleanPerVolt, 0.002, "per volt of supply");
  near(Math.sqrt((50 / 1.25) * 4) / 21, 0.6, 0.005, "the 50 W row");
  for (const [pack, volts, watts] of [[8.4, 5.2, 6.8], [6.4, 4.0, 4.0], [12.6, 7.8, 15.2]] as const) {
    assert.equal(cleanVolts(pack), volts); near(volts ** 2 / 4, watts, 0.05, `${pack} V into 4 Ω`);
  }
  const v = figure("battery-volts").values as Record<string, number>;
  assert.ok(v.cone! > v.full! && v.cone! < v.full! * 1.03, "a full pack just uses up the cone");
  assert.ok(v.coil! < v.three! && v.coil! > v.threeEmpty!, "three full cells pass the coil's rating");
  // More cells: louder up top, the same where the cone is the limit.
  const [empty, full, three] = [r("battery-empty"), r("battery-full"), r("battery-3s")];
  for (const f of [40, 50, 60]) { near(max(empty, f), max(full, f), 0.3, `near empty at ${f} Hz`); near(max(three, f), max(full, f), 0.3, `three cells at ${f} Hz`); }
  assert.ok(max(three, 100) - max(full, 100) < 0.5 && max(three, 200) - max(full, 200) > 2, "the third cell adds little at 100 Hz");
  assert.ok(max(three, 120) > max(full, 120) + 1 && max(full, 120) > max(empty, 120) + 2, "spread out from 120 Hz");
  assert.ok(max(three, 70) - max(full, 70) > 2, "the hump at the tuning");
  // The four 1 L boxes, tuned within half a hertz.
  const [sealed, one65, two65, nd90] = take(run("battery-example").map((d) => d.result), 4);
  const fbs = [one65, two65, nd90].map((x) => x.summary.fb!);
  assert.ok(Math.max(...fbs) - Math.min(...fbs) <= 0.5, "same tuning");
  assert.ok(sealed.summary.f3! > one65.summary.f3! && one65.summary.f3! > two65.summary.f3! && two65.summary.f3! > nd90.summary.f3!, "F3 steps down");
  assert.ok(peak(one65, one65.prExcursionMm!) < 5, "the 1.4× radiator keeps within its travel");
  assert.ok(peak(sealed, sealed.excursionMm) > 3.5 && peak(nd90, nd90.excursionMm) <= 3.5, "sealed over Xmax, the ND90-PR box within");
  assert.ok(Math.min(...Array.from(nd90.excursionMm).filter((_, i) => nd90.freq[i]! > 60 && nd90.freq[i]! < 80)) < 2, "under 2 mm at the dip");
  const lost = one65.summary.f3! - nd90.summary.f3!;
  assert.ok(one65.summary.f3! - r("battery-pr-qms").summary.f3! > lost / 2, "more than half of the lost F3 is its Qms");
  // The parts, as the text quotes them.
  const db = loadDatabase();
  const pr = (m: string) => db.passiveRadiators.find((p) => p.data.model === m)!.data;
  const [p65, p90] = [pr("ND65-PR"), pr("ND90-PR")];
  assert.deepEqual([p65.params.qms, p90.params.qms, p65.params.xmax_mm, p90.params.xmax_mm, p90.params.mms_g], [2.69, 6.15, 5, 9, 8.1]);
  const vd = (15.6 * 3.5) / 10;
  near(vd, 5.5, 0.05, "the driver's displacement");
  for (const [p, n, cm3, times] of [[p65, 1, 7.8, 1.4], [p65, 2, 15.6, 2.9], [p90, 1, 28.1, 5.1]] as const) {
    const x = (n * p.params.sd_cm2! * p.params.xmax_mm!) / 10;
    near(x, cm3, 0.05, `${n} × ${p.model}`); near(x / vd, times, 0.06, `${n} × ${p.model} against the driver`);
  }
  assert.deepEqual([Math.round(p90.physical!.frame_od_mm!), Math.round(p90.physical!.depth_mm!)], [103, 61]);
  assert.equal(Math.round(p90.physical!.depth_mm! + db.drivers.find((d) => d.data.model === "ND65-4")!.data.physical!.depth_mm!), 109);
  // Lying flat with both disks: the static sag.
  const g = p90.params.mms_g! + 2 * BATTERY.disk_g;
  near((g / 1000) * 9.81 * p90.params.cms_mm_per_n!, 0.24, 0.005, "sag"); near((2 * BATTERY.disk_g) / p90.params.mms_g!, 1.8, 0.01, "two disks against the cone");
  // Box sizes at one tuning: the second litre moves nothing but the cone.
  const [half, litre, two] = take(run("battery-size").map((d) => d.result), 3);
  for (const [x, vb] of [[half, 0.5], [litre, 1], [two, 2]] as const) near(x.summary.fb!, 69.4, 0.15, `${vb} L tuning`);
  assert.ok(half.summary.f3! - litre.summary.f3! > 10 && Math.abs(two.summary.f3! - litre.summary.f3!) < 0.5, "1 L is enough");
  assert.ok(peak(two, two.excursionMm) > 3.5 && peak(litre, litre.excursionMm) <= 3.5, "2 L lets the cone past Xmax");
  // Mass: lower tuning every time, F3 no better after 4 g and far worse with both disks; filters at 0.85 × the tuning or so.
  const m = [0, 4, 7, 15].map((x) => r(`battery-mass-${x}`));
  const [m0, m4, m7, m15] = take(m, 4);
  assert.ok(m0.summary.fb! > m4.summary.fb! && m4.summary.fb! > m7.summary.fb! && m7.summary.fb! > m15.summary.fb!, "tuning falls");
  assert.ok(Math.abs(m7.summary.f3! - m4.summary.f3!) < 1 && m15.summary.f3! > m4.summary.f3! + 15, "F3 stalls, then climbs");
  assert.ok(max(m7, 60) > max(m4, 60) + 5 && max(m4, 80) > max(m7, 80) + 1 && max(m4, 80) > max(m15, 80) + 3, "gains at 60 Hz, pays at 80 Hz");
  for (const [x, hp] of [[m0, 73], [m4, 60], [m7, 53], [m15, 44]] as const) near(hp / x.summary.fb!, 0.86, 0.015, "filter against tuning");
  // Boost: over at full volume, within when turned down 6 dB; no filter: far over Xmax.
  assert.ok(peak(r("battery-eq"), r("battery-eq").excursionMm) > 3.5 && peak(r("battery-eq-down"), r("battery-eq-down").excursionMm) < 3.5);
  assert.ok(peak(r("battery-nofilter"), r("battery-nofilter").excursionMm) > 1.6 * 3.5, "no filter");
  near(v.full60!, v.empty60!, 1e-6, "at 60 Hz the cone is the limit on either pack"); assert.ok(v.empty80! < 0 && v.full80! >= -1e-6);
  // The room is what the simulation has left: the cone at Xmax with that much more drive at 60 Hz.
  const x60 = at(full.freq, full.excursionMm, 60);
  assert.ok(v.full60! >= 0 && v.full60! < 0.5, "next to none at full volume");
  near(x60 * 10 ** (v.full60! / 20), 3.5, 0.03, "cone at 60 Hz with the room used"); near((x60 / 2) * 10 ** (v.full60h! / 20), 3.5, 0.05, "and 6 dB down");
  // A drive in volts: vout is the drive after the filters and EQ (the watts field's own value isn't used).
  const eq = Number(fillLive("{{num:battery-eq/1/vout@75:2}}")), plain = Number(fillLive("{{num:battery-full/1/vout@75:2}}"));
  near(20 * Math.log10(eq / plain), 6, 0.02, "+6 dB at 75 Hz"); assert.ok(plain < 5.2 && plain > 4.5, "just under the drive: the high-pass");
});
