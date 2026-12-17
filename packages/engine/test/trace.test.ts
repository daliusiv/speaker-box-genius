import { test } from "node:test";
import assert from "node:assert/strict";
import { abs, arg } from "../src/complex.ts";
import { driverImpedance, type ImpedanceParams } from "../src/impedance.ts";
import { parseCurve } from "../src/measured.ts";
import {
  addPoints,
  autoTrace,
  axisProblem,
  erasePoints,
  impedancePhase,
  pickColour,
  toPixel,
  toValue,
  traceGaps,
  traceToCurve,
  tracedFile,
  type Axis,
  type Box,
  type Pixels,
  type Rgb,
} from "../src/trace.ts";

/** A synthetic chart: white page, plot box, light-grey gridlines, then curves drawn anti-aliased. */
const W = 640;
const H = 360;
const BOX: Box = { x0: 40, y0: 20, x1: 600, y1: 320 };
const X: Axis = { p1: BOX.x0, v1: 20, p2: BOX.x1, v2: 20000, log: true };
const DB: Axis = { p1: BOX.y1, v1: 60, p2: BOX.y0, v2: 100, log: false };
const OHM: Axis = { p1: BOX.y1, v1: 1, p2: BOX.y0, v2: 100, log: true };
const BLACK: Rgb = [20, 20, 25];
const RED: Rgb = [210, 40, 40];
const GRID: Rgb = [205, 205, 210];

function blank(): Pixels & { data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  return { width: W, height: H, data };
}
function blend(img: Pixels & { data: Uint8ClampedArray }, x: number, y: number, c: Rgb, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 4;
  for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(img.data[i + k]! * (1 - a) + c[k]! * a);
}
function grid(img: Pixels & { data: Uint8ClampedArray }, color = GRID) {
  for (let d = 1; d <= 4; d++)
    for (const m of [1, 2, 5]) {
      const x = Math.round(toPixel(X, 10 ** d * m));
      if (x >= BOX.x0 && x <= BOX.x1) for (let y = BOX.y0; y <= BOX.y1; y++) blend(img, x, y, color, 1);
    }
  for (let v = 60; v <= 100; v += 5) {
    const y = Math.round(toPixel(DB, v));
    for (let x = BOX.x0; x <= BOX.x1; x++) blend(img, x, y, color, 1);
  }
}
/** Draws v(f) through the axes, `width` px thick, anti-aliased by vertical distance; `dash` = on/off px. */
function draw(img: Pixels & { data: Uint8ClampedArray }, fn: (f: number) => number, y: Axis, c: Rgb, width = 1.6, dash?: [number, number]) {
  for (let x = BOX.x0; x <= BOX.x1; x++) {
    if (dash && x % (dash[0] + dash[1]) >= dash[0]) continue;
    const yc = toPixel(y, fn(toValue(X, x - 0.5)));
    const yn = toPixel(y, fn(toValue(X, x + 0.5)));
    const lo = Math.min(yc, yn) - width / 2;
    const hi = Math.max(yc, yn) + width / 2;
    for (let py = Math.floor(lo) - 1; py <= Math.ceil(hi) + 1; py++) {
      const cover = Math.max(0, Math.min(py + 0.5, hi) - Math.max(py - 0.5, lo));
      blend(img, x, py, c, Math.min(1, cover));
    }
  }
}

/** A woofer-like response: 2nd-order high-pass at 55 Hz, a ripple, a breakup peak, a roll-off. */
function spl(f: number): number {
  const hp = 1 / Math.sqrt(1 + (55 / f) ** 4);
  let v = 87 + 20 * Math.log10(hp) + 1.2 * Math.sin(Math.log10(f) * 9);
  v += 4 * Math.exp(-(((Math.log10(f) - Math.log10(6500)) / 0.06) ** 2));
  v -= 12 * Math.max(0, Math.log2(f / 8000));
  return Math.max(61, v);
}
const DRIVER: ImpedanceParams = { re: 5.6, fs: 55, qms: 4, qes: 0.45, le_mh: 0.3, l2_mh: 0.8, r2_ohm: 4 };
const zmag = (f: number) => abs(driverImpedance(DRIVER, f));

function worst(c: { f: number[]; v: number[] }, truth: (f: number) => number, rel = false) {
  let w = 0;
  c.f.forEach((f, i) => {
    const t = truth(f);
    w = Math.max(w, rel ? Math.abs(c.v[i]! / t - 1) : Math.abs(c.v[i]! - t));
  });
  return w;
}

test("axes map pixels to values and back, log and linear, handles in either order", () => {
  for (const a of [X, DB, OHM, { p1: 500, v1: 20000, p2: 40, v2: 20, log: true }]) {
    for (const px of [a.p1, a.p2, (a.p1 + a.p2) / 2, a.p1 + 3.3]) assert.ok(Math.abs(toPixel(a, toValue(a, px)) - px) < 1e-9);
  }
  assert.ok(Math.abs(toValue(X, (BOX.x0 + BOX.x1) / 2) - 632.46) < 0.01, "log midpoint is the geometric mean");
  assert.equal(toValue(DB, BOX.y0), 100);
  assert.equal(axisProblem(X), null);
  assert.match(axisProblem({ ...X, v1: 0 })!, /above zero/);
  assert.match(axisProblem({ ...X, p2: X.p1 + 2 })!, /further apart/);
  assert.match(axisProblem({ ...DB, v2: 60 })!, /differ/);
});

test("traces a response on a log-frequency, linear-dB chart within 0.3 dB, gridlines ignored, only the traced range", () => {
  const img = blank();
  grid(img);
  draw(img, spl, DB, BLACK);
  const seed = [300, toPixel(DB, spl(toValue(X, 300)))] as const;
  const pts = autoTrace(img, BLACK, BOX, { seed });
  assert.ok(pts.length > 0.97 * (BOX.x1 - BOX.x0), `${pts.length} columns traced`);
  const c = traceToCurve(pts, X, DB, "spl");
  const err = worst(c, spl);
  assert.ok(err <= 0.3, `worst ${err.toFixed(3)} dB`);
  assert.ok(c.f[0]! >= 20 && c.f[c.f.length - 1]! <= 20000, "nothing outside the plot");
  assert.deepEqual(traceGaps(c), []);
});

test("traces an impedance on a log-ohm axis within 2 %", () => {
  const img = blank();
  grid(img);
  draw(img, zmag, OHM, RED);
  const pts = autoTrace(img, RED, BOX, { seed: [BOX.x0 + 5, toPixel(OHM, zmag(toValue(X, BOX.x0 + 5)))] });
  const c = traceToCurve(pts, X, OHM, "impedance");
  const err = worst(c, zmag, true);
  assert.ok(err <= 0.02, `worst ${(err * 100).toFixed(2)} %`);
});

test("a tap picks one of two curves in the same colour", () => {
  const img = blank();
  grid(img);
  draw(img, spl, DB, BLACK);
  draw(img, zmag, OHM, BLACK, 1.4);
  const x = Math.round(toPixel(X, 2000));
  const near = (c: { f: number[]; v: number[] }, other: (f: number) => number, y: Axis, oy: Axis) =>
    c.f.filter((f, i) => Math.abs(toPixel(y, c.v[i]!) - toPixel(oy, other(f))) > 8);
  // Impedance: away from where it crosses the response, ≥ 95 % of the trace is on it within 3 %.
  const cz = traceToCurve(autoTrace(img, BLACK, BOX, { seed: [x, toPixel(OHM, zmag(2000))] }), X, OHM, "impedance");
  const fz = near(cz, spl, OHM, DB);
  const okz = fz.filter((f) => Math.abs(cz.v[cz.f.indexOf(f)]! / zmag(f) - 1) <= 0.03).length;
  assert.ok(okz >= 0.95 * fz.length, `${okz} of ${fz.length} on the impedance`);
  // Response: the same, within 0.3 dB.
  const cs = traceToCurve(autoTrace(img, BLACK, BOX, { seed: [x, toPixel(DB, spl(2000))] }), X, DB, "spl");
  const fs = near(cs, zmag, DB, OHM);
  const oks = fs.filter((f) => Math.abs(cs.v[cs.f.indexOf(f)]! - spl(f)) <= 0.3).length;
  assert.ok(oks >= 0.95 * fs.length, `${oks} of ${fs.length} on the response`);
});

test("a dashed curve is followed across its gaps", () => {
  const img = blank();
  grid(img);
  draw(img, spl, DB, BLACK, 1.6, [6, 4]);
  const c = traceToCurve(autoTrace(img, BLACK, BOX, { seed: [303, toPixel(DB, spl(toValue(X, 303)))] }), X, DB, "spl");
  assert.ok(c.f[0]! < 22 && c.f[c.f.length - 1]! > 18000, `range ${c.f[0]}–${c.f[c.f.length - 1]}`);
  assert.ok(worst(c, spl) <= 0.3, `worst ${worst(c, spl).toFixed(2)} dB`);
});

test("a full-height line in the curve's colour (an axis, a marker) is not taken for the curve", () => {
  const img = blank();
  draw(img, spl, DB, BLACK);
  const mx = Math.round(toPixel(X, 1000));
  for (let y = BOX.y0; y <= BOX.y1; y++) blend(img, mx, y, BLACK, 1);
  const pts = autoTrace(img, BLACK, BOX, { seed: [200, toPixel(DB, spl(toValue(X, 200)))] });
  const at = pts.find((p) => p[0] === mx);
  assert.equal(at, undefined, "the marker column is a gap, not a jump to the line");
  assert.ok(worst(traceToCurve(pts, X, DB, "spl"), spl) <= 0.3);
});

test("a wide label over the curve ends the trace; a second tap continues it; the gap is reported; Add points fills it; Erase removes stray points", () => {
  const img = blank();
  draw(img, spl, DB, BLACK);
  const gx0 = Math.round(toPixel(X, 300));
  const gx1 = Math.round(toPixel(X, 600));
  for (let x = gx0; x <= gx1; x++) for (let y = BOX.y0; y <= BOX.y1; y++) {
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
  }
  // A long gap ends a trace (it doesn't wander off looking); a second tap past it picks up the rest.
  const left = autoTrace(img, BLACK, BOX, { seed: [100, toPixel(DB, spl(toValue(X, 100)))] });
  assert.ok(left[left.length - 1]![0] < gx0, "stops at the label");
  const right = autoTrace(img, BLACK, BOX, { seed: [500, toPixel(DB, spl(toValue(X, 500)))] });
  assert.ok(right[0]![0] > gx1);
  const pts = addPoints(left, right);
  const gaps = traceGaps(traceToCurve(pts, X, DB, "spl"));
  assert.equal(gaps.length, 1);
  assert.ok(gaps[0]![0] < 310 && gaps[0]![1] > 580, `gap ${gaps[0]}`);
  const added = [];
  for (let x = gx0; x <= gx1; x += 4) added.push([x, toPixel(DB, spl(toValue(X, x)))] as const);
  const filled = addPoints(pts, added);
  assert.deepEqual(traceGaps(traceToCurve(filled, X, DB, "spl")), []);
  const stray = addPoints(filled, [[450, 30]]);
  assert.ok(stray.some((p) => p[0] === 450 && p[1] === 30));
  const clean = erasePoints(stray, 450, 32, 5);
  assert.ok(!clean.some((p) => p[1] === 30) && clean.length === stray.length - 1);
});

test("nothing traced: no matching colour, or a tap far from any curve", () => {
  const img = blank();
  draw(img, spl, DB, BLACK);
  assert.deepEqual(autoTrace(img, RED, BOX), []);
  assert.deepEqual(autoTrace(img, BLACK, BOX, { seed: [300, BOX.y0 + 2] }), []);
  assert.throws(() => tracedFile({ f: [], v: [] }, "spl", "x.png"), /Nothing traced/);
});

test("traced .frd: reads back, says it's traced, minimum phase of a 2nd-order high-pass within 2°", () => {
  const f = Array.from({ length: 145 }, (_, i) => 20 * 1000 ** (i / 144));
  const fc = 80;
  const hp = (x: number) => {
    const r = x / fc;
    return { db: 10 * Math.log10(r ** 4 / ((1 - r * r) ** 2 + 2 * r * r)), ph: Math.atan2(Math.SQRT2 * r, 1 - r * r) };
  };
  const text = tracedFile({ f, v: f.map((x) => hp(x).db) }, "spl", "datasheet.pdf p. 2");
  assert.match(text, /^\* Traced from datasheet\.pdf p\. 2 in Speaker Box Genius/);
  assert.match(text, /minimum phase/);
  const back = parseCurve(text, "spl", 10, { phase: true });
  assert.equal(back.f.length, f.length);
  back.f.forEach((x, i) => {
    if (x < 40 || x > 10000) return;
    const want = (Math.PI - hp(x).ph) * (180 / Math.PI); // the high-pass leads: 180° − atan2(...)
    const got = back.phase![i]!;
    const d = Math.abs(((got - want + 540) % 360) - 180);
    assert.ok(d <= 2, `${x.toFixed(0)} Hz: ${got.toFixed(1)}° vs ${want.toFixed(1)}°`);
  });
});

test("traced .zma: phase from the fitted driver model within 1° of the model's own phase (resonance in range)", () => {
  for (const p of [DRIVER, { re: 3.2, fs: 900, qms: 2, qes: 1.2, le_mh: 0.05 }, { re: 6.2, fs: 38, qms: 5, qes: 0.38, le_mh: 1.1 }]) {
    const f = Array.from({ length: 145 }, (_, i) => 20 * 1000 ** (i / 144));
    const z = f.map((x) => driverImpedance(p, x));
    const ph = impedancePhase({ f, v: z.map((q) => abs(q)) });
    const err = Math.max(...ph.map((v, i) => Math.abs(v - (arg(z[i]!) * 180) / Math.PI)));
    assert.ok(err <= 1, `fs ${p.fs}: worst ${err.toFixed(2)}°`);
  }
  const text = tracedFile({ f: [20, 50, 100, 1000, 10000], v: [8, 30, 9, 6, 9] }, "impedance", "x.png");
  assert.match(text, /Z\(Ohm\)/);
});

test("traced .zma whose trace starts at the resonance: minimum phase of |Z| alone, finite everywhere", () => {
  const p: ImpedanceParams = { re: 3.5, fs: 25.6, qms: 3.06, qes: 0.53, le_mh: 0.96 };
  const f = Array.from({ length: 145 }, (_, i) => 20 * 1000 ** (i / 144));
  const ph = impedancePhase({ f, v: f.map((x) => abs(driverImpedance(p, x))) });
  assert.ok(ph.every(Number.isFinite));
  // Well above the resonance the guess is fine; the error sits at the low end.
  const i = f.findIndex((x) => x >= 200);
  assert.ok(Math.abs(ph[i]! - (arg(driverImpedance(p, f[i]!)) * 180) / Math.PI) <= 10);
});

test("a tap next to a thin line picks the line's colour, not the background or a gridline", () => {
  const img = blank();
  grid(img);
  draw(img, spl, DB, RED, 1.2);
  const x = 250;
  const y = toPixel(DB, spl(toValue(X, x)));
  const got = pickColour(img, x, y + 3, [255, 255, 255]);
  assert.ok(got, "found");
  assert.ok(got!.rgb[0] > 150 && got!.rgb[1] < 120, `rgb ${got!.rgb}`);
  assert.equal(pickColour(blank(), 100, 100, [255, 255, 255]), null);
});

test("heavier: where a thin curve of the same colour splits off, the trace keeps to the heavy one", () => {
  const w = 200, h = 100, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x: number, y: number) => data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (let x = 0; x < w; x++) {
    // Heavy line (3 px) at y = 40 all the way; a thin one leaves it at x = 100 and falls away gently.
    for (const d of [-1, 0, 1]) ink(x, 40 + d);
    if (x >= 100) ink(x, Math.round(40 + (x - 100) * 0.25));
  }
  const box = { x0: 0, y0: 0, x1: w - 1, y1: h - 1 };
  const pts = autoTrace({ width: w, height: h, data }, [0, 0, 0], box, { heavier: true, seed: [10, 40] });
  assert.ok(pts.filter(([x]) => x > 150).every(([, y]) => Math.abs(y - 40) <= 1), JSON.stringify(pts.filter(([x]) => x > 150).slice(0, 5)));
});
