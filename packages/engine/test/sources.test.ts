import { test } from "node:test";
import assert from "node:assert/strict";
import { baffleTransfer } from "../src/baffle.ts";
import { simFrdGrid } from "../src/simFrd.ts";
import { defaultSpliceHz, zPhaseFromMagnitude, joinImpedance, spliceSource, toHalfSpace, type Response } from "../src/sources.ts";

const F = simFrdGrid().filter((f) => f <= 40000);
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/**
 * A real-ish minimum-phase driver: a 2nd-order high-pass at 50 Hz (its box) times a 2nd-order
 * low-pass at 6 kHz with a breakup peak (Q 3) at 4.5 kHz. Exact dB and phase.
 */
function driver(f: number) {
  const s = (x: number, q: number) => ({ re: 1 - x * x, im: x / q }); // 1 − x² + jx/Q
  const hpx = f / 50;
  const hpDen = s(hpx, 0.707);
  const lpDen = s(f / 6000, 0.707);
  // Peak: (1 + jx/Qz − x²)/(1 + jx/Qp − x²) at 4.5 kHz, Qz 0.7, Qp 3.
  const px = f / 4500;
  const pn = s(px, 0.7);
  const pd = s(px, 3);
  const num = { re: -hpx * hpx, im: 0 };
  const mul = (a: { re: number; im: number }, b: { re: number; im: number }) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
  const div = (a: { re: number; im: number }, b: { re: number; im: number }) => {
    const d = b.re * b.re + b.im * b.im;
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  };
  const h = mul(div(num, hpDen), div(pn, mul(pd, lpDen)));
  return { db: 20 * Math.log10(Math.hypot(h.re, h.im)) + 87, ph: deg(Math.atan2(h.im, h.re)) };
}

/**
 * Phase agreement once a small fitted delay is removed: a roll-off running on past the FFT's band
 * reads as a few microseconds of delay (a millimetre of offset), which no file can tell apart.
 */
function phaseResidual(got: number[], want: number[], lo: number, hi: number) {
  const xs: number[] = [];
  const ys: number[] = [];
  F.forEach((f, i) => {
    if (f < lo || f > hi) return;
    xs.push(2 * Math.PI * f);
    ys.push((wrap(got[i]! - want[i]!) * Math.PI) / 180);
  });
  const tau = -xs.reduce((a, x, i) => a + x * ys[i]!, 0) / xs.reduce((a, x) => a + x * x, 0);
  return { us: tau * 1e6, worst: Math.max(...xs.map((w, i) => Math.abs(deg(ys[i]! + w * tau)))) };
}

const truth: Response = { f: F, db: F.map((f) => driver(f).db), phaseDeg: F.map((f) => driver(f).ph) };

/** The box model's view: right in the bass, no breakup (flat on to the top). */
const sim: Response = {
  f: F,
  db: F.map((f) => (f < 2000 ? driver(f).db : driver(2000).db)),
  phaseDeg: F.map((f) => driver(f).ph),
};

test("splice: the simulation below, the datasheet above (level-matched), continuous through the fade", () => {
  // The datasheet: the true curve 4 dB hotter (another drive level), from 200 Hz.
  const from = F.findIndex((f) => f >= 200);
  const sheet = { f: F.slice(from), db: truth.db.slice(from).map((v) => v + 4) };
  const r = spliceSource({ sim, sheet, spliceHz: 1200 });
  assert.ok(Math.abs(r.levelShiftDb + 4) < 0.05, `shift ${r.levelShiftDb}`);
  for (let i = 0; i < F.length; i++) {
    const f = F[i]!;
    if (f < 1000) assert.ok(Math.abs(r.db[i]! - sim.db[i]!) < 1e-9, `below ${f}`);
    if (f > 1400) assert.ok(Math.abs(r.db[i]! - truth.db[i]!) < 0.05, `above ${f}`);
    if (i > 0) assert.ok(Math.abs(r.db[i]! - r.db[i - 1]!) < 0.5, `step at ${f}`);
  }
  // The joined curve is the true (minimum-phase) driver, so its minimum phase is the true phase.
  assert.equal(r.phaseFrom, "joined");
  const p = phaseResidual(r.phaseDeg, truth.phaseDeg, 30, 12000);
  assert.ok(Math.abs(p.us) < 10 && p.worst < 2.5, `${p.us.toFixed(2)} µs, ${p.worst.toFixed(2)}°`);
});

test("splice: a datasheet with phase (and its time of flight) keeps that phase above the splice", () => {
  const sheet = { f: F, db: truth.db, phaseDeg: F.map((f, i) => wrap(truth.phaseDeg[i]! - 360 * f * 0.00035)) };
  const r = spliceSource({ sim, sheet, spliceHz: 1500 });
  assert.equal(r.phaseFrom, "sheet");
  const p = phaseResidual(r.phaseDeg, truth.phaseDeg, 30, 12000);
  assert.ok(Math.abs(p.us) < 10 && p.worst < 2.5, `${p.us.toFixed(2)} µs, ${p.worst.toFixed(2)}°`);
});

test("a file measured on a test box comes back to half space", () => {
  const on = { box_w_cm: 22, box_h_cm: 36, x_cm: 11, y_cm: 12 };
  const h = baffleTransfer(F, { width: 0.22, height: 0.36, x: 0.11, y: 0.12, sd_cm2: 132 });
  const measured = {
    f: F,
    db: truth.db.map((v, i) => v + 10 * Math.log10(h.re[i]! ** 2 + h.im[i]! ** 2)),
    phaseDeg: truth.phaseDeg.map((p, i) => wrap(p + deg(Math.atan2(h.im[i]!, h.re[i]!)))),
  };
  const back = toHalfSpace(measured, on, 132);
  for (let i = 0; i < F.length; i++) {
    assert.ok(Math.abs(back.db[i]! - truth.db[i]!) < 1e-9);
    assert.ok(Math.abs(wrap(back.phaseDeg![i]! - truth.phaseDeg[i]!)) < 1e-9);
  }
  // Half space, IEC and "this speaker" are left as they are.
  for (const k of ["half", "iec", "speaker"] as const) assert.equal(toHalfSpace(measured, k), measured);
});

test("impedance: the box's below the join, the file's above", () => {
  const simZ = { f: F, ohm: F.map((f) => 6 + 30 / (1 + (3 * (f / 45 - 45 / f)) ** 2)), phaseDeg: F.map(() => 5) };
  const file = { f: F, ohm: F.map((f) => 6.5 + 0.0004 * f), phaseDeg: F.map(() => 20) };
  const z = joinImpedance(simZ, file, 150);
  const at = (hz: number) => F.findIndex((f) => f >= hz);
  assert.ok(Math.abs(z.ohm[at(40)]! - simZ.ohm[at(40)]!) < 1e-9);
  assert.ok(Math.abs(z.ohm[at(1000)]! - file.ohm[at(1000)]!) < 1e-9);
  assert.equal(z.phaseDeg[at(1000)], 20);
});

test("impedance: a file with no phase gets its own minimum phase, not the model's (#1130)", () => {
  const at = (hz: number) => F.findIndex((f) => f >= hz);
  // A model with a big Le (its phase climbs to ~58° at 20 kHz) joined to a datasheet curve that is
  // nearly flat (4 Ω from 2 kHz up): the result must follow the curve's own phase, near 0°.
  const simZ = { f: F, ohm: F.map((f) => Math.hypot(3.2, 2 * Math.PI * f * 4e-5)), phaseDeg: F.map((f) => (Math.atan2(2 * Math.PI * f * 4e-5, 3.2) * 180) / Math.PI) };
  const flat = { f: F, ohm: F.map((f) => (f < 2000 ? 4 + 0.0001 * (2000 - f) : 4)) };
  const z = joinImpedance(simZ, flat, 600);
  assert.ok(simZ.phaseDeg[at(20000)]! > 50);
  assert.ok(Math.abs(z.phaseDeg[at(20000)]!) < 5, `phase at 20 kHz ${z.phaseDeg[at(20000)]}`);
  assert.ok(Math.abs(z.phaseDeg[at(7500)]!) < 5);
  // Below the join the model's phase stays.
  assert.ok(Math.abs(z.phaseDeg[at(100)]! - simZ.phaseDeg[at(100)]!) < 1e-9);
});

test("impedance: the minimum phase of a known R + L magnitude is its true phase", () => {
  const R = 6;
  const L = 0.5e-3;
  const truth = F.map((f) => (Math.atan2(2 * Math.PI * f * L, R) * 180) / Math.PI);
  const ph = zPhaseFromMagnitude(F, F.map((f) => Math.hypot(R, 2 * Math.PI * f * L)), F);
  for (const hz of [200, 1000, 1910, 5000, 10000]) {
    const i = F.findIndex((f) => f >= hz);
    assert.ok(Math.abs(ph[i]! - truth[i]!) < 3, `${hz} Hz: ${ph[i]} vs ${truth[i]}`);
  }
});

test("impedance: a driver's |Z| (Re, Le and a motional peak) gives back its phase within 1°", () => {
  const z = F.map((f) => {
    const x = 4 * (f / 40 - 40 / f);
    return { re: 5.6 + 40 / (1 + x * x), im: 2 * Math.PI * f * 6e-4 - (40 * x) / (1 + x * x) };
  });
  const ph = zPhaseFromMagnitude(F, z.map((c) => Math.hypot(c.re, c.im)), F);
  for (const hz of [20, 40, 50, 100, 1000, 5000, 10000, 20000]) {
    const i = F.findIndex((f) => f >= hz);
    const truth = (Math.atan2(z[i]!.im, z[i]!.re) * 180) / Math.PI;
    assert.ok(Math.abs(ph[i]! - truth) < 1, `${hz} Hz: ${ph[i]} vs ${truth}`);
  }
});

test("default splice: ka = 1 (about 1 kHz for a 5\" cone, 420 Hz for a 12\")", () => {
  assert.ok(Math.abs(defaultSpliceHz(86) - 1044) < 10);
  assert.ok(Math.abs(defaultSpliceHz(530) - 421) < 10);
});
