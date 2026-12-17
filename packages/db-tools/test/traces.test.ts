import { test } from "node:test";
import assert from "node:assert/strict";
import { unpackCurve } from "../../engine/src/curveCodec.ts";
import { toPixel, type Axis, type Pixels } from "../../engine/src/trace.ts";
import { validateDriver, type Driver } from "../../schema/src/index.ts";
import { parsePpm, resolveRecipe, traceDriver, withHistory, type DriverRecipe, type RecipeFile } from "../src/traces.ts";
import { checkTraced, expectedLevel, holes } from "../src/tracedChecks.ts";
import { tracedHash } from "../src/tracedHash.ts";
import { buildCurves, buildIndex, buildShards } from "../src/bundleData.ts";
import type { LoadResult } from "../src/load.ts";

// A 6.5" mid-bass like the SB17NRX2C35-8.
const driver: Driver = {
  brand: "Test",
  model: "T17",
  type: "midbass",
  nominal_ohms: 8,
  size_in: 6.5,
  ts: { fs: 36.5, qms: 4.55, qes: 0.47, vas_l: 27, re: 5.7, le_mh: 0.15, sd_cm2: 118, bl: 6.25, mms_g: 13.9, xmax_mm: 5.5, pe_w: 50 },
  sources: [{ kind: "datasheet", url: "https://example.com/t17.pdf", retrieved: "2026-12-05" }],
  status: "verified",
};

const level = expectedLevel(driver, "2.83V/1m")!;
const spl = (f: number, deg = 0) => level - 10 * Math.log10(1 + (60 / f) ** 4) - (deg / 30) ** 2 * 2 * (f / 2000) ** 1.5 * (f > 300 ? 1 : 0);
const z = (f: number) => {
  const { re, fs, qms, qes } = driver.ts;
  const res = (re * qms) / qes!;
  const x = qms * (f / fs - fs / f);
  const zr = re + res / (1 + x * x);
  const zi = (-res * x) / (1 + x * x) + 2 * Math.PI * f * 0.00015;
  return Math.hypot(zr, zi);
};

// Two charts on one white page: response (top) and impedance (bottom), both 20 Hz–20 kHz.
const W = 900;
const H = 700;
const fx: Axis = { p1: 100, v1: 20, p2: 800, v2: 20000, log: true };
const splY: Axis = { p1: 300, v1: 50, p2: 50, v2: 100, log: false };
const zY: Axis = { p1: 650, v1: 1, p2: 400, v2: 100, log: true };
const RED = [220, 30, 30] as const;
const BLUE = [30, 60, 220] as const;
const ORANGE = [240, 150, 20] as const;

function page(opts: { yShift?: number } = {}): Pixels {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x: number, y: number, c: readonly number[]) => {
    const i = (Math.round(y) * W + Math.round(x)) * 4;
    data[i] = c[0]!;
    data[i + 1] = c[1]!;
    data[i + 2] = c[2]!;
  };
  // Light grid.
  for (let x = 100; x <= 800; x += 70) for (let y = 50; y <= 650; y++) put(x, y, [220, 220, 220]);
  const draw = (fn: (f: number) => number, ya: Axis, c: readonly number[]) => {
    for (let px = 100; px <= 800; px++) {
      const f = fx.v1 * (fx.v2 / fx.v1) ** ((px - fx.p1) / (fx.p2 - fx.p1));
      const py = toPixel(ya, fn(f)) + (opts.yShift ?? 0);
      for (let t = -1; t <= 1; t++) put(px, py + t, c);
    }
  };
  draw((f) => spl(f), splY, RED);
  draw((f) => spl(f, 60), splY, ORANGE);
  draw(z, zY, BLUE);
  return { width: W, height: H, data };
}

const recipe: DriverRecipe = {
  url: "https://example.com/t17.pdf",
  page: 1,
  retrieved: "2026-12-05",
  ref: "2.83V/1m",
  measured_on: "iec-baffle",
  spl: { box: [100, 50, 800, 300], x: fx, y: splY, rgb: RED },
  impedance: { box: [100, 400, 800, 650], x: fx, y: zY, rgb: BLUE },
  off: [{ deg: 60, plane: "hor", rgb: ORANGE }],
};

const resolved = resolveRecipe({ source: "t", templates: {}, drivers: { t17: recipe } }, "t17");

test("traces response, impedance and off-axis from a page, close to what was drawn", () => {
  const { traced, problems } = traceDriver(driver, resolved, page());
  assert.deepEqual(problems, []);
  assert.ok(traced?.frd && traced.zma && traced.off?.length === 1);
  const r = unpackCurve(traced.frd).curve;
  const at = (c: { f: number[]; v: number[] }, f: number) => c.v[c.f.findIndex((x) => x >= f)]!;
  for (const f of [100, 1000, 5000]) assert.ok(Math.abs(at(r, f) - spl(f)) < 0.5, `${f} Hz: ${at(r, f)} vs ${spl(f)}`);
  const zc = unpackCurve(traced.zma).curve;
  for (const f of [36.5, 500]) assert.ok(Math.abs(at(zc, f) / z(f) - 1) < 0.05, `${f} Hz: ${at(zc, f)} vs ${z(f)}`);
  assert.equal(traced.off![0]!.deg, 60);
  assert.deepEqual(checkTraced(driver, traced), []);
  // What it writes validates.
  assert.deepEqual(validateDriver({ ...driver, traced }), []);
});

test("a wrong axis fails the gate and nothing is stored", () => {
  // The curves drawn 10 dB high on the response chart (40 px) and ×1.6 on the impedance chart.
  const { traced, problems } = traceDriver(driver, resolved, page({ yShift: -50 }));
  assert.equal(traced, null);
  assert.ok(problems.some((p) => p.startsWith("frd: passband")), problems.join("\n"));
  assert.ok(problems.some((p) => p.startsWith("zma:")), problems.join("\n"));
});

test("templates fill in a driver's recipe; off-axis curves inherit the response chart", () => {
  const file: RecipeFile = { source: "t", templates: { a: { page: 2, dpi: 200, spl: recipe.spl, off: recipe.off } }, drivers: { x: { template: "a", url: "u", spl: { rgb: BLUE } } } };
  const r = resolveRecipe(file, "x");
  assert.equal(r.page, 2);
  assert.deepEqual(r.spl?.box, recipe.spl!.box);
  assert.deepEqual(r.spl?.rgb, BLUE);
  assert.deepEqual(r.off?.[0]?.box, recipe.spl!.box);
  assert.deepEqual(r.off?.[0]?.rgb, ORANGE);
});

test("a retrace keeps the old curves under their hash; the same curves change nothing", () => {
  const a = traceDriver(driver, resolved, page()).traced!;
  assert.deepEqual(withHistory(a, a), a);
  const b = { ...a, zma: undefined, frd: a.frd };
  delete b.zma;
  const next = withHistory(a, b);
  assert.equal(next.previous?.[0]?.hash, tracedHash(a));
  assert.equal(next.previous?.[0]?.zma, a.zma);
  // Retracing back to the first curves doesn't add it twice.
  assert.equal(withHistory(next, { ...a }).previous?.length, 2);
});

test("the bundle splits curves into files by hash, old versions included", () => {
  const traced = traceDriver(driver, resolved, page()).traced!;
  const old = { hash: "0123456789ab", zma: traced.zma! };
  const db = { drivers: [{ id: "test/t17", data: { ...driver, traced: { ...traced, previous: [old] } }, flags: [] }], passiveRadiators: [], brands: new Map([["test", { name: "Test" }]]), errors: [], warnings: [] } as unknown as LoadResult;
  const files = buildCurves(db);
  const hash = tracedHash(traced);
  assert.deepEqual([...files.keys()].sort(), [`curves/test/t17.0123456789ab.json`, `curves/test/t17.${hash}.json`].sort());
  assert.equal(files.get(`curves/test/t17.${hash}.json`)!.frd, traced.frd);
  assert.equal(files.get(`curves/test/t17.0123456789ab.json`)!.frd, undefined);
  const row = buildIndex(db, "t").drivers[0]!;
  assert.deepEqual(row.curves, { hash, has: ["frd", "zma", "off"] });
  const shard = buildShards(db).get("test")!.drivers["test/t17"] as Driver & { traced: Record<string, unknown> };
  assert.equal(shard.traced.frd, undefined);
  assert.equal(shard.traced.hash, hash);
});

test("schema: traced needs packed curves of the right kind", () => {
  const base = { url: "https://example.com/a.pdf", page: 1, retrieved: "2026-12-05" };
  assert.ok(validateDriver({ ...driver, traced: { ...base, frd: "y0.1.AA" } }).some((e) => e.startsWith("traced.frd")));
  assert.ok(validateDriver({ ...driver, traced: base }).some((e) => e === "traced: needs frd, zma or both"));
  assert.ok(validateDriver({ ...driver, traced: { ...base, zma: "y0.1.AA", off: [{ deg: 30, plane: "hor", frd: "g0.1.AA" }] } }).some((e) => e === "traced.off: needs the on-axis frd too"));
});

test("holes: gaps wider than a third of an octave, ends included", () => {
  assert.deepEqual(holes({ f: [100, 120, 300, 15000], v: [0, 0, 0, 0] }, 100, 15000).length, 2);
});

test("parsePpm reads a P6 image", () => {
  const buf = Buffer.concat([Buffer.from("P6\n# c\n2 1\n255\n"), Buffer.from([1, 2, 3, 4, 5, 6])]);
  const img = parsePpm(buf);
  assert.equal(img.width, 2);
  assert.deepEqual(Array.from(img.data), [1, 2, 3, 255, 4, 5, 6, 255]);
});

test("rasterPage keeps a 1-px line of a pasted-in chart dark when the page is coarser than the image; withoutGrid takes out gridlines only", async () => {
  const { rasterPage, withoutGrid } = await import("../src/traces.ts");
  const W = 40, H = 40;
  const page = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
  // An 80 × 80 image drawn into 40 × 40 page pixels, with a 1-px black column at x = 21 (odd: a plain resample would skip it).
  const iw = 80, imgData = new Uint8ClampedArray(iw * iw * 4).fill(255);
  for (let y = 0; y < iw; y++) imgData.fill(0, (y * iw + 21) * 4, (y * iw + 21) * 4 + 3);
  const out = rasterPage(page, [{ width: iw, height: iw, data: imgData, box: [0, 0, 40, 40] }]);
  assert.equal(out.data[(20 * W + 10) * 4], 0);
  // A full-height column is a gridline: whited out; a short dark run (a curve) stays.
  (out.data as Uint8ClampedArray).fill(0, (5 * W + 30) * 4, (5 * W + 30) * 4 + 3);
  const clean = withoutGrid(out, [0, 0, 39, 39]);
  assert.equal(clean.data[(20 * W + 10) * 4], 255);
  assert.equal(clean.data[(5 * W + 30) * 4], 0);
});

test("flatRun flags a trace riding a gridline (dead flat on a round level), not a smoothed flat chart", async () => {
  const { flatRun } = await import("../src/tracedChecks.ts");
  const f = Array.from({ length: 200 }, (_, i) => 20 * 2 ** (i / 20));
  const ripple = { f, v: f.map((x) => 90 + 0.4 * Math.sin(Math.log2(x) * 7)) };
  assert.equal(flatRun(ripple), null);
  const onGrid = { f, v: f.map((x, i) => (x > 500 && x < 2000 ? 95 : ripple.v[i]!)) };
  assert.ok(flatRun(onGrid) && flatRun(onGrid)!.oct >= 1.9);
  const flatOff = { f, v: f.map((x, i) => (x > 500 && x < 2000 ? 87.3 : ripple.v[i]!)) };
  assert.equal(flatRun(flatOff), null);
});

test("a curve that can't be stored is a problem for that curve, not a crash that stops the brand", () => {
  // The impedance chart's x axis read 10 000× too high: the whole curve lies past
  // what a stored curve can hold, and storing it threw, which ended the brand's run in the weekly
  // workflow (7 Dec) with the rest of its drivers untraced and nothing in the report.
  const narrow = resolveRecipe({ source: "t", templates: {}, drivers: { t17: { ...recipe, impedance: { ...recipe.impedance!, x: { ...fx, v1: 200_000, v2: 200_000_000 } } } } }, "t17");
  const { traced, problems } = traceDriver(driver, narrow, page());
  assert.ok(problems.some((p) => /^zma: .*octave/.test(p)), problems.join("\n"));
  assert.ok(traced?.frd, "the response is still kept");
  assert.equal(traced.zma, undefined);
});

test("gate: a response read a decade low is refused: it starts below 4 Hz, or stops short of 3 kHz on anything but a subwoofer", async () => {
  const { checkResponse } = await import("../src/tracedChecks.ts");
  const whole = Array.from({ length: 300 }, (_, i) => 20 * 1000 ** (i / 299));
  const curve = (f: number[]) => ({ f, v: f.map((x) => spl(x * (f === whole ? 1 : 10))) });
  assert.deepEqual(checkResponse(driver, curve(whole), "2.83V/1m", level), []);
  // The same chart with its labels read a decade low: 2 Hz – 2 kHz.
  const low = whole.map((x) => x / 10);
  assert.ok(checkResponse(driver, curve(low), "2.83V/1m", level, 2000).some((m) => /starts at 2\.0 Hz/.test(m)));
  // A trace that began later on the chart starts above 4 Hz and still stops at 2 kHz.
  const late = low.filter((x) => x >= 6);
  assert.ok(checkResponse(driver, curve(late), "2.83V/1m", level, 2000).some((m) => /stops at 2000 Hz/.test(m)));
  // A subwoofer's chart may stop there.
  assert.equal(checkResponse({ ...driver, type: "subwoofer" }, { f: whole.filter((x) => x <= 2000), v: whole.filter((x) => x <= 2000).map((x) => spl(x)) }, "2.83V/1m", level, 2000).some((m) => /stops at|starts at/.test(m)), false);
});

test("trimGridEnds: a run on a gridline's level at either end goes, wavering by a pixel or not; a response's own ends stay", async () => {
  const { trimGridEnds } = await import("../src/traces.ts");
  const f = Array.from({ length: 480 }, (_, i) => 20 * 1000 ** (i / 479));
  const real = { f, v: f.map((x) => spl(x)) };
  assert.equal(trimGridEnds(real).f.length, f.length);
  // The first fifth of an octave rides the 75 dB gridline, a tenth of a dB up and down; the last 0.9 octave the 65 dB one.
  const v = f.map((x, i) => (x < 23 ? 75 + (i % 2 ? 0.1 : -0.02) : x > 10700 ? 64.85 : spl(x)));
  const cut = trimGridEnds({ f, v });
  assert.ok(cut.f[0]! >= 22.5 && cut.f[0]! < 24, `starts at ${cut.f[0]}`);
  assert.ok(cut.f[cut.f.length - 1]! <= 10900, `ends at ${cut.f[cut.f.length - 1]}`);
  // A level that isn't a gridline's, however flat, is the curve's own.
  const off = { f, v: f.map((x) => (x < 30 ? 72.3 : spl(x))) };
  assert.equal(trimGridEnds(off).f.length, f.length);
});

test("gate: a response may read up to 4 dB under the stated sensitivity and 2 dB over it; against T/S alone, 3 dB either way", async () => {
  const { checkResponse } = await import("../src/tracedChecks.ts");
  const f = Array.from({ length: 300 }, (_, i) => 20 * 1000 ** (i / 299));
  const at = (shift: number) => ({ f, v: f.map((x) => spl(x) + shift) });
  const level = (shift: number, stated?: number) => checkResponse(driver, at(shift), "2.83V/1m", stated).filter((m) => m.startsWith("passband"));
  const here = at(0).v[f.findIndex((x) => x >= 600)]!;
  assert.deepEqual(level(-3.8, here), []);
  assert.deepEqual(level(1.8, here), []);
  assert.match(level(-4.4, here)[0]!, /the datasheet states .* \(more than 4 dB below it\)/);
  assert.match(level(2.4, here)[0]!, /\(more than 2 dB above it\)/);
  // No stated figure: the level T/S gives, 3 dB either way.
  assert.deepEqual(level(-2.8), []);
  assert.match(level(-3.6)[0]!, /T\/S gives .* \(more than 3 dB apart\)/);
});

test("off-axis gate: the on-axis level beside each point is looked up, not searched for through the whole curve", async () => {
  const { checkOffAxis, nearest } = await import("../src/tracedChecks.ts");
  // The stored grid: 96 points per octave, 20 Hz to 20 kHz.
  const f = Array.from({ length: 957 }, (_, i) => 20 * 2 ** (i / 96));
  const on = { f, v: f.map((x) => spl(x)) };
  const off = { f, v: f.map((x) => spl(x, 60)) };
  assert.deepEqual(checkOffAxis(on, off), []);
  assert.match(checkOffAxis(on, { f, v: f.map((x) => spl(x) + 3) })[0]!, /louder than on-axis above 2 kHz \(\d+ of \d+ points\)/);
  // Every traced curve is checked on each load of the database: the check reads the on-axis curve a
  // few times per point, not once per point per point (957 × ~700 points × 3 here).
  let reads = 0;
  const counted = new Proxy(on.f, { get: (t, k, r) => (typeof k === "string" && /^\d+$/.test(k) && reads++, Reflect.get(t, k, r)) });
  assert.deepEqual(checkOffAxis({ f: counted, v: on.v }, off), []);
  assert.ok(reads < 60 * f.length, `${reads} reads of a ${f.length}-point curve`);

  // The lookup is the scan it replaced: the nearest point within 1/12 octave, the later of two as near.
  const scan = (c: { f: number[]; v: number[] }, x: number) => {
    let best = NaN;
    let bd = 1 / 12;
    c.f.forEach((y, i) => {
      const d = Math.abs(Math.log2(y / x));
      if (d <= bd) (bd = d), (best = c.v[i]!);
    });
    return best;
  };
  const curves = [
    { f: [100, 200, 200, 400, 1000], v: [1, 2, 3, 4, 5] }, // a repeated frequency: the later point
    { f: [400, 100, 1000, 200], v: [1, 2, 3, 4] }, // not rising: scanned
    { f: [0, 100, 200], v: [1, 2, 3] },
    { f: [], v: [] },
    on,
  ];
  for (const c of curves) {
    const at = nearest(c);
    const asks = [0, -1, NaN, 1, 99, 100, 105, 141.42, 150, 200, 210, 283, 400, 423, 430, 999, 1000, 1059, 1060, 5000, 1e6, ...f.slice(0, 40).map((x) => x * 1.003)];
    for (const x of asks) assert.ok(Object.is(at(x), scan(c, x)), `${x} Hz in [${c.f.slice(0, 5)}…]: ${at(x)} vs ${scan(c, x)}`);
  }
});

test("#1669: two angles on one line fail the gate, on-axis or each other, and a trace keeps neither", async () => {
  const { checkOffAxis, sameLine, twinAngles } = await import("../src/tracedChecks.ts");
  const f = Array.from({ length: 957 }, (_, i) => 20 * 2 ** (i / 96));
  const line = (deg: number, shift = 0) => ({ f, v: f.map((x) => spl(x, deg) + shift) });
  // The tracer took the on-axis line for an angle (a render's 0.2 dB apart still is it).
  assert.match(checkOffAxis(line(0), line(0, 0.2))[0]!, /the same line as on-axis above 2 kHz/);
  // A real angle is its own line, also one that falls by only 1 dB.
  assert.deepEqual(checkOffAxis(line(0), line(60)), []);
  assert.equal(sameLine(line(0), line(0, -1)), false);
  // A curve with next to nothing above 2 kHz (a subwoofer's) can't tell: not refused.
  const low = (c: { f: number[]; v: number[] }) => ({ f: c.f.filter((x) => x < 2200), v: c.v.filter((_, i) => c.f[i]! < 2200) });
  assert.equal(sameLine(low(line(0)), low(line(0))), false);
  // Two angles: both are named, each with the other; planes are apart, where a round cone's angles do match.
  const hor = (deg: number, c = line(deg)) => ({ deg, plane: "hor" as const, c });
  assert.deepEqual(twinAngles([hor(30, line(60)), hor(60)]), [60, 30]);
  assert.deepEqual(twinAngles([hor(60), { deg: 60, plane: "ver", c: line(60) }]), [null, null]);
  // From the page: both recipes point at the orange line, so neither angle is stored; the rest is.
  const twice = resolveRecipe({ source: "t", templates: {}, drivers: { t17: { ...recipe, off: [{ deg: 30, plane: "hor", rgb: ORANGE }, { deg: 60, plane: "hor", rgb: ORANGE }] } } }, "t17");
  const { traced, problems } = traceDriver(driver, twice, page());
  assert.ok(traced?.frd && traced.zma);
  assert.equal(traced.off, undefined);
  assert.deepEqual(problems.map((p) => p.split(":")[0]), ["off 30° hor", "off 60° hor"]);
  // Stored curves are checked the same way (`validate:db`).
  const good = traceDriver(driver, resolved, page()).traced!;
  const stored = { ...good, off: [{ ...good.off![0]!, deg: 30 }, good.off![0]!] };
  assert.deepEqual(checkTraced(driver, stored).map((p) => p.curve), ["off 30° hor", "off 60° hor"]);
});
