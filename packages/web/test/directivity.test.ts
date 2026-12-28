import { test } from "node:test";
import assert from "node:assert/strict";
import { cabinetDirectivity, polarKey } from "@sbg/engine";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, canonical, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign } from "../src/state.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { cabinetDepthCm, directivityFrom, fieldJob, jobKey, beamwidth } from "../src/speakerDirectivity.ts";
import { fieldsFor, mergeParts, workerRanges } from "../src/directivityRun.ts";
import type { LoadedDriver } from "../src/library.ts";

const tweeter: LoadedDriver = { id: "sb-acoustics/sb26adc-c000-4", name: "SB Acoustics SB26ADC-C000-4", brand: "SB Acoustics", nominal_ohms: 4, ts: { fs: 680, qms: 2.7, qes: 1.88, re: 3.2, sd_cm2: 6.2, vas_l: 0.0086, mms_g: 0.38, bl: 1.6 }, xmax_mm: 0.6, pe_w: 120 };
const twoWay = () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, tweeter, "none", 1));
  assert.ok(typeof r !== "string");
  return r.state;
};

test("cabinet depth: as typed, else a box-shaped cabinet's own, else 30 cm", () => {
  const s = twoWay();
  const box = { ...s, baffle: { ...s.baffle, fromBox: true }, volume: { ...s.volume, shape: "box" as const, depth_cm: 28 } };
  assert.equal(cabinetDepthCm(box), 28);
  assert.equal(cabinetDepthCm({ ...box, baffle: { ...box.baffle, depth_cm: 35 } }), 35);
  assert.equal(cabinetDepthCm({ ...box, baffle: { ...box.baffle, fromBox: false } }), 28, "a box-shaped cabinet's own depth, whatever the baffle says");
  assert.equal(cabinetDepthCm({ ...box, volume: { ...box.volume, shape: "sphere" as const } }), 30);
});

test("directivity of a 2-way: on axis is the speaker sum; every direction and the spinorama are there", async () => {
  const s = canonical(twoWay());
  const r = simulateSpeaker(s, { file: () => null });
  assert.ok(r.sum && r.inputs.length === 2);
  const job = fieldJob(s, r)!;
  assert.equal(job.srcs.length, 2);
  assert.ok(job.cab.w > 0 && job.cab.h > 0 && job.cab.d > 0);
  const fields = await fieldsFor(job);
  const d = directivityFrom(r, job, fields);
  assert.equal(Object.keys(d.curves).length, 70);
  const k0 = r.f.findIndex((f) => f >= 20);
  d.f.forEach((_, k) => {
    const z = r.sum![k0 + k]!;
    assert.ok(Math.abs(d.curves[polarKey("hor", 0)]![k]! - 20 * Math.log10(Math.hypot(z.re, z.im))) < 1e-6, "0° is the System response");
  });
  assert.equal(d.spin.soundPower.length, d.f.length);
  // A dome on a cabinet: wide at 1 kHz, narrower by 15 kHz, quieter behind than in front at 10 kHz.
  assert.ok(beamwidth(d, "hor", 1000) >= beamwidth(d, "hor", 15000));
  const k = d.f.findIndex((f) => f >= 10000);
  assert.ok(d.curves[polarKey("hor", 180)]![k]! < d.curves[polarKey("hor", 0)]![k]! - 6);
});

test("#1978: an open baffle is worked out on its own board, each driver where Build cuts it, in a depth the diffraction can take", () => {
  const board = (patch: object) => {
    const s = twoWay();
    const ob = { ...newDesign("ob", []), id: "board", w_cm: 45, h_cm: 100, x_cm: 20, y_cm: 60, ...patch };
    const open = canonical(setWayXo({ ...s, designs: [ob] } as typeof s, 0, { inSpeaker: "board" }));
    return fieldJob(open, simulateSpeaker(open, { file: () => null }))!;
  };
  const flat = board({ frame: "flat" });
  assert.deepEqual(flat.cab, { w: 0.45, h: 1, d: 0.15 });
  assert.ok(Math.abs(flat.srcs[0]!.x - 0.2) < 1e-9 && Math.abs(flat.srcs[0]!.y - 0.6) < 1e-9, "the woofer at the board's own place, from the bottom");
  assert.ok(flat.srcs[1]!.y > flat.srcs[0]!.y && flat.srcs[1]!.y < 1 && Math.abs(flat.srcs[1]!.x - 0.225) < 1e-9, "the tweeter above it, centred");
  assert.equal(board({ frame: "h", depth_cm: 34 }).cab.d, 0.34, "a frame has its own depth");
  const box = canonical(twoWay());
  assert.notEqual(fieldJob(box, simulateSpeaker(box, { file: () => null }))!.cab.h, 1);
});

test("#1978: on an open baffle's board 0° is the System response, and up and down the drivers' distance is the board's", () => {
  const s0 = twoWay();
  const ob = { ...newDesign("ob", []), id: "board", w_cm: 45, h_cm: 100, x_cm: 22.5, y_cm: 40 };
  const s = canonical(setWayXo({ ...s0, designs: [ob] } as typeof s0, 0, { inSpeaker: "board" }));
  const r = simulateSpeaker(s, { file: () => null });
  // Two equal sources a long way off, with no diffraction: the sum is the drivers' distance alone.
  const flat = r.f.map(() => ({ re: 1, im: 0 }));
  const far = { ...r, listening: { ...r.listening, distance_m: 1000 }, inputs: r.inputs.map((x) => ({ ...x, input: { ...x.input, h: flat, includesTiming: true, drivers: x.input.drivers.map((d) => ({ ...d, offset_mm: 0 })) } })) };
  const job = fieldJob(s, far)!;
  const none = job.srcs.map(() => job.dirs.map(() => job.freqs.map(() => ({ re: 1, im: 0 }))));
  const d = directivityFrom(far, job, none);
  assert.ok(d.curves[polarKey("hor", 0)]!.every((v) => Math.abs(v - 20 * Math.log10(2)) < 1e-3));
  const apart = job.srcs[1]!.y - job.srcs[0]!.y;
  assert.ok(apart > 0.4, `${apart} m apart on the board`);
  const deg = 30;
  d.f.forEach((f, k) => {
    const want = Math.abs(2 * Math.cos((Math.PI * f * apart * Math.sin((deg * Math.PI) / 180)) / 343.2));
    if (f < 2000 && want > 0.2) assert.ok(Math.abs(10 ** (d.curves[polarKey("ver", deg)]![k]! / 20) - want) < 0.05, `${f} Hz`);
  });
  // The real one: 0° is the System response, paths and all.
  const real = fieldJob(s, r)!;
  const at0 = directivityFrom(r, real, none).curves[polarKey("hor", 0)]!;
  const k0 = r.f.findIndex((f) => f >= 20);
  at0.forEach((v, k) => assert.ok(Math.abs(v - 20 * Math.log10(Math.hypot(r.sum![k0 + k]!.re, r.sum![k0 + k]!.im))) < 1e-6));
});

test("#1978: an open baffle's job is kept when the listening point moves, and the curves follow the new point; pairs and muted ways too", () => {
  const s0 = twoWay();
  const ob = { ...newDesign("ob", []), id: "board", w_cm: 45, h_cm: 120, x_cm: 22.5, y_cm: 50 };
  const s = canonical(setWayXo({ ...s0, drivers: 2, designs: [ob] } as typeof s0, 0, { inSpeaker: "board" }));
  const at = (distance_m: number, y_cm: number, silent = new Set<string>()) => {
    const x = { ...s, speaker: { ...s.speaker, listening: { ...s.speaker.listening, distance_m, y_cm } } };
    const r = simulateSpeaker(x, { file: () => null, silent });
    return { r, job: fieldJob(x, r)! };
  };
  const a = at(2, 10);
  const b = at(0.7, 30);
  assert.equal(jobKey(a.job), jobKey(b.job), "nothing to work out again");
  const none = a.job.srcs.map(() => a.job.dirs.map(() => a.job.freqs.map(() => ({ re: 1, im: 0 }))));
  assert.equal(a.job.srcs.length, 3, "two woofers and a tweeter");
  // The largest difference, not deepEqual: naming what differs in two full sets of curves can run out of memory.
  const [kept, fresh] = [a.job, b.job].map((job) => directivityFrom(b.r, job, none).curves);
  assert.deepEqual(Object.keys(kept!), Object.keys(fresh!));
  const most = Math.max(...Object.entries(fresh!).map(([key, y]) => (kept![key]!.length === y.length ? y.reduce((m, v, k) => Math.max(m, Object.is(v, kept![key]![k]) ? 0 : Math.abs(v - kept![key]![k]!)), 0) : Infinity)));
  assert.equal(most, 0, `the curves differ by up to ${most} dB`);
  const muted = at(2, 10, new Set([s.speaker.ways[0]!.id]));
  for (const { r, job } of [a, muted]) {
    const k0 = r.f.findIndex((f) => f >= 20);
    directivityFrom(r, job, none).curves[polarKey("hor", 0)]!.forEach((v, k) => assert.ok(Math.abs(v - 20 * Math.log10(Math.hypot(r.sum![k0 + k]!.re, r.sum![k0 + k]!.im) + 1e-12)) < 1e-6));
  }
});

test("#1894: a tweeter known only by its files is a 1-inch dome in the charts, as in the tuner; a woofer and a tweeter with a cone area keep theirs", async () => {
  const { builtSpeaker } = await import("./tuneSpeakers.ts");
  const sp = await builtSpeaker("gf3-real-2way-sphere");
  const r = simulateSpeaker(sp.state, { file: sp.file });
  const area = (a: number) => Math.round(Math.PI * (a * 100) ** 2 * 10) / 10;
  assert.deepEqual(fieldJob(sp.state, r)!.srcs.map((x) => area(x.a)), [50, 7]);
  const s = canonical(twoWay());
  assert.equal(area(fieldJob(s, simulateSpeaker(s, { file: () => null }))!.srcs[1]!.a), 6.2);
});

test("a polar set: names read, planes asked where missing, duplicates block loading", async () => {
  const { polarRows, rowsReady } = await import("../src/polarImport.ts");
  const frd = (db: number) => Array.from({ length: 40 }, (_, i) => `${(200 * 1.15 ** i).toFixed(1)} ${db.toFixed(2)} 0`).join("\n");
  const { rows, skipped } = await polarRows(
    [
      { name: "tw hor 0.frd", text: frd(0) },
      { name: "tw_ver_-30.txt", text: frd(-1) },
      { name: "tw 40deg.frd", text: frd(-2) },
      { name: "tw.zma", text: "1 2 3" },
    ],
    null,
  );
  assert.deepEqual(rows.map((r) => [r.plane, r.deg]), [["hor", 0], ["ver", -30], [null, 40]]);
  assert.equal(skipped.length, 1);
  assert.deepEqual(rowsReady(rows), { ok: false, missing: 1, duplicate: 0 });
  rows[2]!.plane = "hor";
  assert.equal(rowsReady(rows).ok, true);
  rows[2]!.deg = 0;
  assert.equal(rowsReady(rows).duplicate, 1);
});

test("the maker's angles take over the tweeter's directivity above the splice", async () => {
  const s0 = canonical(twoWay());
  const r = simulateSpeaker(s0, { file: () => null });
  const job = fieldJob(s0, r)!;
  const fields = await fieldsFor(job);
  const plain = directivityFrom(r, job, fields.map((x) => x.slice()));
  // A maker's set that beams hard (a big waveguide): −12 dB at 30°, −24 dB at 60°, above 2 kHz.
  const grid = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  const curve = (db: number) => ({ f: grid, v: grid.map((fq) => (fq > 2000 ? db : 0)) });
  const files: Record<string, { f: number[]; v: number[] }> = { a0000000000000aa: curve(0), a0000000000000bb: curve(-12), a0000000000000cc: curve(-24) };
  const { setWayXo, DEFAULT_SOURCE } = await import("../src/speaker.ts");
  const s = setWayXo(s0, 1, { source: { ...DEFAULT_SOURCE, offAxis: { kind: "maker", files: [{ id: "a0000000000000aa", plane: "hor", deg: 0 }, { id: "a0000000000000bb", plane: "hor", deg: 30 }, { id: "a0000000000000cc", plane: "hor", deg: 60 }], mirror: true, measuredOn: "half" } } });
  const d = directivityFrom(r, job, fields.map((x) => x.slice()), { s, file: (id) => files[id] ?? null });
  const k = d.f.findIndex((f) => f >= 8000);
  const drop = (x: typeof d, deg: number) => x.curves[polarKey("hor", deg)]![k]! - x.curves[polarKey("hor", 0)]![k]!;
  assert.ok(drop(d, 30) < drop(plain, 30) - 6, `30°: ${drop(d, 30).toFixed(1)} vs ${drop(plain, 30).toFixed(1)}`);
  assert.ok(Math.abs(d.curves[polarKey("hor", 0)]![k]! - plain.curves[polarKey("hor", 0)]![k]!) < 1e-6, "on axis unchanged");
});

test("#1326: directivityFrom leaves the fields it is given as they were (they're the worker cache's)", async () => {
  const s0 = canonical(twoWay());
  const r = simulateSpeaker(s0, { file: () => null });
  const job = fieldJob(s0, r)!;
  const fields = await fieldsFor(job);
  const before = fields.slice();
  const grid = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  const curve = (db: number) => ({ f: grid, v: grid.map((fq) => (fq > 2000 ? db : 0)) });
  const files: Record<string, { f: number[]; v: number[] }> = { a0000000000000aa: curve(0), a0000000000000bb: curve(-12) };
  const { setWayXo, DEFAULT_SOURCE } = await import("../src/speaker.ts");
  const s = setWayXo(s0, 1, { source: { ...DEFAULT_SOURCE, offAxis: { kind: "maker", files: [{ id: "a0000000000000aa", plane: "hor", deg: 0 }, { id: "a0000000000000bb", plane: "hor", deg: 30 }], mirror: true, measuredOn: "half" } } });
  const one = directivityFrom(r, job, fields, { s, file: (id) => files[id] ?? null });
  fields.forEach((x, i) => assert.equal(x, before[i], `entry ${i} replaced`));
  // The same fields again give the same answer (before, the blend was applied on top of itself).
  const two = directivityFrom(r, job, fields, { s, file: (id) => files[id] ?? null });
  assert.deepEqual(two.curves, one.curves);
  // And without files, the plain answer as before.
  assert.deepEqual(directivityFrom(r, job, fields).curves, directivityFrom(r, job, before.slice()).curves);
});

test("fields split across workers by frequency merge into the whole job", () => {
  const job = { cab: { w: 0.22, h: 0.38, d: 0.28 }, srcs: [{ x: 0.11, y: 0.12, a: 0.07 }], freqs: Array.from({ length: 30 }, (_, i) => 20 * 1000 ** (i / 29)), dirs: [[0, 0, 1], [0.5, 0, Math.sqrt(0.75)]] as [number, number, number][] };
  const whole = cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs);
  for (const n of [2, 3, 4]) {
    const ranges = workerRanges(n);
    assert.equal(ranges.length, n);
    const merged = mergeParts(job.freqs, ranges, ranges.map((range) => cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs, { range })));
    merged[0]!.forEach((row, i) => row.forEach((z, k) => assert.ok(Math.abs(z.re - whole[0]![i]![k]!.re) < 1e-9 && Math.abs(z.im - whole[0]![i]![k]!.im) < 1e-9, `${n} workers, ${job.freqs[k]} Hz`)));
  }
});

test("off-axis files carry their phase into the sum (as VituixCAD sums a polar set); without phase, minimum phase", async () => {
  const s0 = canonical(twoWay());
  const r = simulateSpeaker(s0, { file: () => null });
  const job = fieldJob(s0, r)!;
  const fields = await fieldsFor(job);
  const grid = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  // Same level at 0° and 30°; at 30° the file's phase is half a turn round from on axis.
  const flat = (ph: number | null) => ({ f: grid, v: grid.map(() => 0), ...(ph === null ? {} : { phase: grid.map(() => ph) }) });
  const run = async (on: number | null, off: number | null) => {
    const files: Record<string, { f: number[]; v: number[]; phase?: number[] }> = { a0000000000000aa: flat(on), a0000000000000bb: flat(off) };
    const { setWayXo, DEFAULT_SOURCE } = await import("../src/speaker.ts");
    const s = setWayXo(s0, 1, { source: { ...DEFAULT_SOURCE, offAxis: { kind: "polar", files: [{ id: "a0000000000000aa", plane: "hor", deg: 0 }, { id: "a0000000000000bb", plane: "hor", deg: 30 }], mirror: true, measuredOn: "speaker" } } });
    return directivityFrom(r, job, fields.map((x) => x.slice()), { s, file: (id) => files[id] ?? null });
  };
  const same = await run(0, 0);
  const turned = await run(0, 180);
  const none = await run(null, null);
  const at30 = (d: typeof same) => d.curves[polarKey("hor", 30)]!;
  // Where the woofer and dome overlap (the tweeter's own level is untouched), the half turn changes the sum a lot.
  let most = 0;
  same.f.forEach((fq, k) => {
    if (fq > 1000 && fq < 5000) most = Math.max(most, Math.abs(at30(turned)[k]! - at30(same)[k]!));
  });
  assert.ok(most > 3, `${most.toFixed(2)} dB`);
  // No phase in the files and equal levels: minimum phase gives no turn, the same as equal phases.
  same.f.forEach((_, k) => assert.ok(Math.abs(at30(none)[k]! - at30(same)[k]!) < 1e-6));
  assert.ok(Math.abs(turned.curves[polarKey("hor", 0)]![2000 % turned.f.length]! - same.curves[polarKey("hor", 0)]![2000 % same.f.length]!) < 1e-9, "on axis unchanged");
});
