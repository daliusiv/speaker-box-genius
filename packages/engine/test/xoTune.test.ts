import { test } from "node:test";
import assert from "node:assert/strict";
import { estimatedDcr, GOAL_WEIGHTS, isBsc, isZobel, ladder, matchedLevels, pistonSpread, roundE, simFrdGrid, snapCoil, stepCoil, stepE, sumWaysToward, tune, TUNE_LIMITS, tuneDirections, tuneGrid, tuneSteps, withoutPad, type Complex, type Part, type TuneInput, type TuneWay } from "../src/index.ts";

const f = simFrdGrid();
const flat = (v: number): Complex[] => f.map(() => ({ re: v, im: 0 }));
/** Textbook Linkwitz-Riley low-pass and high-pass at 2 kHz into 8 Ω, lossless coils. */
const HZ = 2000;
const w0 = 2 * Math.PI * HZ;
const LR = { LR2: [2, 0.5], LR4: [1.885618, 1.59099, 0.942809, 0.353553] };
const low = (g: number[]): Part[] => g.map((v, k) => (k % 2 === 0 ? { pos: "series", kind: "L", L: ((v * 8) / w0) * 1000, rL: 0 } : { pos: "shunt", kind: "C", C: (v / (8 * w0)) * 1e6 }));
const high = (g: number[]): Part[] => g.map((v, k) => (k % 2 === 0 ? { pos: "series", kind: "C", C: (1 / (v * 8 * w0)) * 1e6 } : { pos: "shunt", kind: "L", L: (8 / (v * w0)) * 1000, rL: 0 }));
const value = (p: Part) => (p.kind === "L" ? p.L! : p.C!);
const off = (net: Part[], by: number[]): Part[] => net.map((p, k) => (p.kind === "L" ? { ...p, L: p.L! * by[k % by.length]! } : { ...p, C: p.C! * by[k % by.length]! }));

const way = (o: Partial<TuneWay> = {}): TuneWay => ({
  source: flat(1), zBank: flat(8), drivers: [{ x_cm: 10, y_cm: 10, offset_mm: 0 }], share: 1, radius_m: 0.0001, band: [100, HZ / 1.5], zPass: 8, keepPolarity: true, highPass: null, ...o,
});
/**
 * Two ideal drivers in one spot: flat, 8 Ω at every frequency, the same in every direction. The bands their levels are
 * matched in mirror each other about the point, so the filters' own droop takes the same off both.
 */
function ideal(start: TuneInput["start"], o: Partial<TuneInput> = {}): TuneInput {
  return {
    f, ways: [way({ band: [HZ / 6, HZ / 1.5] }), way({ band: [HZ * 1.5, HZ * 6], keepPolarity: false, highPass: HZ })], start,
    crossings: [{ lower: 0, upper: 1, hz: HZ, octaves: 0.005 }],
    listening: { distance_m: 2, x_cm: 10, y_cm: 10 }, baffle_m: 0.2, range: [100, 15000], goal: "flat", minZ: 3.2, pad: true, rg: 0, ...o,
  };
}

for (const id of ["LR2", "LR4"] as const) {
  test(`ideal drivers: textbook ${id} values come back from a start up to 30 % off, whichever polarity it starts with`, () => {
    const g = LR[id];
    const a = low(g);
    const b = high(g);
    const by = [1.3, 0.75, 0.8, 1.25, 1.2];
    // LR2 sums flat with the tweeter inverted, LR4 with both ways normal.
    for (const invert of [false, true]) {
      const r = tune(ideal([{ network: off(a, by), invert: false }, { network: off(b, by.slice().reverse()), invert }], { exact: true }));
      assert.ok(r.improved);
      assert.deepEqual(r.invert, [false, id === "LR2"]);
      assert.ok(r.after.onAxis_pm < 0.02, `±${r.after.onAxis_pm.toFixed(3)} dB`);
      [a, b].forEach((net, i) => net.forEach((p, k) => {
        const got = value(withoutPad(r.networks[i]!)[k]!);
        // The sum is as flat with both filters a little up or down in frequency, and LR4's last parts barely move it.
        assert.ok(Math.abs(got / value(p) - 1) < (id === "LR2" ? 0.06 : 0.1), `way ${i} part ${k}: ${got.toFixed(3)}, textbook ${value(p).toFixed(3)}, ±${r.after.onAxis_pm.toFixed(3)} dB, levels ${r.levels_db}`);
      }));
    }
  });
}

/** A more real pair: a woofer with an inductive load that falls off at 3 kHz, a louder tweeter with a resonance at 800 Hz, 14 cm above it. */
function realish(o: Partial<TuneInput> = {}): TuneInput {
  const mul = (x: Complex, y: Complex) => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
  const inv = (x: Complex) => ({ re: x.re / (x.re ** 2 + x.im ** 2), im: -x.im / (x.re ** 2 + x.im ** 2) });
  const lp = f.map((q) => inv({ re: 1 - (q / 3000) ** 2, im: (q / 3000) * 1.2 }));
  const hp = f.map((q) => mul({ re: -((q / 800) ** 2), im: 0 }, inv({ re: 1 - (q / 800) ** 2, im: q / 800 })));
  const parts = (net: Part[]) => net.map((p) => (p.kind === "L" ? { ...p, rL: estimatedDcr(p.L!) } : p));
  return ideal([{ network: parts(low(LR.LR4)), invert: false }, { network: [...parts(high(LR.LR4)), { pos: "shunt", kind: "RC", R: 6.8, C: 2.2 }], invert: false }], {
    ways: [
      way({ source: lp, zBank: f.map((q) => ({ re: 6, im: 2 * Math.PI * q * 0.0004 })), zPass: 6.5, drivers: [{ x_cm: 10, y_cm: 24, offset_mm: 25 }], radius_m: 0.065 }),
      way({ source: hp.map((z) => ({ re: z.re * 2.5, im: z.im * 2.5 })), zBank: flat(6), zPass: 6, band: [HZ * 1.5, HZ * 6], radius_m: 0.0125, keepPolarity: false, highPass: HZ }),
    ],
    ...o,
  });
}

test("every goal scores better than the textbook parts on lossy, offset drivers, and each is judged by its own weights", () => {
  for (const goal of Object.keys(GOAL_WEIGHTS) as (keyof typeof GOAL_WEIGHTS)[]) {
    const r = tune(realish({ goal }));
    // Even off axis: with the tweeter's polarity right, these two spread as evenly on the textbook parts as they can.
    if (goal === "even") assert.ok(r.score[1] <= r.score[0] && r.invert[1], `${goal}: ${r.score.map((x) => x.toFixed(2)).join(" → ")}`);
    else assert.ok(r.improved && r.score[1] < 0.6 * r.score[0], `${goal}: ${r.score.map((x) => x.toFixed(2)).join(" → ")}`);
    assert.ok(r.after.onAxis_rms <= r.before.onAxis_rms, `${goal} on axis ${r.before.onAxis_rms.toFixed(2)} → ${r.after.onAxis_rms.toFixed(2)}`);
    // Not at the cost of one direction: no single one clearly worse than the textbook's worst.
    assert.ok(r.after.worst_rms < r.before.worst_rms + 0.3, `${goal} worst ${JSON.stringify(r.after.worst)} ${r.before.worst_rms.toFixed(2)} → ${r.after.worst_rms.toFixed(2)}`);
    assert.equal(r.after.spread_rms === null, goal !== "even");
  }
});

test("the textbook it has to beat has the polarities that sum flattest at matched levels, whichever it was handed: the same answer either way", () => {
  // A second build starts from the polarity the first one left (picked at other levels): a 5-way's came out with other parts.
  for (const goal of ["flat", "amp"] as const) {
    const [a, b] = [false, true].map((invert) => {
      const input = realish({ goal });
      return tune({ ...input, start: input.start.map((s, i) => (i ? { ...s, invert } : s)) });
    });
    assert.deepEqual(a!.before, b!.before);
    assert.deepEqual([a!.networks, a!.levels_db, a!.invert, a!.after], [b!.networks, b!.levels_db, b!.invert, b!.after]);
    // A way that keeps its polarity isn't turned to find it.
    const kept = realish({ goal });
    const held = tune({ ...kept, ways: kept.ways.map((w) => ({ ...w, keepPolarity: true })) });
    assert.deepEqual(held.invert, kept.start.map((s) => s.invert));
    assert.ok(held.before.onAxis_rms > a!.before.onAxis_rms);
  }
});

test("the same input gives the same parts, however far the steps are read between", () => {
  const a = tune(realish({ goal: "balanced" }));
  assert.deepEqual(tune(realish({ goal: "balanced" })), a);
});

test("stopped at any step there is a finished crossover, and it only ever gets better", () => {
  let last = Infinity;
  let n = 0;
  for (const { best, done } of tuneSteps(realish())) {
    assert.ok(done >= 0 && done <= 1);
    assert.ok(best, "always something to keep");
    assert.ok(best.score[1] <= last + 1e-9);
    last = best.score[1];
    if (n++ % 10 === 0) for (const p of best.networks.flat()) assert.ok(Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v)));
  }
  assert.ok(n > 20, `${n} steps`);
});

test("values are ones parts are sold in, each coil's DCR follows it, and nothing but the filter's own parts changes", () => {
  const input = realish();
  const r = tune(input);
  assert.ok(r.networks.some((n, i) => JSON.stringify(withoutPad(n)) !== JSON.stringify(input.start[i]!.network)));
  r.networks.forEach((net, i) => {
    const now = withoutPad(net);
    const was = input.start[i]!.network;
    assert.deepEqual(now.map((p) => [p.pos, p.kind]), was.map((p) => [p.pos, p.kind]));
    now.forEach((p, k) => {
      if (isZobel(p) || isBsc(p)) return assert.deepEqual(p, was[k]);
      if (p.kind === "C") assert.equal(p.C, roundE(p.C!, "E24"));
      if (p.kind === "L") {
        assert.equal(p.L, snapCoil(p.L!));
        assert.ok(Math.abs(p.rL! - estimatedDcr(p.L!)) < 0.02, `${p.L} mH, ${p.rL} Ω`);
      }
      const x = value(p) / value(was[k]!);
      assert.ok(x > 0.4 && x < 2.3, `×${x.toFixed(2)}`);
    });
  });
});

test("the levels are Match levels' own: matching again changes nothing; with the L-pad off they are trims", () => {
  for (const pad of [true, false]) {
    const input = realish({ pad });
    const r = tune(input);
    const again = matchedLevels(f, input.ways, r.networks.map((network) => ({ network })), (i) => input.ways[i]!.band, (i) => input.ways[i]!.zPass, pad)!;
    assert.deepEqual(again, r.networks.map((network, i) => ({ network, level_db: r.levels_db[i] })));
    assert.equal(r.networks.some((n) => withoutPad(n).length < n.length), pad);
    if (!pad) assert.ok(Math.min(...r.levels_db) < -2, `trims ${r.levels_db}`);
  }
});

test("the lowest impedance holds, and a higher one is kept to as well", () => {
  for (const minZ of [3.2, 5]) {
    const r = tune(realish({ minZ, goal: "flat" }));
    assert.ok(r.after.minZ >= Math.min(minZ, r.before.minZ) * 0.99, `${minZ} Ω asked, ${r.before.minZ.toFixed(2)} → ${r.after.minZ.toFixed(2)}`);
  }
  const [amp, other] = (["amp", "flat"] as const).map((goal) => tune(realish({ goal })));
  assert.ok(amp!.after.minEpdr >= amp!.before.minEpdr * 0.98 && amp!.after.minEpdr >= other!.after.minEpdr * 0.99, `EPDR ${amp!.before.minEpdr.toFixed(2)} → ${amp!.after.minEpdr.toFixed(2)}, flattest ${other!.after.minEpdr.toFixed(2)}`);
});

test("a way that keeps its polarity does; one without a response keeps its parts and the rest is still tuned", () => {
  const kept = realish();
  kept.ways[1]!.keepPolarity = true;
  kept.start[1]!.invert = true;
  assert.deepEqual(tune(kept).invert, [false, true]);

  const three = realish();
  const own: Part[] = [{ pos: "series", kind: "C", C: 3.33 }];
  three.ways.push(way({ source: null, zBank: null, highPass: 8000 }));
  three.start.push({ network: own, invert: false });
  const r = tune(three);
  assert.ok(r.improved);
  assert.deepEqual(r.networks[2], own);
  // Only one way left to work with: nothing to tune.
  const one = realish();
  one.ways[1]!.source = null;
  const n = tune(one);
  assert.equal(n.improved, false);
  assert.deepEqual(n.networks, one.start.map((s) => s.network));
});

test("a way next to one that can't be worked out keeps its parts and polarity, and the missing way's band isn't judged", () => {
  // Woofer to 400 Hz, mid to 3 kHz, tweeter with no response.
  const at = (hz: number) => 2 * Math.PI * hz;
  const lo = (hz: number, z: number): Part[] => [{ pos: "series", kind: "L", L: ((2 * z) / at(hz)) * 1000, rL: 0.2 }, { pos: "shunt", kind: "C", C: (0.5 / (z * at(hz))) * 1e6 }];
  const hi = (hz: number, z: number): Part[] => [{ pos: "series", kind: "C", C: (1 / (2 * z * at(hz))) * 1e6 }, { pos: "shunt", kind: "L", L: (z / (0.5 * at(hz))) * 1000, rL: 0.2 }];
  const lossy = f.map((q): Complex => ({ re: 6, im: 2 * Math.PI * q * 0.0003 }));
  const make = (o: { fixed?: boolean; skip?: [number, number][] }): TuneInput =>
    ideal([{ network: lo(400, 8), invert: false }, { network: [...hi(400, 8), ...lo(3000, 8)], invert: true }, { network: hi(3000, 8), invert: false }], {
      ways: [
        way({ zBank: lossy, band: [100, 400 / 1.5] }),
        way({ zBank: lossy, band: [400 * 1.5, 3000 / 1.5], keepPolarity: false, highPass: 400, ...(o.fixed ? { fixed: true } : {}) }),
        way({ source: null, band: [3000 * 1.5, 15000], keepPolarity: false, highPass: 3000 }),
      ],
      crossings: [{ lower: 0, upper: 1, hz: 400, octaves: 0.2 }, { lower: 1, upper: 2, hz: 3000, octaves: 0.2 }],
      ...(o.skip ? { skip: o.skip } : {}),
    });
  const input = make({ fixed: true, skip: [[3000 / 1.5, Infinity]] });
  const r = tune(input);
  // Match levels may still pad it: the filter's own parts are the textbook's.
  assert.deepEqual(withoutPad(r.networks[1]!), input.start[1]!.network);
  assert.deepEqual(r.networks[2], input.start[2]!.network);
  assert.equal(r.invert[1], true);
  // Judged without the hole the tweeter leaves: a few dB, not tens.
  assert.ok(r.before.onAxis_pm < 6 && r.after.onAxis_pm <= r.before.onAxis_pm, `±${r.before.onAxis_pm.toFixed(1)} → ±${r.after.onAxis_pm.toFixed(1)} dB`);
  // Judged with it, the hole is most of the figure.
  assert.ok(tune(make({})).before.onAxis_pm > 3 * r.before.onAxis_pm);
});

test("nothing better to find: the textbook parts stay as they are", () => {
  const a = low(LR.LR4);
  const b = high(LR.LR4);
  const r = tune(ideal([{ network: a, invert: false }, { network: b, invert: false }]));
  assert.equal(r.improved, false);
  assert.deepEqual(r.networks, [a, b]);
  assert.deepEqual(r.after, r.before);
});

test("the tuner's sum is the app's: on axis and in single directions within 0.001 dB of the ladder and sumWaysToward", () => {
  const input = realish({ rg: 0 });
  const r = tune(input);
  const h = input.ways.map((w, i) => w.source!.map((s, k) => {
    const t = ladder(r.networks[i]!, w.zBank![k]!, 2 * Math.PI * f[k]!).t;
    const g = 10 ** (r.levels_db[i]! / 20) * (r.invert[i] ? -1 : 1);
    return { re: (s.re * t.re - s.im * t.im) * g, im: (s.re * t.im + s.im * t.re) * g };
  }));
  const rmsAt = (plane: "hor" | "ver", deg: number) => {
    const a = (deg * Math.PI) / 180;
    const u: [number, number, number] = plane === "hor" ? [Math.sin(a), 0, Math.cos(a)] : [0, Math.sin(a), Math.cos(a)];
    const D = input.ways.map((w) => [f.map((q) => ({ re: pistonSpread((2 * Math.PI * q) / 343.2, w.radius_m, deg, 0.1), im: 0 }))]);
    const sum = sumWaysToward(f, input.ways.map((w, i) => ({ h: h[i]!, drivers: w.drivers })), input.listening, u, D).sum;
    const y = sum.flatMap((z, k) => (f[k]! >= 100 && f[k]! <= 15000 ? [20 * Math.log10(Math.hypot(z.re, z.im))] : []));
    const m = y.reduce((p, q) => p + q, 0) / y.length;
    return Math.sqrt(y.reduce((p, q) => p + (q - m) ** 2, 0) / y.length);
  };
  assert.ok(Math.abs(rmsAt("hor", 0) - r.after.onAxis_rms) < 1e-3, `${rmsAt("hor", 0)} vs ${r.after.onAxis_rms}`);
  assert.ok(Math.abs(rmsAt(r.after.worst.plane, r.after.worst.deg) - r.after.worst_rms) < 1e-3);
});

test("grids, directions and part steps", () => {
  const g = tuneGrid(f);
  assert.ok(f[g[0]!]! >= 20 && f[g.at(-1)!]! <= 20000);
  assert.ok(Math.abs(Math.log2(f[g[1]!]! / f[g[0]!]!) - 1 / 12) < 1e-9);
  assert.deepEqual(tuneDirections("flat")[0], { plane: "hor", deg: 0 });
  assert.equal(tuneDirections("even").length, 74);
  assert.equal(new Set(tuneDirections("even").map((d) => `${d.plane}${d.deg}`)).size, 74);
  assert.deepEqual([0.15, 0.29, 0.34, 0.96, 1.7, 7.9].map(snapCoil), [0.15, 0.27, 0.3, 1, 1.8, 8.2]);
  // Up and back down through every size.
  for (const [step, from, n] of [[(v: number, d: 1 | -1) => stepCoil(v, d), 0.1, 40], [(v: number, d: 1 | -1) => stepE(v, "E12", d), 1, 30], [(v: number, d: 1 | -1) => stepE(v, "E24", d), 1, 60], [(v: number, d: 1 | -1) => stepE(v, "E48", d), 1, 120]] as const) {
    let v: number = from;
    const up = [v];
    for (let k = 0; k < n; k++) {
      const next = step(v, 1);
      assert.ok(next > v, `${v} → ${next}`);
      v = next;
      up.push(v);
    }
    for (let k = n - 1; k >= 0; k--) assert.equal((v = step(v, -1)), up[k]);
  }
});

test("E48: 48 values a decade, each within 1 % of 10^(k/48), and rounding to the nearest", () => {
  let v = 1;
  for (let k = 1; k <= 48; k++) {
    v = stepE(v, "E48", 1);
    assert.ok(Math.abs(v / 10 ** (k / 48) - 1) < 0.01, `step ${k}: ${v}`);
  }
  assert.equal(v, 10);
  assert.deepEqual([1.02, 1.03, 17.4, 0.335, 9.8].map((x) => roundE(x, "E48")), [1, 1.05, 17.8, 0.332, 10]);
});

// "parts" mode: a crossover that is there, tuned as it is (#1920).
/** `realish` with these parts in it, as they are: levels as trims unless the networks hold pads. */
const parts = (networks: Part[][], o: Partial<TuneInput> = {}, levels: number[] = [], invert: boolean[] = [false, true]): TuneInput =>
  realish({ mode: "parts", start: networks.map((network, i) => ({ network, invert: invert[i]!, level_db: levels[i] ?? 0 })), ...o });
/** A tuned crossover to start from, and the same with every filter value moved up to 30 %. */
const TUNED = tune(realish({ goal: "balanced" }));
const by = [1.3, 0.77, 0.85, 1.2, 1.25];
const moved = (net: Part[]) => net.map((p, k) => (p.kind === "L" ? { ...p, L: p.L! * by[k % 5]! } : p.kind === "C" ? { ...p, C: p.C! * by[(k + 2) % 5]! } : p));
const MOVED = TUNED.networks.map(moved);
const free = (net: Part[]) => net.flatMap((p) => (["R", "L", "C"] as const).flatMap((k) => (p[k] ? [p[k]!] : [])));

test("parts as they are: a tuned crossover whose values were moved up to 30 % comes back to within 0.3 dB RMS", () => {
  // The crossing held as the app holds it, to 5 %: that far, the moved parts' own can be undone.
  const crossings = [{ lower: 0, upper: 1, hz: HZ, octaves: Math.log2(1.05) }];
  for (const goal of ["balanced", "flat"] as const) {
    const was = tune(realish({ goal, crossings }));
    const r = tune(parts(was.networks.map(moved), { goal, crossings }, was.levels_db, was.invert));
    assert.ok(r.improved && r.before.onAxis_rms > was.after.onAxis_rms + 1, `moved: ${r.before.onAxis_rms.toFixed(2)}`);
    assert.ok(r.after.onAxis_rms < was.after.onAxis_rms + 0.3 && r.after.window_rms < was.after.window_rms + 0.3, `${goal}: ${r.after.onAxis_rms.toFixed(2)} / ${r.after.window_rms.toFixed(2)}, was ${was.after.onAxis_rms.toFixed(2)} / ${was.after.window_rms.toFixed(2)}`);
  }
});

test("parts as they are: before is the crossover as it plays, its own levels, pads and polarity", () => {
  // The tweeter the wrong way round and 6 dB too quiet: a starting point would be judged without either.
  const nets = realish().start.map((s) => s.network);
  const wrong = parts(nets, { goal: "flat" }, [0, -14], [false, false]);
  const r = tune(wrong);
  const h = wrong.ways.map((w, i) => w.source!.map((s, k) => {
    const t = ladder(nets[i]!, w.zBank![k]!, 2 * Math.PI * f[k]!).t;
    const g = i ? 10 ** (-14 / 20) : 1;
    return { re: (s.re * t.re - s.im * t.im) * g, im: (s.re * t.im + s.im * t.re) * g };
  }));
  const y = sumWaysToward(f, wrong.ways.map((w, i) => ({ h: h[i]!, drivers: w.drivers })), wrong.listening, [0, 0, 1]).sum.flatMap((z, k) => (f[k]! >= 100 && f[k]! <= 15000 ? [20 * Math.log10(Math.hypot(z.re, z.im))] : []));
  assert.ok(Math.abs(r.before.onAxis_pm - (Math.max(...y) - Math.min(...y)) / 2) < 1e-3);
  // It lets the quiet tweeter up, and beats what was there.
  assert.ok(r.improved && r.levels_db[1]! > -14 + 3 && r.after.onAxis_rms < 0.5 * r.before.onAxis_rms, `${r.levels_db}, ${r.before.onAxis_rms.toFixed(2)} → ${r.after.onAxis_rms.toFixed(2)}`);
});

test("parts as they are: nothing better leaves them, their pads, trims and polarities to the last digit", () => {
  const nets: Part[][] = [low(LR.LR4), [...high(LR.LR4), { pos: "series", kind: "R", R: 0.001 }]];
  const start = nets.map((network, i) => ({ network, invert: false, level_db: i ? 0.004 : 0 }));
  const r = tune(ideal(start, { mode: "parts" }));
  assert.equal(r.improved, false);
  assert.deepEqual([r.networks, r.levels_db, r.invert], [nets, [0, 0.004], [false, false]]);
  assert.deepEqual(r.after, r.before);
  // All locked, or all off: nothing to move.
  for (const o of [{ lock: true }, { off: true }]) {
    const held = tune(parts(MOVED.map((n) => n.map((p) => ({ ...p, ...o })))));
    assert.equal(held.improved, false);
    assert.deepEqual(held.networks, MOVED.map((n) => n.map((p) => ({ ...p, ...o }))));
  }
});

test("parts as they are: a locked part keeps its values to the last digit, in either mode; the rest is tuned", () => {
  const locked = MOVED.map((n) => n.map((p, k) => (k === 1 ? { ...p, lock: true } : p)));
  const r = tune(parts(locked, { goal: "balanced" }, TUNED.levels_db, TUNED.invert));
  assert.ok(r.improved);
  locked.forEach((n, i) => assert.deepEqual(r.networks[i]![1], n[1]));
  const start = realish().start.map((s) => ({ ...s, network: s.network.map((p, k) => (k === 0 ? { ...p, lock: true } : p)) }));
  const t = tune(realish({ start }));
  assert.ok(t.improved);
  start.forEach((s, i) => assert.deepEqual(t.networks[i]![0], s.network[0]));
});

test("parts as they are: every value of every part is free, zeros stay, each lands on the series inside half to twice its start", () => {
  const start: Part[][] = [
    // A baffle step part (no capacitor), the filter, a notch across, a trap with no resistor.
    [{ pos: "series", kind: "RLCp", R: 4.31, L: 0.93, rL: 0.4, C: 0 }, ...MOVED[0]!.filter((p) => p.kind !== "R"), { pos: "shunt", kind: "RLC", R: 0, L: 0.211, rL: 0.3, C: 3.37 }],
    [{ pos: "series", kind: "RCp", R: 3.3, C: 1.13 }, ...MOVED[1]!],
  ];
  for (const series of ["E12", "E24", "E48"] as const) {
    const r = tune(parts(start, { goal: "flat", series }, TUNED.levels_db, TUNED.invert));
    assert.ok(r.improved, series);
    let changed = 0;
    r.networks.forEach((net, i) => {
      const now = withoutPad(net);
      const was = withoutPad(start[i]!);
      assert.deepEqual(now.map((p) => [p.pos, p.kind]), was.map((p) => [p.pos, p.kind]));
      now.forEach((p, k) => {
        for (const key of ["R", "L", "C"] as const) {
          const [a, b] = [was[k]![key], p[key]];
          if (!a) { assert.equal(b, a); continue; }
          assert.equal(b, key === "L" ? snapCoil(b!) : roundE(b!, series), `${series} ${p.kind} ${key} ${b}`);
          assert.ok(b! <= 2 * a * (1 + 1e-9) && b! >= (a / 2) * (1 - 1e-9), `${series} ${p.kind} ${key}: ${a} → ${b}`);
          if (p.kind !== "L" && p.kind !== "C" && Math.abs(b! / a - 1) > 0.15) changed++;
        }
      });
      // The L-pad's resistors too.
      for (const p of net) if (p.kind === "R") assert.equal(p.R, roundE(p.R!, series));
    });
    assert.ok(changed > 0, "a Zobel, shelf, notch or trap moved as well");
  }
});

test("parts as they are: an L-pad stays where it was among the parts, and is made again for the level", () => {
  // Saved before the pad went last: a trap after it.
  const trap: Part = { pos: "shunt", kind: "RLC", R: 8, L: 0.2, rL: 0.2, C: 2.2, lock: true };
  const start = [MOVED[0]!, [...withoutPad(MOVED[1]!).filter((p) => p.kind !== "RC"), { pos: "series", kind: "R", R: 2.2 }, { pos: "shunt", kind: "R", R: 6.8 }, trap] as Part[]];
  const input = parts(start, { goal: "flat" }, [0, 0], TUNED.invert);
  const r = tune(input);
  assert.ok(r.improved);
  assert.deepEqual(r.networks[1]!.map((p) => p.kind), start[1]!.map((p) => p.kind));
  assert.deepEqual(r.networks[1]!.at(-1), trap);
  const again = matchedLevels(f, input.ways, r.networks.map((network) => ({ network })), (i) => input.ways[i]!.band, (i) => input.ways[i]!.zPass)!;
  assert.deepEqual(again, r.networks.map((network, i) => ({ network, level_db: r.levels_db[i] })));
});

test("a resistor in line and the L-pad do the same job: the fit still settles, and on the same response from either side", () => {
  const with_ = (R: number): Part[][] => [MOVED[0]!, [{ pos: "series", kind: "R", R }, ...MOVED[1]!]];
  const [a, b] = [1.5, 2.7].map((R) => tune(parts(with_(R), { goal: "flat" }, TUNED.levels_db, TUNED.invert)));
  for (const r of [a!, b!]) {
    assert.ok(r.improved);
    assert.ok(free(r.networks.flat()).every((v) => Number.isFinite(v) && v > 0));
  }
  assert.ok(Math.abs(a!.after.onAxis_rms - b!.after.onAxis_rms) < 0.3, `${a!.after.onAxis_rms.toFixed(2)} and ${b!.after.onAxis_rms.toFixed(2)} dB`);
});

/** The least-squares slope (dB an octave) of a result's on-axis curve over the range. */
function slopeOf(input: TuneInput, r: { networks: Part[][]; levels_db: number[]; invert: boolean[] }): number {
  const h = input.ways.map((w, i) => w.source!.map((s, k) => {
    const t = ladder(r.networks[i]!, w.zBank![k]!, 2 * Math.PI * f[k]!).t;
    const g = 10 ** (r.levels_db[i]! / 20) * (r.invert[i] ? -1 : 1);
    return { re: (s.re * t.re - s.im * t.im) * g, im: (s.re * t.im + s.im * t.re) * g };
  }));
  const sum = sumWaysToward(f, input.ways.map((w, i) => ({ h: h[i]!, drivers: w.drivers })), input.listening, [0, 0, 1]).sum;
  const at = f.flatMap((q, k) => (q >= input.range[0] && q <= input.range[1] ? [[Math.log2(q), 20 * Math.log10(Math.hypot(sum[k]!.re, sum[k]!.im))] as const] : []));
  const [mx, my] = [0, 1].map((c) => at.reduce((a, p) => a + p[c]!, 0) / at.length);
  return at.reduce((a, [x, y]) => a + (x - mx!) * (y - my!), 0) / at.reduce((a, [x]) => a + (x - mx!) ** 2, 0);
}

test("a tilt: the response is aimed at and measured from that slope; 0 is flat to the last digit", () => {
  const nets = TUNED.networks;
  const flatOne = parts(nets, { goal: "flat" }, TUNED.levels_db, TUNED.invert);
  assert.deepEqual(tune({ ...flatOne, tilt_db_oct: 0 }), tune(flatOne));
  for (const mode of ["parts", "textbook"] as const)
    for (const tilt of [-1, -0.5, 1]) {
      const input = { ...flatOne, mode, tilt_db_oct: tilt };
      const r = tune(input);
      assert.ok(r.improved && r.after.onAxis_rms < r.before.onAxis_rms);
      const now = slopeOf(input, r);
      assert.ok(Math.abs(now - tilt) < 0.2, `${mode}, ${tilt} asked: ${now.toFixed(2)} dB/oct`);
    }
  // A speaker that falls 1 dB an octave by itself is on target with that tilt, and 6 dB off without.
  const falls = (o: Partial<TuneInput>) => {
    const i = ideal([{ network: low(LR.LR4), invert: false }, { network: high(LR.LR4), invert: false }], { mode: "parts", ...o });
    return tune({ ...i, ways: i.ways.map((w) => ({ ...w, source: f.map((q) => ({ re: 10 ** (-Math.log2(q / 1000) / 20), im: 0 })) })) }).before;
  };
  assert.ok(falls({ tilt_db_oct: -1 }).onAxis_pm < 0.01);
  assert.ok(falls({}).onAxis_pm > 3);
});

test("a judged range with nothing in it: nothing is called better", () => {
  for (const range of [[5000, 1000], [30000, 40000], [NaN, 15000]] as [number, number][]) assert.equal(tune(parts(MOVED, { goal: "flat", range }, TUNED.levels_db, TUNED.invert)).improved, false);
});

test("the judged range: what is outside it isn't judged", () => {
  const wide = tune(parts(MOVED, { goal: "flat" }, TUNED.levels_db, TUNED.invert));
  const narrow = tune(parts(MOVED, { goal: "flat", range: [1000, 5000] }, TUNED.levels_db, TUNED.invert));
  assert.ok(narrow.improved && narrow.before.onAxis_pm < wide.before.onAxis_pm);
  assert.ok(narrow.after.onAxis_rms <= wide.after.onAxis_rms + 0.05, `${narrow.after.onAxis_rms.toFixed(2)} in its band, ${wide.after.onAxis_rms.toFixed(2)} over all`);
});

test("size limits: tuned again and again no part goes past them, and one already past only comes back", () => {
  // Aimed at a crossing two octaves down: every run asks for bigger parts.
  let nets: Part[][] = MOVED.map(withoutPad).map((n) => n.map((p) => ({ ...p, ...(p.L ? { L: p.L * 6, rL: 0.5 } : {}), ...(p.C ? { C: p.C * 9 } : {}) })));
  nets[0]!.push({ pos: "shunt", kind: "RC", R: 180, C: 470 });
  for (let k = 0; k < 4; k++) {
    const r = tune(parts(nets, { goal: "flat", crossings: [{ lower: 0, upper: 1, hz: 300, octaves: 0.07 }] }, [0, 0], TUNED.invert));
    r.networks.forEach((net, i) => withoutPad(net).forEach((p, j) => (["R", "L", "C"] as const).forEach((key) => {
      const [lo, hi] = TUNE_LIMITS[key];
      const was = withoutPad(nets[i]!)[j]![key];
      if (was) assert.ok(p[key]! <= Math.max(hi, was) && p[key]! >= Math.min(lo, was), `run ${k}: ${key} ${was} → ${p[key]}`);
    })));
    nets = r.networks.map(withoutPad);
  }
});
