import { test } from "node:test";
import assert from "node:assert/strict";
import { gridHz, packCurve, unpackCurve, unwrapDeg } from "../src/curveCodec.ts";
import { canonical } from "../src/speaker.ts";
import type { Curve } from "@sbg/engine";

/** A dense measurement (REW-like: 1/96 octave, 10 Hz–40 kHz) of a complex response. */
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
function measure(h: (f: number) => { re: number; im: number }, delayMs = 0, f0 = 10, f1 = 40000, noiseDb = 0, perOct = 96): Curve {
  const f: number[] = [];
  for (let x = f0; x <= f1; x *= 2 ** (1 / perOct)) f.push(x);
  const v: number[] = [];
  const phase: number[] = [];
  for (const x of f) {
    const z = h(x);
    const ph = Math.atan2(z.im, z.re) - 2 * Math.PI * x * delayMs * 1e-3;
    v.push(20 * Math.log10(Math.hypot(z.re, z.im)) + noiseDb * rnd());
    const d = (ph * 180) / Math.PI + noiseDb * 6 * rnd();
    phase.push(d - 360 * Math.round(d / 360));
  }
  return { f, v, phase };
}
const cx = {
  mul: (a: { re: number; im: number }, b: { re: number; im: number }) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  div: (a: { re: number; im: number }, b: { re: number; im: number }) => {
    const d = b.re * b.re + b.im * b.im;
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
};
/** 2nd-order section: s²/(s²+s·w/Q+w²) (hp) or w²/(…) (lp), times a peaking resonance. */
const hp2 = (f: number, fc: number, q: number) => {
  const s = { re: 0, im: f / fc };
  const s2 = cx.mul(s, s);
  return cx.div(s2, { re: s2.re + s.re / q + 1, im: s2.im + s.im / q });
};
const lp2 = (f: number, fc: number, q: number) => {
  const s = { re: 0, im: f / fc };
  const s2 = cx.mul(s, s);
  return cx.div({ re: 1, im: 0 }, { re: s2.re + s.re / q + 1, im: s2.im + s.im / q });
};
/** A resonance peak (+gain dB at fp, quality q). */
const peak = (f: number, fp: number, q: number, gainDb: number) => {
  const a = 10 ** (gainDb / 40);
  const s = { re: 0, im: f / fp };
  const s2 = cx.mul(s, s);
  return cx.div({ re: s2.re + (s.re * a) / q + 1, im: s2.im + (s.im * a) / q }, { re: s2.re + s.re / (a * q) + 1, im: s2.im + s.im / (a * q) });
};

const wrap = (d: number) => d - 360 * Math.round(d / 360);

/** Packed and back, compared on the grid with the original read at the same frequencies. */
function onGrid(c: Curve, kind: "spl" | "impedance") {
  const packed = packCurve(c, kind);
  const back = unpackCurve(packed);
  const ul = kind === "spl" ? c.v : c.v.map(Math.log);
  const up = unwrapDeg(c.phase!);
  let lvl = 0;
  let deg = 0;
  back.curve.f.forEach((x, i) => {
    // The original at x (log-linear, as the packer reads it).
    let k = c.f.findIndex((y) => y >= x);
    if (k <= 0) k = 1;
    const t = Math.log(x / c.f[k - 1]!) / Math.log(c.f[k]! / c.f[k - 1]!);
    const L = ul[k - 1]! + t * (ul[k]! - ul[k - 1]!);
    const P = up[k - 1]! + t * (up[k]! - up[k - 1]!);
    const got = kind === "spl" ? back.curve.v[i]! : Math.log(back.curve.v[i]!);
    lvl = Math.max(lvl, Math.abs(got - L));
    deg = Math.max(deg, Math.abs(wrap(back.curve.phase![i]! - P)));
  });
  return { packed, back, lvl, deg };
}

test("a mid with a sharp breakup peak and 0.3 ms of flight: within 0.05 dB and 0.5° on the grid", () => {
  const c = measure((f) => cx.mul(cx.mul(hp2(f, 120, 0.7), lp2(f, 9000, 0.6)), peak(f, 5200, 10, 12)), 0.3);
  const r = onGrid(c, "spl");
  assert.equal(r.back.kind, "spl");
  assert.ok(r.lvl <= 0.025 + 1e-9, `level ${r.lvl}`);
  assert.ok(r.deg <= 0.25 + 1e-9, `phase ${r.deg}`);
  // The peak itself survives: its top is on the grid within 0.15 dB of the true top.
  const top = Math.max(...c.v);
  const packedTop = Math.max(...r.back.curve.v);
  assert.ok(Math.abs(top - packedTop) < 0.15, `${top} vs ${packedTop}`);
});

test("a deep reverse null (tweeter + mid in opposite polarity) keeps its depth and its phase flip", () => {
  const sum = (f: number) => {
    const a = cx.mul(hp2(f, 2500, 0.7), { re: 1, im: 0 });
    const b = lp2(f, 2500, 0.7);
    return { re: a.re - b.re * 0.999, im: a.im - b.im * 0.999 };
  };
  const c = measure(sum, 0, 200, 20000);
  const r = onGrid(c, "spl");
  assert.ok(r.lvl <= 0.025 + 1e-9, `level ${r.lvl}`);
  assert.ok(r.deg <= 0.25 + 1e-9, `phase ${r.deg}`);
  assert.ok(Math.min(...r.back.curve.v) < Math.min(...c.v) + 3, "the null keeps its depth to within the grid");
});

test("impedance: 0.5 % in ohms, phase 0.5°; level-only files; garbage rejected", () => {
  const z: Curve = { f: [], v: [], phase: [] };
  for (let f = 5; f <= 30000; f *= 1.01) {
    // Re + jωLe + a resonance at 40 Hz.
    const w = 2 * Math.PI * f;
    const res = cx.div({ re: 30, im: 0 }, { re: 1, im: 4 * (f / 40 - 40 / f) });
    const zz = { re: 6 + res.re, im: w * 0.0008 + res.im };
    z.f.push(f);
    z.v.push(Math.hypot(zz.re, zz.im));
    z.phase!.push((Math.atan2(zz.im, zz.re) * 180) / Math.PI);
  }
  const r = onGrid(z, "impedance");
  assert.equal(r.back.kind, "impedance");
  assert.ok(r.lvl <= Math.log(1.005) / 2 + 1e-9, `${r.lvl}`);
  assert.ok(r.deg <= 0.25 + 1e-9);
  const noPhase = unpackCurve(packCurve({ f: z.f, v: z.v }, "impedance"));
  assert.equal(noPhase.curve.phase, undefined);
  for (const bad of ["", "f0.2.", "x1.2.AA", "f0.5.AAAA", "f9999.1.A"]) assert.throws(() => unpackCurve(bad), bad);
  assert.equal(gridHz(0), 1000);
  assert.ok(Math.abs(gridHz(96) - 2000) < 1e-9);
});

test("link budget: a 3-way's four files (two FRD + two ZMA) pack under ~6 k characters after deflate", async () => {
  // Real measurements are noisy (±0.2 dB, ±1.2° from point to point) and dense (REW: 1/384 octave here).
  const tw = measure((f) => cx.mul(hp2(f, 900, 1.1), peak(f, 26000, 6, 4)), 0.25, 300, 40000, 0.2, 384);
  const mid = measure((f) => cx.mul(cx.mul(hp2(f, 150, 0.7), lp2(f, 9000, 0.6)), peak(f, 5200, 10, 12)), 0.3, 20, 40000, 0.2, 384);
  const imp = (fs: number, re: number) => {
    const z: Curve = { f: [], v: [], phase: [] };
    for (let f = 10; f <= 40000; f *= 2 ** (1 / 96)) {
      const res = cx.div({ re: 20, im: 0 }, { re: 1, im: 3 * (f / fs - fs / f) });
      const zz = { re: re + res.re, im: 2 * Math.PI * f * 0.0003 + res.im };
      z.f.push(f);
      z.v.push(Math.hypot(zz.re, zz.im));
      z.phase!.push((Math.atan2(zz.im, zz.re) * 180) / Math.PI);
    }
    return z;
  };
  const files = [packCurve(tw, "spl"), packCurve(mid, "spl"), packCurve(imp(700, 3.2), "impedance"), packCurve(imp(90, 5.8), "impedance")];
  const json = JSON.stringify(files);
  const deflated = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
  const linkChars = Math.ceil((deflated.byteLength * 4) / 3);
  console.log(`# 3-way files: ${json.length} chars packed, ${linkChars} in a link`);
  assert.ok(linkChars < 6000, `${linkChars}`);
  void canonical;
});

test("light smoothing: a dense noisy file is averaged within each grid step, a clean one keeps its shape", () => {
  const clean = measure((f) => hp2(f, 1000, 0.7), 0, 100, 20000, 0, 384);
  const noisy = measure((f) => hp2(f, 1000, 0.7), 0, 100, 20000, 0.3, 384);
  const a = unpackCurve(packCurve(clean, "spl")).curve;
  const b = unpackCurve(packCurve(noisy, "spl")).curve;
  let worst = 0;
  a.v.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - b.v[i]!))));
  assert.ok(worst < 0.3, `averaging takes most of the ±0.3 dB noise out: ${worst}`);
  const exact = a.f.map((f) => 20 * Math.log10(Math.hypot(hp2(f, 1000, 0.7).re, hp2(f, 1000, 0.7).im)));
  a.v.forEach((v, i) => assert.ok(Math.abs(v - exact[i]!) < 0.06, `${a.f[i]} Hz: ${v} vs ${exact[i]}`));
});
