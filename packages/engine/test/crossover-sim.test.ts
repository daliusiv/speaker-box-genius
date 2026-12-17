import { test } from "node:test";
import assert from "node:assert/strict";
import { cx } from "../src/complex.ts";
import { ladderNetlist } from "../src/circuit/mna.ts";
import type { Part } from "../src/circuit/parts.ts";
import { epdr, excursionPeak, hardestLoad, partStresses, spectrumWeights } from "../src/circuit/ratings.ts";
import { ladderTwoPort } from "../src/circuit/twoport.ts";
import type { DriverInput, EnclosureInput } from "../src/model.ts";
import type { PassiveNetwork } from "../src/passive.ts";
import { simulate, type SimulationOptions } from "../src/simulate.ts";

const DRV: DriverInput = { fs: 38, qms: 3.2, qes: 0.42, vas_l: 28, re: 5.6, sd_cm2: 132, le_mh: 0.45, xmax_mm: 6, pe_w: 80 };
const BOXES: [string, EnclosureInput][] = [
  ["sealed", { kind: "sealed", vb_l: 14 }],
  ["vented", { kind: "vented", vb_l: 20, port: { shape: "round", diameter_cm: 5, length_cm: 18 } }],
];
const NETS: [string, PassiveNetwork, Part[]][] = [
  ["2nd-order low-pass", { branches: [{ r: 0.3, l_mH: 1.5 }, { c_uF: 22 }] }, [{ pos: "series", kind: "L", L: 1.5, rL: 0.3 }, { pos: "shunt", kind: "C", C: 22 }]],
  ["coil + Zobel", { branches: [{ r: 0.4, l_mH: 2.2 }, {}, {}, { r: 6.8, c_uF: 10 }] }, [{ pos: "series", kind: "L", L: 2.2, rL: 0.4 }, { pos: "shunt", kind: "RC", R: 6.8, C: 10 }]],
  ["L-pad", { branches: [{ r: 3.3 }, { r: 8.2 }] }, [{ pos: "series", kind: "R", R: 3.3 }, { pos: "shunt", kind: "R", R: 8.2 }]],
  ["high-pass", { branches: [{ c_uF: 100 }, { r: 0.5, l_mH: 3 }] }, [{ pos: "series", kind: "C", C: 100 }, { pos: "shunt", kind: "L", L: 3, rL: 0.5 }]],
];
const OPTS: [string, SimulationOptions][] = [
  ["50 W, Rg 0.1", { power: 50, rg: 0.1, fMin: 10, fMax: 2000, points: 160 }],
  ["2.83 V, 2 drivers in series", { power: 2.83, convention: "volts", drivers: 2, wiring: "series", rg: 0.2, fMin: 10, fMax: 2000, points: 160 }],
  ["WinISD drive, watts", { power: 10, rg: 0.3, driveModel: "winisd", fMin: 10, fMax: 2000, points: 160 }],
];

test("the box simulation through a crossover ladder = through the same 1-way passive parts", () => {
  for (const [bn, box] of BOXES)
    for (const [nn, pn, parts] of NETS)
      for (const [on, o] of OPTS) {
        const a = simulate(DRV, box, { ...o, passive: pn });
        const b = simulate(DRV, box, { ...o, network: ladderTwoPort(parts) });
        const ctx = `${bn} · ${nn} · ${on}`;
        for (let k = 0; k < a.freq.length; k++) {
          assert.ok(Math.abs(a.spl[k]! - b.spl[k]!) < 1e-6, `SPL ${ctx} @ ${a.freq[k]}`);
          assert.ok(Math.abs(a.excursionMm[k]! - b.excursionMm[k]!) <= 1e-9 * Math.max(1, a.excursionMm[k]!), `excursion ${ctx}`);
          assert.ok(Math.abs(a.impedanceOhm[k]! - b.impedanceOhm[k]!) <= 1e-9 * a.impedanceOhm[k]!, `impedance ${ctx}`);
          assert.ok(Math.abs(a.maxSpl[k]! - b.maxSpl[k]!) < 1e-6 || (!Number.isFinite(a.maxSpl[k]!) && !Number.isFinite(b.maxSpl[k]!)), `max SPL ${ctx}`);
        }
        assert.ok(Math.abs(a.summary.referenceSpl - b.summary.referenceSpl) < 1e-6, `reference ${ctx}`);
      }
});

test("music weights: equal power per octave, summing to 1", () => {
  const f = Array.from({ length: 97 }, (_, i) => 20 * 2 ** (i / 10));
  const w = spectrumWeights(f);
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  for (let i = 1; i < w.length - 1; i++) assert.ok(Math.abs(w[i]! - w[1]!) < 1e-12);
  assert.ok(Math.abs(w[0]! - w[1]! / 2) < 1e-12); // the end points cover half a band
});

test("part stresses: a series resistor into a resistor, by hand", () => {
  const parts: Part[] = [{ pos: "series", kind: "R", R: 2 }];
  const f = [100, 1000, 10000];
  const [s] = partStresses(ladderNetlist(parts), parts, f, () => cx(6), 0, 10);
  // 10 V across 8 Ω: 1.25 A; 3.125 W in the 2 Ω, at every frequency.
  assert.ok(Math.abs(s!.powerW - 3.125) < 1e-9);
  assert.ok(Math.abs(s!.iPeak - 1.25 * Math.SQRT2) < 1e-9);
  assert.ok(Math.abs(s!.vPeak - 2.5 * Math.SQRT2) < 1e-9);
});

test("part stresses: a low-pass rings near its crossover; capacitors take no average power", () => {
  const parts: Part[] = [{ pos: "series", kind: "L", L: 0.9, rL: 0.3 }, { pos: "shunt", kind: "C", C: 10 }];
  const f = Array.from({ length: 120 }, (_, i) => 20 * 1000 ** (i / 119));
  const [coil, cap] = partStresses(ladderNetlist(parts), parts, f, () => cx(8), 0.1, 20);
  // fc ≈ 1.7 kHz, Q ≈ 0.84 into 8 Ω: both peak a little below it, above the bass value.
  assert.ok(cap!.vPeakHz > 500 && cap!.vPeakHz < 3000, `cap peak at ${cap!.vPeakHz}`);
  assert.ok(coil!.iPeak >= (20 * Math.SQRT2) / 8.4, `coil ${coil!.iPeak}`);
  // A capacitor takes no average power; a coil only in its wire.
  assert.ok(Math.abs(cap!.powerW) < 1e-9);
  assert.ok(coil!.powerW > 0);
});

test("EPDR: a resistor is itself; phase makes a load harder to drive", () => {
  assert.ok(Math.abs(epdr(cx(8)) / 8 - 1) < 0.005);
  const at = (deg: number) => epdr({ re: 8 * Math.cos((deg * Math.PI) / 180), im: 8 * Math.sin((deg * Math.PI) / 180) });
  assert.ok(at(30) < 8 && at(60) < at(30) && at(-60) < at(-30));
  const h = hardestLoad([50, 100, 200], (f) => (f === 100 ? { re: 4, im: -4 } : cx(8)));
  assert.equal(h.hz, 100);
});

test("excursion peak: found where the network makes the cone move more, ignored when small", () => {
  const f = [100, 200, 300, 400, 500];
  const without = [4, 2, 1, 0.5, 0.3];
  assert.deepEqual(excursionPeak(f, [3, 1.5, 2.2, 0.4, 0.1], without, 6), { hz: 300, ratio: 2.2, mm: 2.2 });
  assert.equal(excursionPeak(f, [3, 1.5, 1.1, 0.4, 0.1], without, 6), null);
  // A big ratio on a tiny excursion doesn't count.
  assert.equal(excursionPeak(f, [3, 1.5, 1, 1, 0.9], without, 6), null);
});

test("through a high-pass the woofer moves less in the deep bass", () => {
  const box: EnclosureInput = { kind: "sealed", vb_l: 14 };
  const o: SimulationOptions = { power: 20, fMin: 10, fMax: 1000, points: 120 };
  const bare = simulate(DRV, box, o);
  const hp = simulate(DRV, box, { ...o, network: ladderTwoPort([{ pos: "series", kind: "C", C: 150 }, { pos: "shunt", kind: "L", L: 4, rL: 0.4 }]) });
  assert.ok(hp.excursionMm[0]! < bare.excursionMm[0]! * 0.5);
});

test("EPDR from its phase table agrees with a fine brute-force search (≤ 1e-4)", () => {
  const brute = (z: { re: number; im: number }) => {
    const m = Math.hypot(z.re, z.im), th = Math.atan2(z.im, z.re);
    let peak = 0;
    for (let a = 1; a <= 400; a++) for (let b = 0; b < 2400; b++) {
      const vp = a / 400, phi = (b / 2400) * 2 * Math.PI;
      const i = (vp / m) * Math.sin(phi - th);
      if (i > 0) peak = Math.max(peak, (1 - vp * Math.sin(phi)) * i);
    }
    return 1 / (4 * peak);
  };
  for (const deg of [-89, -63.3, -40, -17.7, 0, 12.1, 33, 58.4, 89]) {
    const z = { re: 5 * Math.cos((deg * Math.PI) / 180), im: 5 * Math.sin((deg * Math.PI) / 180) };
    assert.ok(Math.abs(epdr(z) / brute(z) - 1) < 1e-4, `${deg}°: ${epdr(z)} vs ${brute(z)}`);
  }
});
