import { test } from "node:test";
import assert from "node:assert/strict";
import { packCurve, unpackCurve } from "../../engine/src/curveCodec.ts";
import { toPixel, type Axis, type Pixels } from "../../engine/src/trace.ts";
import type { Driver, TracedCurves } from "../../schema/src/index.ts";
import { chartImage, labelledSheets } from "../src/fetch-sheets.ts";
import { seedOn } from "../src/traces-propose.ts";
import { keepStored, reachesFurther, sameCurve, settle, traceChart } from "../src/traces.ts";
import { checkImpedance, expectedLevel } from "../src/tracedChecks.ts";
import { chain, curvesIn, strokesOf, vectorCharts, vectorCurve, type Stroke } from "../src/vectorPaths.ts";

// One chart, 20 Hz–20 kHz: response on the left axis (50–100 dB), impedance on the right (0–50 Ω).
const fx: Axis = { p1: 100, v1: 20, p2: 800, v2: 20000, log: true };
const splY: Axis = { p1: 400, v1: 50, p2: 50, v2: 100, log: false };
const zY: Axis = { p1: 400, v1: 0, p2: 50, v2: 50, log: false };
const box: [number, number, number, number] = [100, 50, 800, 400];
const BLACK = [0, 0, 0] as [number, number, number];

const driver: Driver = {
  brand: "Test",
  model: "T18",
  type: "midbass",
  nominal_ohms: 8,
  size_in: 6.5,
  ts: { fs: 35, qms: 1.9, qes: 0.37, vas_l: 30, re: 5.8, le_mh: 0.4, sd_cm2: 126, bl: 6.5, mms_g: 14, xmax_mm: 6, pe_w: 80 },
  sources: [{ kind: "datasheet", url: "https://example.com/t18.pdf", retrieved: "2026-12-08" }],
  status: "verified",
};
const level = expectedLevel(driver, "2.83V/1m")!;
const spl = (f: number, deg = 0) => level - 10 * Math.log10(1 + (55 / f) ** 4) - (deg / 30) ** 2 * 3 * (f / 2000) ** 1.5 * (f > 500 ? 1 : 0);
const z = (f: number) => {
  const { re, fs, qms, qes } = driver.ts;
  const res = (re * qms) / qes!;
  const x = qms * (f / fs - fs / f);
  return Math.hypot(re + res / (1 + x * x), (-res * x) / (1 + x * x) + 2 * Math.PI * f * 0.0004);
};

/** A curve as the PDF draws it: one two-point path per step, like SEAS's. */
function drawn(fn: (f: number) => number, ya: Axis, width: number, from = 20, to = 20000, dashed = false): Stroke[] {
  const out: Stroke[] = [];
  const px = (f: number): [number, number] => [toPixel(fx, f), toPixel(ya, fn(f))];
  const n = 300;
  for (let i = 0; i < n; i++) {
    const a = from * (to / from) ** (i / n), b = from * (to / from) ** ((i + 1) / n);
    out.push({ pts: [px(a), px(b)], width, rgb: BLACK, dashed });
  }
  return out;
}

const grid: Stroke[] = [
  ...[50, 137.5, 225, 312.5, 400].map((y) => ({ pts: [[100, y], [800, y]] as [number, number][], width: 0.75, rgb: [128, 128, 128] as [number, number, number], dashed: false })),
  ...[100, 333, 566, 800].map((x) => ({ pts: [[x, 50], [x, 400]] as [number, number][], width: 0.75, rgb: [128, 128, 128] as [number, number, number], dashed: false })),
  // The frame, in the curves' own black.
  { pts: [[100, 50], [800, 50], [800, 400], [100, 400], [100, 50]], width: 0.75, rgb: BLACK, dashed: false },
];

// Every curve black: the response heavy, the 30° and 60° curves and the impedance light, a calculated response dashed.
const page: Stroke[] = [...grid, ...drawn((f) => spl(f), splY, 1.5), ...drawn((f) => spl(f, 30), splY, 0.75, 500), ...drawn((f) => spl(f, 60), splY, 0.75, 500), ...drawn(z, zY, 0.75, 10), ...drawn((f) => level, splY, 0.75, 20, 500, true)];
const blank: Pixels = { width: 900, height: 450, data: new Uint8ClampedArray(900 * 450 * 4).fill(255) };

test("chain: a curve drawn as hundreds of two-point paths is one polyline again, hairline gaps included; styles stay apart", () => {
  const pieces = drawn((f) => spl(f), splY, 1.5).map((s, i) => (i % 7 === 0 ? { ...s, pts: [[s.pts[0]![0] + 0.7, s.pts[0]![1]], s.pts[1]!] as [number, number][] } : s));
  const one = chain(pieces);
  assert.equal(one.length, 1);
  assert.ok(one[0]!.pts.length >= 300);
  assert.equal(chain([...pieces, ...drawn((f) => spl(f), splY, 0.75)]).length, 2);
});

test("curvesIn: the chart's curves, not its grid, frame or a dashed line", () => {
  const cs = curvesIn(page, { box, rgb: BLACK });
  assert.equal(cs.length, 4);
  assert.deepEqual(cs.map((c) => c.width).sort(), [0.75, 0.75, 0.75, 1.5]);
});

test("vectorCurve: the heaviest line is the response; a seed on a lighter one picks that curve, impedance peak and all", () => {
  const on = vectorCurve(page, { box, rgb: BLACK, heavier: true })!;
  const rc = traceChart(blank, { box, x: fx, y: splY, rgb: BLACK, heavier: true }, "spl", false, page);
  assert.ok("curve" in rc);
  if ("curve" in rc) for (const f of [100, 1000, 8000]) assert.ok(Math.abs(rc.curve.v[rc.curve.f.findIndex((x) => x >= f)]! - spl(f)) < 0.2, `${f} Hz`);
  assert.ok(on.length > 600);
  const zSeed: [number, number] = [Math.round(toPixel(fx, 400)), Math.round(toPixel(zY, z(400)))];
  const zc = traceChart(blank, { box, x: fx, y: zY, rgb: BLACK, seed: zSeed }, "impedance", false, page);
  assert.ok("curve" in zc);
  if ("curve" in zc) {
    // The whole curve: from the chart's left edge, over the resonance peak, to its right edge.
    assert.ok(zc.curve.f[0]! < 25 && zc.curve.f[zc.curve.f.length - 1]! > 18000);
    assert.deepEqual(checkImpedance(driver, zc.curve), []);
  }
  // No path of the colour in the box: null, and the caller follows the pixels.
  assert.equal(vectorCurve(page, { box, rgb: [255, 0, 0] }), null);
});

test("seedOn: a seed on a curve's own path, away from the others, brings that curve back", () => {
  const cs = curvesIn(page, { box, rgb: BLACK });
  for (const c of cs) {
    const seed = seedOn(c, cs.filter((o) => o !== c), box);
    const pts = vectorCurve(page, { box, rgb: BLACK, seed })!;
    const xs = pts.map((p) => p[0]);
    // What lies in the plot area: a curve that runs out through the chart's floor is read down to there.
    const cx = c.pts.filter(([x, y]) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]).map((p) => p[0]);
    assert.ok(Math.abs(Math.min(...xs) - Math.min(...cx)) < 3 && Math.abs(Math.max(...xs) - Math.max(...cx)) < 3, `w ${c.width} seed ${seed}: ${Math.min(...xs)}–${Math.max(...xs)} vs ${Math.min(...cx)}–${Math.max(...cx)}`);
  }
});

test("vectorCharts: the plot area and its gridlines from the grid's own lines", () => {
  const charts = vectorCharts(page);
  assert.equal(charts.length, 1);
  assert.deepEqual([charts[0]!.x0, charts[0]!.x1, charts[0]!.y0, charts[0]!.y1], [100, 800, 50, 400]);
  assert.deepEqual(charts[0]!.h, [50, 137.5, 225, 312.5, 400]);
  assert.deepEqual(charts[0]!.v, [100, 333, 566, 800]);
});

test("strokesOf: stroked paths in page pixels with their width, colour and dash; filled paths left out", () => {
  const OPS = { save: 1, restore: 2, transform: 3, setLineWidth: 4, setDash: 5, setStrokeRGBColor: 6, setStrokeColor: 7, setGState: 8, constructPath: 9, stroke: 20, closeStroke: 21, fill: 22, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75 };
  const ops = {
    fnArray: [OPS.save, OPS.transform, OPS.setLineWidth, OPS.setStrokeRGBColor, OPS.constructPath, OPS.setDash, OPS.constructPath, OPS.restore, OPS.constructPath, OPS.constructPath],
    argsArray: [[], [2, 0, 0, 2, 10, 0], [1.5], ["#ff0000"], [OPS.stroke, [new Float32Array([0, 0, 0, 1, 5, 5, 1, 10, 0])], null], [[3, 2], 0], [OPS.stroke, [new Float32Array([0, 0, 0, 1, 1, 1])], null], [], [OPS.fill, [new Float32Array([0, 0, 0, 1, 9, 9])], null], [OPS.stroke, [new Float32Array([0, 1, 1, 1, 2, 3])], null]],
  };
  // The viewport flips y (PDF's origin is bottom-left): a 100-high page at scale 1.
  const st = strokesOf(ops, [1, 0, 0, -1, 0, 100], OPS);
  assert.equal(st.length, 3);
  assert.deepEqual(st[0], { pts: [[10, 100], [20, 90], [30, 100]], width: 3, rgb: [255, 0, 0], dashed: false });
  assert.equal(st[1]!.dashed, true);
  // After restore: the default width, black, solid, and no transform.
  assert.deepEqual(st[2], { pts: [[1, 99], [2, 97]], width: 1, rgb: [0, 0, 0], dashed: false });
});

test("sameCurve / keepStored: a retrace that only moved by render noise keeps the stored curve; a real change replaces it", () => {
  const f = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  const a = packCurve({ f, v: f.map((x) => spl(x)) }, "spl");
  const noisy = packCurve({ f, v: f.map((x, i) => spl(x) + (i % 2 ? 0.1 : -0.1)) }, "spl");
  const moved = packCurve({ f, v: f.map((x) => spl(x) + 1.5) }, "spl");
  const shorter = packCurve({ f: f.slice(0, 120), v: f.slice(0, 120).map((x) => spl(x)) }, "spl");
  assert.equal(sameCurve(a, noisy), true);
  assert.equal(sameCurve(a, moved), false);
  assert.equal(sameCurve(a, shorter), false);
  const old: TracedCurves = { url: "https://example.com/t18.pdf", page: 1, retrieved: "2026-12-05", frd: a };
  assert.equal(keepStored(old, { ...old, retrieved: "2026-12-08", frd: noisy }).frd, a);
  // A pixel trace that differs without reaching further doesn't replace the stored curve; one read
  // from the PDF's own path does, and so does a pixel trace that gets further along the curve.
  assert.equal(keepStored(old, { ...old, frd: moved }).frd, a);
  assert.equal(keepStored(old, { ...old, frd: moved }, { frd: true }).frd, moved);
  assert.equal(keepStored({ ...old, frd: shorter }, { ...old, frd: a }).frd, a);
  // Read from another document (the maker's chart picture in place of its PDF): the new curve stands; noise against it still doesn't.
  assert.equal(keepStored(old, { ...old, url: "https://example.com/t18", frd: moved }).frd, moved);
  assert.equal(keepStored(old, { ...old, url: "https://example.com/t18", frd: noisy }).frd, a);
  assert.equal(reachesFurther(shorter, a), true);
  assert.equal(reachesFurther(a, shorter), false);
});

test("settle: a good stored curve survives a retrace that missed it; a stored impedance that stops on the peak goes", () => {
  const f = Array.from({ length: 300 }, (_, i) => 10 * 2000 ** (i / 299));
  const zFull = packCurve({ f, v: f.map(z) }, "impedance");
  const cut = f.filter((x) => x <= 34);
  const zCut = packCurve({ f: cut, v: cut.map(z) }, "impedance");
  const rf = f.filter((x) => x >= 20);
  const frd = packCurve({ f: rf, v: rf.map((x) => spl(x)) }, "spl");
  const base = { url: "https://example.com/t18.pdf", page: 1, retrieved: "2026-12-05" };
  // The gate itself: the cut-off curve fails, the whole one passes.
  assert.ok(checkImpedance(driver, unpackCurve(zCut).curve).some((m) => m.startsWith("stops at")));
  assert.deepEqual(checkImpedance(driver, unpackCurve(zFull).curve), []);
  // The retrace got only the impedance: the stored response stays.
  const kept = settle(driver, { ...base, frd, ref: "2.83V/1m" }, { ...base, zma: zFull })!;
  assert.equal(kept.frd, frd);
  assert.equal(kept.zma, zFull);
  assert.equal(kept.ref, "2.83V/1m");
  // The retrace got nothing: the good response stays, the cut-off impedance goes.
  const left = settle(driver, { ...base, frd, zma: zCut }, null)!;
  assert.equal(left.frd, frd);
  assert.equal(left.zma, undefined);
  // Only a cut-off impedance stored and nothing retraced: no curve is left.
  assert.equal(settle(driver, { ...base, zma: zCut }, null), null);
  // Nothing wrong and nothing new: unchanged, key for key.
  const fine: TracedCurves = { ...base, frd, zma: zFull };
  assert.deepEqual(JSON.stringify(settle(driver, fine, null)), JSON.stringify(fine));
});

test("fetch-sheets: a datasheet linked by its label, and a maker's chart picture", () => {
  const html = `<a href="/shop/ptt4/document/690">PTT4.0M04 - 3D Drawing</a> <a href="/shop/ptt4/document/691"><span>PTT4.0M04 - Data Sheet (v1.00).pdf</span></a>
    <a href="https://www.rcf.it/x?p_p_resource_id=downloadProductFileEntry&amp;productCode=STP0091">SPECSHEET - ENG</a> <a href="/files/a.pdf">Data sheet</a> <a href="/about">About</a>
    <a href="/shop/category/transducers-91">Product Catalog &amp; Data Sheets</a>`;
  assert.deepEqual(labelledSheets(html, "https://maker.example/shop/ptt4"), ["https://maker.example/shop/ptt4/document/691", "https://www.rcf.it/x?p_p_resource_id=downloadProductFileEntry&productCode=STP0091"]);
  const block = (label: string, file: string) => `<div class="product-detail-spec-col Graph2"> <h2>${label}</h2> <img src="https://celestion.com/wp-content/uploads/2019/09/${file}" alt="${label}"/>`;
  const one = `<img src="https://celestion.com/wp-content/uploads/2019/10/BN12-front-768x767.png"> ${block("8Ω Frequency Response", "T5619-BN12-300S-copy.jpg")}`;
  assert.equal(chartImage("celestion", one, "https://celestion.com/product/bn12-300s-8/", 8), "https://celestion.com/wp-content/uploads/2019/09/T5619-BN12-300S-copy.jpg");
  const two = block("8Ω Frequency Response", "a8.jpg") + block("16Ω Frequency Response", "a16.jpg");
  assert.equal(chartImage("celestion", two, "https://celestion.com/product/x/", 16), "https://celestion.com/wp-content/uploads/2019/09/a16.jpg");
  // Charts for other impedances only: none of them is this driver's.
  assert.equal(chartImage("celestion", two, "https://celestion.com/product/x/", 4), null);
  assert.equal(chartImage("celestion", block("Frequency Response", "c.jpg"), "https://celestion.com/product/x/", 4), "https://celestion.com/wp-content/uploads/2019/09/c.jpg");
  assert.equal(chartImage("seas", one, "https://celestion.com/product/x/", 8), null);
});

test("corrections: a value the maker's page states plainly wrong is put right after an import, and the notes it caused go", async () => {
  const { applyCorrection, CORRECTIONS } = await import("../src/corrections.ts");
  const { keepExisting } = await import("../src/dayton.ts");
  const fresh = {
    brand: "Sica",
    model: "10 D 1.5 CS",
    ts: { fs: 682, qms: 12.27, qes: 1.23, vas_l: 37.5, re: 5, sd_cm2: 330.1 } as Driver["ts"],
    notes: "Coaxial driver; values are for the woofer section. Published Mms 22.6 g disagrees with Fs, Vas and Sd, so it's left out (the app derives it). Published Bl 6.26 T·m disagrees with Fs, Mms, Re and Qes, so it's left out (the app derives it).",
  };
  assert.equal(applyCorrection(fresh), true);
  assert.deepEqual([fresh.ts.fs, fresh.ts.mms_g, fresh.ts.bl], [68, 22.6, 6.26]);
  assert.ok(fresh.notes.startsWith("Coaxial driver; values are for the woofer section. Fs: sica.it lists 682 Hz"), fresh.notes);
  // Already right: nothing changes, so a re-import settles.
  assert.equal(applyCorrection(fresh), false);
  // An entry without a correction is left alone, and the importers' shared step applies one.
  const other = { brand: "Sica", model: "10 X", ts: { ...driver.ts }, notes: "n" };
  assert.equal(applyCorrection(other), false);
  const again = { ...driver, brand: "Dayton Audio", model: "CE28N-4", ts: { ...driver.ts, le_mh: 6 } };
  keepExisting(again, {});
  assert.equal(again.ts.le_mh, 0.06);
  // With the corrected values the published set is consistent: Mms from Fs, Vas and Sd.
  const c = CORRECTIONS["Sica/10 D 1.5 CS"]!.ts;
  const cms = 0.0375 / (1.184 * 345 ** 2 * 0.03301 ** 2);
  assert.ok(Math.abs(1 / ((2 * Math.PI * c.fs!) ** 2 * cms) / (c.mms_g! / 1000) - 1) < 0.05);
});

test("upper: the on-axis response drawn in one colour with an off-axis curve and the impedance is the upper curve, read up to where it meets the impedance", async () => {
  const { traceDriver } = await import("../src/traces.ts");
  const W = 900, H = 450;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const RED = [204, 34, 34] as const;
  const put = (x: number, y: number) => {
    const i = (Math.round(y) * W + Math.round(x)) * 4;
    data[i] = RED[0];
    data[i + 1] = RED[1];
    data[i + 2] = RED[2];
  };
  // On-axis: flat, then a steep roll-off from 6 kHz. Off-axis: leaves it at 1 kHz and runs 8 dB lower.
  const on = (f: number) => level - 10 * Math.log10(1 + (55 / f) ** 4) - (f > 6000 ? 60 * Math.log10(f / 6000) : 0);
  const off = (f: number) => on(f) - (f > 1000 ? Math.min(8, 16 * Math.log10(f / 1000)) : 0);
  const line = (fn: (f: number) => number, ya: Axis) => {
    let prev: number | null = null;
    for (let px = 100; px <= 800; px++) {
      const f = fx.v1 * (fx.v2 / fx.v1) ** ((px - fx.p1) / (fx.p2 - fx.p1));
      const py = Math.min(399, Math.max(51, toPixel(ya, fn(f))));
      // Drawn joined up, as a chart's line is: a steep stretch fills the rows between.
      for (let y = Math.min(prev ?? py, py); y <= Math.max(prev ?? py, py); y++) put(px, y);
      prev = py;
    }
  };
  // The off-axis curve is drawn first and the seed sits on it: the pixel trace follows the lower branch.
  line(off, splY);
  line(on, splY);
  line(z, zY);
  const img: Pixels = { width: W, height: H, data };
  const seedF = 3000;
  const r = {
    url: "https://example.com/c.jpg",
    page: 1,
    retrieved: "2026-12-08",
    spl: { box, x: fx, y: splY, rgb: RED, tol: 0.3, upper: true, seed: [Math.round(toPixel(fx, seedF)), Math.round(toPixel(splY, off(seedF)))] as [number, number] },
    impedance: { box, x: fx, y: zY, rgb: RED, tol: 0.3, seed: [Math.round(toPixel(fx, 400)), Math.round(toPixel(zY, z(400)))] as [number, number] },
  };
  const { traced, problems } = traceDriver(driver, r, img);
  assert.ok(traced?.frd, problems.join("; "));
  const c = unpackCurve(traced.frd).curve;
  const at = (f: number) => c.v[c.f.findIndex((x) => x >= f)]!;
  // On the on-axis curve where the two are 8 dB apart, not on the branch the seed was on.
  for (const f of [2000, 3000, 5000]) assert.ok(Math.abs(at(f) - on(f)) < 0.6, `${f} Hz: ${at(f)} vs ${on(f)} (off-axis ${off(f)})`);
  // It stops where the roll-off comes down onto the impedance curve; the impedance is read to there too, and not up the response.
  const top = c.f[c.f.length - 1]!;
  assert.ok(top > 6000 && top < 16000, `ends at ${top}`);
  if (traced.zma) {
    const zc = unpackCurve(traced.zma).curve;
    assert.ok(zc.f[zc.f.length - 1]! <= top * 1.05);
    assert.ok(Math.max(...zc.v.filter((_, i) => zc.f[i]! > 2000)) < 1.3 * z(top));
  }
});

test("pixel trace: an impedance line lying between two pixel rows is followed to the chart's end, and a dark blue one doesn't run on along a grey gridline", async () => {
  const { tracePixels } = await import("../src/traces.ts");
  const W = 900, H = 450;
  const chart = (ink: readonly [number, number, number], draw: (put: (x: number, y: number, c: readonly number[]) => void) => void): Pixels => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const put = (x: number, y: number, c: readonly number[]) => data.set([c[0]!, c[1]!, c[2]!, 255], (y * W + x) * 4);
    // Gridlines above and below the curve, drawn first.
    for (let x = 100; x <= 800; x++) for (const y of [285, 320]) put(x, y, [135, 135, 135]);
    draw((x, y, c = ink) => put(x, y, c));
    return { width: W, height: H, data };
  };
  // Pure blue: full ink for a third of the chart, then half paper in each of two rows.
  const BLUE = [0, 0, 255] as [number, number, number];
  const half = chart(BLUE, (put) => {
    for (let x = 100; x <= 330; x++) put(x, 300, BLUE);
    for (let x = 331; x <= 800; x++) for (const y of [300, 301]) put(x, y, [127, 127, 255]);
  });
  const far = tracePixels(half, { box, x: fx, y: zY, rgb: BLUE, seed: [150, 300] }, "impedance");
  assert.ok(Math.max(...far.map((p) => p[0])) >= 790, `ends at ${Math.max(...far.map((p) => p[0]))}`);
  assert.ok(far.every((p) => p[1] >= 299.5 && p[1] <= 301.5));
  // The same line as a response isn't forced on: only an impedance has to span its chart.
  assert.ok(Math.max(...tracePixels(half, { box, x: fx, y: splY, rgb: BLUE, seed: [150, 300] }, "spl").map((p) => p[0])) < 400);
  // Dark blue, ending part-way: the grey gridline 15 px above is nearer its colour than half-covered blue would be.
  const NAVY = [21, 22, 190] as [number, number, number];
  const ends = chart(NAVY, (put) => {
    for (let x = 100; x <= 500; x++) put(x, 300, NAVY);
  });
  const stop = tracePixels(ends, { box, x: fx, y: zY, rgb: NAVY, seed: [150, 300] }, "impedance");
  assert.ok(stop.length > 300 && Math.max(...stop.map((p) => p[0])) <= 505, `ends at ${Math.max(...stop.map((p) => p[0]))}`);
  assert.ok(stop.every((p) => Math.abs(p[1] - 300) <= 1));
});
