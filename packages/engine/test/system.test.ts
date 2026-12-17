import { test } from "node:test";
import assert from "node:assert/strict";
import { bandLevel, C_AIR, deepDips, estimatedOffsetMm, matchLevels, MIN_XO_SPACING, spread, suggestCrossovers, sumWays, type WayInput } from "../src/system.ts";

const F = Array.from({ length: 241 }, (_, i) => 20 * 1000 ** (i / 240));
const flat = (db = 0) => F.map(() => ({ re: 10 ** (db / 20), im: 0 }));
const dB = (z: { re: number; im: number }) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-30);
const L = { distance_m: 2, x_cm: 11, y_cm: 10 };
const at = (hz: number) => F.findIndex((f) => f >= hz);

test("two flat ways at the same spot add 6.02 dB; one inverted cancels", () => {
  const way = (invert = false): WayInput => ({ h: flat(), drivers: [{ x_cm: 11, y_cm: 10, offset_mm: 0 }], invert });
  const same = sumWays(F, [way(), way()], L);
  for (const z of same.sum) assert.ok(Math.abs(dB(z) - 6.0206) < 1e-6);
  const opp = sumWays(F, [way(), way(true)], L);
  for (const z of opp.sum) assert.ok(dB(z) < -200);
  // Muted ways drop out of the sum (and stay in the per-way curves).
  const muted = sumWays(F, [way(), { ...way(), muted: true }], L);
  assert.ok(Math.abs(dB(muted.sum[0]!)) < 1e-6);
  assert.equal(muted.ways.length, 2);
});

test("an acoustic offset of half a wavelength puts a null there (and inverting fixes it)", () => {
  const f0 = 2000;
  const half = (C_AIR / f0 / 2) * 1000; // mm
  const a: WayInput = { h: flat(), drivers: [{ x_cm: 11, y_cm: 10, offset_mm: 0 }] };
  const b: WayInput = { h: flat(), drivers: [{ x_cm: 11, y_cm: 10, offset_mm: half }] };
  const r = sumWays(F, [a, b], L);
  const k = F.reduce((best, f, i) => (Math.abs(f - f0) < Math.abs(F[best]! - f0) ? i : best), 0);
  assert.ok(dB(r.sum[k]!) < -20, `${dB(r.sum[k]!)}`);
  const dips = deepDips(F, r.sum, r.ways, [f0]);
  assert.equal(dips.length, 1);
  assert.ok(Math.abs(dips[0]!.hz / f0 - 1) < 0.03);
  const fixed = sumWays(F, [a, { ...b, invert: true }], L);
  assert.ok(dB(fixed.sum[k]!) > 5.8); // 86 mm further back: 2 % less level
  // Inverted, the null moves to a full wavelength (4 kHz) instead.
  assert.ok(deepDips(F, fixed.sum, fixed.ways, [f0]).every((d) => Math.abs(d.hz / (2 * f0) - 1) < 0.05));
});

test("deepDips: a hole between two ways that don't cancel is found; a tilt isn't one (#1081)", () => {
  // Two ways crossing at 2 kHz, each 15 dB down there and in phase: the sum is 6 dB over the louder
  // way, so no cancellation, but ~9 dB under the response either side.
  const fc = 2000;
  const bump = (f: number) => Math.exp(-((Math.log2(f / fc) / 0.35) ** 2) / 2);
  const g = (f: number, side: 1 | -1) => {
    const t = Math.log2(f / fc) * side;
    const roll = t < 0 ? 10 ** ((24 * t) / 20) : 1;
    return roll * 10 ** ((-15 * bump(f)) / 20);
  };
  const lo = F.map((f) => ({ re: g(f, -1), im: 0 }));
  const hi = F.map((f) => ({ re: g(f, 1), im: 0 }));
  const sum = F.map((_, k) => ({ re: lo[k]!.re + hi[k]!.re, im: 0 }));
  const dips = deepDips(F, sum, [lo, hi], [fc]);
  assert.equal(dips.length, 1);
  assert.ok(Math.abs(Math.log2(dips[0]!.hz / fc)) < 0.2 && dips[0]!.db < -6, JSON.stringify(dips));
  // A steady 6 dB/octave tilt through the crossover: no dip.
  const tilt = F.map((f) => ({ re: (fc / f) ** 1, im: 0 }));
  assert.deepEqual(deepDips(F, tilt, [tilt, tilt.map(() => ({ re: 0, im: 0 }))], [fc]), []);
});

test("MTM: symmetric pair sums in phase on axis; off axis a lobe null where the path difference is half a wavelength", () => {
  const s = 0.15; // 15 cm apart
  const mtm: WayInput = { h: flat(), drivers: [{ x_cm: 11, y_cm: 10 - (s * 100) / 2, offset_mm: 0 }, { x_cm: 11, y_cm: 10 + (s * 100) / 2, offset_mm: 0 }] };
  const on = sumWays(F, [mtm], { ...L, distance_m: 50 });
  for (const z of on.sum) assert.ok(Math.abs(dB(z) - 6.02) < 0.01);
  const ang = 30;
  const off = sumWays(F, [mtm], { ...L, distance_m: 50 }, ang);
  const fNull = C_AIR / (2 * s * Math.sin((ang * Math.PI) / 180));
  const k = at(fNull);
  assert.ok(dB(off.sum[k]!) < -15, `${fNull.toFixed(0)} Hz: ${dB(off.sum[k]!)}`);
});

test("a file with timing gets no path delay", () => {
  const w: WayInput = { h: flat(), drivers: [{ x_cm: 0, y_cm: 0, offset_mm: 40 }], includesTiming: true };
  const r = sumWays(F, [w], L);
  for (const z of r.sum) assert.ok(Math.abs(z.re - 1) < 1e-12 && Math.abs(z.im) < 1e-12);
});

test("levels, suggested crossovers, estimated offsets", () => {
  assert.ok(Math.abs(bandLevel(F, flat(88), 200, 2000) - 88) < 1e-9);
  assert.deepEqual(matchLevels([88, 90, 86]), [-2, -4, 0]);
  assert.deepEqual(matchLevels([88, 90], 85), [-3, -5]);
  const s = suggestCrossovers([[30, 840], [300, 4000], [2400, 30000]]);
  assert.deepEqual(s.map((x) => x.overlap), [true, true]);
  assert.ok(s[0]!.hz > 300 && s[0]!.hz < 840 && s[1]!.hz > 2400 && s[1]!.hz < 4000);
  assert.equal(suggestCrossovers([[30, 500], [800, 4000]])[0]!.overlap, false);
  assert.equal(estimatedOffsetMm("dome", 8), 0);
  assert.ok(estimatedOffsetMm("cone", 132) >= 20 && estimatedOffsetMm("cone", 132) <= 30); // 6.5"
});

test("suggested crossovers: points closer than 1.5 octaves are spread round their middle; spaced ones don't move (#1249)", () => {
  // A 5-way's sub / woofer / mid: their own middles 188 and 253 Hz left the woofer 16 Hz.
  const s = suggestCrossovers([[20, 643], [55, 891], [72, 1286], [1700, 20000], [1500, 20000]]);
  const hz = s.map((x) => x.hz);
  for (let i = 1; i < hz.length; i++) assert.ok(hz[i]! / hz[i - 1]! >= MIN_XO_SPACING * 0.99, hz.join(", "));
  // The squeezed pair keeps its geometric middle.
  assert.ok(Math.abs(Math.sqrt(hz[0]! * hz[1]!) - Math.sqrt(188 * 253)) < 2, hz.join(", "));
  // Already apart: unchanged (the existing 3-way case).
  assert.deepEqual(spread([502, 3098], MIN_XO_SPACING).map(Math.round), [502, 3098]);
  // Three in a row pool together, in order.
  const p = spread([1000, 1100, 1200], 2);
  assert.ok(Math.abs(p[1]! / p[0]! - 2) < 1e-9 && Math.abs(p[2]! / p[1]! - 2) < 1e-9);
  assert.ok(Math.abs(p[1]! - Math.cbrt(1000 * 1100 * 1200)) < 1e-6);
});

test("deepDips: one hole reached from two crossings is reported once, at its deepest (#1249)", () => {
  const notch = (f: number) => (f > 380 && f < 420 ? 0.1 : 1);
  const sum = F.map((f) => ({ re: notch(f), im: 0 }));
  const lo = F.map((f) => ({ re: f < 400 ? 1 : 0.5, im: 0 }));
  const hi = F.map((f) => ({ re: f >= 400 ? 1 : 0.5, im: 0 }));
  const dips = deepDips(F, sum, [lo, hi], [300, 500]);
  assert.equal(dips.length, 1, JSON.stringify(dips));
  assert.ok(dips[0]!.hz > 380 && dips[0]!.hz < 420 && dips[0]!.db < -15);
});
