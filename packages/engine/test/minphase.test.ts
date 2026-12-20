import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { excessDelayMs, interpLog, minimumPhase, unwrap } from "../src/minphase.ts";
import { impedanceWarnings, responseWarnings, warningText } from "../src/importChecks.ts";

const F = Array.from({ length: 241 }, (_, i) => 10 * 2000 ** (i / 240)); // 10 Hz–20 kHz
const deg = (r: number) => (r * 180) / Math.PI;

/** A 2nd-order Butterworth high-pass at fc: magnitude (dB) and phase (rad), both exact. */
function bw2hp(f: number, fc: number) {
  const x = f / fc;
  const re = 1 - x * x;
  const im = Math.SQRT2 * x;
  // H = −x² / (1 − x² + j√2·x)
  const d = re * re + im * im;
  const hr = (-x * x * re) / d;
  const hi = (x * x * im) / d;
  return { db: 10 * Math.log10(hr * hr + hi * hi), ph: Math.atan2(hi, hr) };
}

/** A 1st-order low-pass at fc. */
function lp1(f: number, fc: number) {
  const x = f / fc;
  return { db: -10 * Math.log10(1 + x * x), ph: -Math.atan(x) };
}

test("minimum phase of a 2nd-order Butterworth high-pass matches its exact phase (≤ 2° from 40 Hz to 10 kHz)", () => {
  const fc = 80;
  const mag = F.map((f) => bw2hp(f, fc).db);
  const mp = minimumPhase(F, mag, F);
  for (let i = 0; i < F.length; i++) {
    const f = F[i]!;
    if (f < 40 || f > 10000) continue;
    let d = deg(mp[i]! - bw2hp(f, fc).ph);
    d = ((d + 540) % 360) - 180;
    assert.ok(Math.abs(d) <= 2, `${f.toFixed(0)} Hz: ${d.toFixed(2)}°`);
  }
});

test("the low end is right too: sealed (12 dB/oct) and ported (24 dB/oct) roll-offs ≤ 1° from 20 Hz, ≤ 0.3° from 60 Hz (were 3.5° and 7° at 20 Hz)", () => {
  const G = Array.from({ length: 400 }, (_, i) => 10 * 4000 ** (i / 399)); // 10 Hz–40 kHz
  const hp = (f: number, fc: number, qs: number[]) => {
    let re = 1;
    let im = 0;
    for (const q of qs) {
      const x = f / fc;
      const a = 1 - x * x;
      const b = x / q;
      const d = a * a + b * b;
      const hr = (-x * x * a) / d;
      const hi = (x * x * b) / d;
      const r = re * hr - im * hi;
      im = re * hi + im * hr;
      re = r;
    }
    return { db: 10 * Math.log10(re * re + im * im), ph: Math.atan2(im, re) };
  };
  for (const [name, fc, qs] of [["sealed", 50, [0.707]], ["sealed", 30, [0.707]], ["ported", 35, [0.5412, 1.3066]]] as const) {
    const mp = minimumPhase(G, G.map((f) => hp(f, fc, [...qs]).db), G);
    for (let i = 0; i < G.length; i++) {
      if (G[i]! < 20) continue;
      let d = deg(mp[i]! - hp(G[i]!, fc, [...qs]).ph);
      d = ((d + 540) % 360) - 180;
      assert.ok(Math.abs(d) <= (G[i]! < 60 ? 1 : 0.3), `${name} ${fc} Hz at ${G[i]!.toFixed(0)} Hz: ${d.toFixed(2)}°`);
    }
  }
});

/**
 * A roll-off that carries on past the FFT's band (96 kHz) leaves out a little phase that looks like
 * a few microseconds of delay (a millimetre or two of acoustic offset). Fit and remove that delay,
 * check it's that small, and check the rest.
 */
function residual(f: number[], mp: Float64Array, exact: (f: number) => number, lo: number, hi: number) {
  const xs: number[] = [];
  const ys: number[] = [];
  f.forEach((x, i) => {
    if (x < lo || x > hi) return;
    xs.push(2 * Math.PI * x);
    ys.push(mp[i]! - exact(x));
  });
  const tau = -xs.reduce((a, x, i) => a + x * ys[i]!, 0) / xs.reduce((a, x) => a + x * x, 0);
  const worst = Math.max(...xs.map((w, i) => Math.abs(deg(ys[i]! + w * tau))));
  return { tauUs: tau * 1e6, worst };
}

test("minimum phase of low-passes (cone breakup, a tweeter's top): ≤ 2° after a delay under 10 µs", () => {
  const F40 = Array.from({ length: 289 }, (_, i) => 10 * 4000 ** (i / 288)); // to 40 kHz, as VituixCAD advises
  const lp2 = (f: number, fc: number) => {
    const x = f / fc;
    return { db: -10 * Math.log10((1 - x * x) ** 2 + 2 * x * x), ph: Math.atan2(-Math.SQRT2 * x, 1 - x * x) };
  };
  for (const [name, fn, fc] of [["1st order", lp1, 8000], ["2nd order", lp2, 5000], ["2nd order", lp2, 10000]] as const) {
    const mp = minimumPhase(F40, F40.map((f) => fn(f, fc).db), F40);
    const r = residual(F40, mp, (f) => fn(f, fc).ph, 50, fc);
    assert.ok(Math.abs(r.tauUs) < 10, `${name} ${fc}: delay ${r.tauUs.toFixed(2)} µs`);
    assert.ok(r.worst <= 2, `${name} ${fc}: ${r.worst.toFixed(2)}°`);
  }
});

test("a flat response has zero phase; a level shift doesn't change the phase", () => {
  const mp = minimumPhase(F, F.map(() => 85), F);
  for (const p of mp) assert.ok(Math.abs(deg(p)) < 0.01);
  const a = minimumPhase(F, F.map((f) => bw2hp(f, 100).db), F);
  const b = minimumPhase(F, F.map((f) => bw2hp(f, 100).db + 12), F);
  for (let i = 0; i < F.length; i++) assert.ok(Math.abs(a[i]! - b[i]!) < 1e-9);
});

test("helpers: log interpolation holds the ends; unwrap removes the 2π jumps", () => {
  assert.deepEqual(Array.from(interpLog([10, 100], [0, 10], [5, 10, 31.6227766, 100, 200])).map((v) => Math.round(v * 1000) / 1000), [0, 0, 5, 10, 10]);
  const wrapped = Array.from({ length: 50 }, (_, i) => Math.atan2(Math.sin(-0.4 * i), Math.cos(-0.4 * i)));
  const u = unwrap(wrapped);
  for (let i = 0; i < 50; i++) assert.ok(Math.abs(u[i]! + 0.4 * i) < 1e-9);
});

test("excess delay: a minimum-phase curve has none; 3 ms of time of flight is found (dense file)", () => {
  const FD = Array.from({ length: 2000 }, (_, i) => 10 + i * 10); // 10 Hz steps, like an exported measurement
  const fc = 2000;
  const db = FD.map((f) => bw2hp(f, fc).db);
  const ph0 = FD.map((f) => deg(bw2hp(f, fc).ph));
  const d0 = excessDelayMs(FD, db, ph0)!;
  const d3 = excessDelayMs(FD, db, FD.map((f, i) => ph0[i]! - 360 * f * 0.003))!;
  assert.ok(Math.abs(d0) < 0.02, `${d0}`);
  assert.ok(Math.abs(d3 - 3) < 0.05, `${d3}`);
});

test("import warnings: level, kept time of flight, no phase, impedance floor, bandwidth", () => {
  const db = F.map((f) => bw2hp(f, 1500).db + 88);
  const ph = F.map((f) => deg(bw2hp(f, 1500).ph));
  assert.deepEqual(responseWarnings({ f: F, v: db, phase: ph }), []);
  const kinds = (w: { kind: string }[]) => w.map((x) => x.kind).sort();
  assert.deepEqual(kinds(responseWarnings({ f: F, v: db.map((v) => v + 30), phase: ph })), ["level"]);
  // A kept time of flight (40 ms) in a dense file; a coarse file can't show it, so no warning there.
  const FD = Array.from({ length: 4000 }, (_, i) => 20 + i * 5);
  const dbD = FD.map((f) => bw2hp(f, 1500).db + 88);
  const phD = FD.map((f) => deg(bw2hp(f, 1500).ph) - 360 * f * 0.04);
  assert.deepEqual(kinds(responseWarnings({ f: FD, v: dbD, phase: phD })), ["delay"]);
  assert.deepEqual(kinds(responseWarnings({ f: F, v: db, phase: F.map((f, i) => ph[i]! - 360 * f * 0.04) })), []);
  assert.deepEqual(kinds(responseWarnings({ f: F, v: db })), ["no-phase"]);
  assert.deepEqual(kinds(responseWarnings({ f: F.slice(100), v: db.slice(100), phase: ph.slice(100) }, [100, 5000])), ["bandwidth"]);
  const z = F.map((f) => 6 + 20 / (1 + ((f / 50 - 50 / f) * 3) ** 2));
  assert.deepEqual(impedanceWarnings({ f: F, v: z, phase: F.map(() => 0) }), []);
  assert.deepEqual(kinds(impedanceWarnings({ f: F, v: z.map((v) => v / 10) })), ["impedance-floor", "no-phase"]);
  for (const w of responseWarnings({ f: F, v: db.map((v) => v + 30) })) assert.ok(warningText(w, "response").length > 10);
});

/** The VituixCAD 3 Calculator's Minimum phase A of the same magnitude files (fixtures/crosscheck/vituixcad-minphase). */
function vituixcadMinPhase(name: string) {
  const dir = new URL("./fixtures/crosscheck/vituixcad-minphase/", import.meta.url);
  const rows = (file: string) =>
    readFileSync(new URL(file, dir), "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter((r) => r.length >= 3 && r.every(Number.isFinite));
  const inp = rows(`${name}.frd`);
  const out = rows(`${name}-vituixcad.txt`);
  return { f: inp.map((r) => r[0]!), db: inp.map((r) => r[1]!), vf: out.map((r) => r[0]!), vph: out.map((r) => r[2]!) };
}

test("against VituixCAD 3's Minimum phase: a BW4 high-pass starting inside its roll-off and a datasheet trace from 100 Hz to 20 kHz, ≤ 0.4° from 20 Hz (was 27° at 19 kHz)", () => {
  for (const name of ["bw4hp", "ds100"]) {
    const v = vituixcadMinPhase(name);
    const mp = minimumPhase(v.f, v.db, v.vf);
    for (let i = 0; i < v.vf.length; i++) {
      if (v.vf[i]! < 20 || v.vf[i]! > 20000) continue;
      let d = deg(mp[i]!) - v.vph[i]!;
      d = ((d + 540) % 360) - 180;
      assert.ok(Math.abs(d) <= 0.4, `${name} at ${v.vf[i]!.toFixed(0)} Hz: ${d.toFixed(2)}°`);
    }
  }
});

test("a roll-off that ends at the file's top (20 kHz) keeps its phase: 2nd-order low-pass at 4 kHz ≤ 0.1° from 200 Hz to 19 kHz", () => {
  const G = Array.from({ length: 481 }, (_, i) => 20 * 1000 ** (i / 480)); // 20 Hz–20 kHz
  const lp = (f: number) => {
    const x = f / 4000;
    const a = 1 - x * x;
    const b = x / 0.8;
    return { db: -10 * Math.log10(a * a + b * b), ph: Math.atan2(-b, a) };
  };
  const mp = minimumPhase(G, G.map((f) => lp(f).db), G);
  for (let i = 0; i < G.length; i++) {
    if (G[i]! < 200 || G[i]! > 19000) continue;
    const d = deg(mp[i]! - lp(G[i]!).ph);
    assert.ok(Math.abs(d) <= 0.1, `${G[i]!.toFixed(0)} Hz: ${d.toFixed(3)}°`);
  }
});

test("minimum phase asked for again: the same values in a new array, and another curve still gets its own", () => {
  const db = F.map((f) => bw2hp(f, 80).db);
  const a = minimumPhase(F, db, F);
  const before = Array.from(a);
  a.fill(123); // a caller that scribbles on its answer must not change the next one
  const b = minimumPhase(F, db, F);
  assert.notEqual(a, b);
  assert.deepEqual(Array.from(b), before);
  const other = minimumPhase(F, db.map((v, i) => (i === 100 ? v + 1 : v)), F);
  assert.ok(Math.abs(other[100]! - before[100]!) > 1e-6 || Math.abs(other[95]! - before[95]!) > 1e-6, "one changed point gives another answer");
  // Another grid for the same curve is another answer too.
  assert.equal(minimumPhase(F, db, F.slice(0, 10)).length, 10);
});

test("the group delay of the minimum phase is smooth from 5 Hz: no staircase from the FFT's bins (#1718)", () => {
  const G = Array.from({ length: 625 }, (_, i) => 5 * 2 ** (i / 48)); // the app's grid, 5 Hz to 41 kHz
  const delay = (ph: ArrayLike<number>) => G.map((_, i) => (i === 0 || i === G.length - 1 ? NaN : (-(ph[i + 1]! - ph[i - 1]!) / (2 * Math.PI * (G[i + 1]! - G[i - 1]!))) * 1000));
  // A sealed box with a known phase: within 0.1 ms all the way down (it was 4 ms off at 5 Hz).
  const want = delay(unwrap(G.map((f) => bw2hp(f, 50).ph)));
  const got = delay(minimumPhase(G, G.map((f) => bw2hp(f, 50).db), G));
  for (let i = 1; i < G.length - 1; i++) if (G[i]! < 200) assert.ok(Math.abs(got[i]! - want[i]!) < 0.1, `${G[i]!.toFixed(1)} Hz: ${got[i]!.toFixed(2)} ms for ${want[i]!.toFixed(2)}`);
  // A tweeter's datasheet curve from 103 Hz, carried on down at 12 dB/octave: flat below 15 Hz.
  const low = delay(minimumPhase(G, G.map((f) => (f < 103 ? -12 * Math.log2(103 / f) : 0)), G)).filter((_, i) => i > 0 && G[i]! < 15);
  assert.ok(Math.max(...low) - Math.min(...low) < 0.1, `${Math.min(...low).toFixed(2)} to ${Math.max(...low).toFixed(2)} ms`);
});
