import { test } from "node:test";
import assert from "node:assert/strict";
import { cx, type Complex } from "../src/complex.ts";
import { ladder, partZ, type Part, type PartKind } from "../src/circuit/parts.ts";
import { CircuitError, ladderNetlist, solveCircuit, theveninAtLoad, type Netlist } from "../src/circuit/mna.ts";
import { passiveBankGain, passiveInputImpedance, passiveThevenin, type PassiveNetwork } from "../src/passive.ts";

const TAU = 2 * Math.PI;
const FREQS = Array.from({ length: 61 }, (_, i) => 20 * 1000 ** (i / 60));
const dB = (z: Complex) => 20 * Math.log10(Math.hypot(z.re, z.im));
const deg = (z: Complex) => (Math.atan2(z.im, z.re) * 180) / Math.PI;
const dPhase = (a: Complex, b: Complex) => Math.abs(((((deg(a) - deg(b)) % 360) + 540) % 360) - 180);

/** A driver-like load: Re + jωLe, plus a motional peak at 60 Hz. */
function driverZ(f: number, re = 6.2, le_mH = 0.6): Complex {
  const w = TAU * f;
  const fs = 60, qms = 4, rmax = 30;
  const x = qms * (f / fs - fs / f);
  const mot = { re: rmax / (1 + x * x), im: (-rmax * x) / (1 + x * x) };
  return { re: re + mot.re, im: (w * le_mH) / 1000 + mot.im };
}

/** Small seeded generator so failures reproduce. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const KINDS: PartKind[] = ["R", "L", "C", "RC", "RCp", "RLC", "RLCp"];
function randomLadder(r: () => number): Part[] {
  const n = 1 + Math.floor(r() * 8);
  return Array.from({ length: n }, () => {
    const kind = KINDS[Math.floor(r() * KINDS.length)]!;
    return {
      pos: r() < 0.5 ? "series" : "shunt",
      kind,
      R: 0.5 + r() * 20,
      L: 0.05 + r() * 4,
      C: 1 + r() * 100,
      rL: r() * 1.2,
      off: r() < 0.08,
    } as Part;
  });
}

test("the solver matches the ladder walk on 300 random networks (≤ 0.01 dB, ≤ 0.1°)", () => {
  const r = rng(42);
  for (let n = 0; n < 300; n++) {
    const parts = randomLadder(r);
    const net = ladderNetlist(parts);
    for (const f of FREQS) {
      const w = TAU * f;
      const zl = driverZ(f);
      const ref = ladder(parts, zl, w);
      const s = solveCircuit(net, w, zl, 0);
      const ctx = `network ${n} at ${f.toFixed(0)} Hz: ${JSON.stringify(parts)}`;
      assert.ok(Math.abs(dB(s.vLoad) - dB(ref.t)) <= 0.01 || dB(ref.t) < -120, `level ${ctx}`);
      if (dB(ref.t) > -120) assert.ok(dPhase(s.vLoad, ref.t) <= 0.1, `phase ${ctx}`);
      assert.ok(Math.abs(dB(s.zin) - dB(ref.zin)) <= 0.01, `zin ${ctx}`);
    }
  }
});

test("the same as the 1-way passive parts (passive.ts): bank voltage, input impedance, Thevenin source", () => {
  const cases: [string, PassiveNetwork, Part[]][] = [
    [
      "2nd-order low-pass",
      { branches: [{ r: 0.3, l_mH: 1.5 }, { c_uF: 22 }] },
      [{ pos: "series", kind: "L", L: 1.5, rL: 0.3 }, { pos: "shunt", kind: "C", C: 22 }],
    ],
    [
      "coil + Zobel",
      { branches: [{ r: 0.4, l_mH: 2.2 }, {}, {}, { r: 6.8, c_uF: 10 }] },
      [{ pos: "series", kind: "L", L: 2.2, rL: 0.4 }, { pos: "shunt", kind: "RC", R: 6.8, C: 10 }],
    ],
    [
      "L-pad",
      { branches: [{ r: 3.3 }, { r: 8.2 }] },
      [{ pos: "series", kind: "R", R: 3.3 }, { pos: "shunt", kind: "R", R: 8.2 }],
    ],
    [
      "tank trap in line, trap across",
      { branches: [{ r: 12, l_mH: 0.5, c_uF: 15, join: "parallel" }, { r: 2, l_mH: 0.3, c_uF: 8 }] },
      [{ pos: "series", kind: "RLCp", R: 12, L: 0.5, C: 15 }, { pos: "shunt", kind: "RLC", R: 2, L: 0.3, C: 8 }],
    ],
  ];
  const rg = 0.2;
  for (const [name, pn, parts] of cases) {
    const net = ladderNetlist(parts);
    for (const f of FREQS) {
      const w = TAU * f;
      const zb = driverZ(f);
      const s = solveCircuit(net, w, zb, rg);
      const g = passiveBankGain(pn, w, zb, rg);
      assert.ok(Math.abs(dB(s.vLoad) - dB(g)) <= 1e-6 && dPhase(s.vLoad, g) <= 1e-4, `${name} gain @ ${f}`);
      const zin = passiveInputImpedance(pn, w, zb);
      assert.ok(Math.abs(dB(s.zin) - dB(zin)) <= 1e-6 && dPhase(s.zin, zin) <= 1e-4, `${name} zin @ ${f}`);
      const th = theveninAtLoad(net, w, rg);
      const ref = passiveThevenin(pn, w, rg);
      assert.ok(Math.abs(dB(th.v) - dB(ref.v)) <= 1e-6 && Math.abs(dB(th.z) - dB(ref.z)) <= 1e-6, `${name} Thevenin @ ${f}`);
    }
  }
});

test("Thevenin source + load gives the loaded voltage", () => {
  const r = rng(7);
  for (let n = 0; n < 50; n++) {
    const parts = randomLadder(r);
    const net = ladderNetlist(parts);
    for (const f of [40, 300, 2500, 12000]) {
      const w = TAU * f;
      const zl = driverZ(f);
      const s = solveCircuit(net, w, zl, 0.15);
      const th = theveninAtLoad(net, w, 0.15);
      const den = { re: th.z.re + zl.re, im: th.z.im + zl.im };
      const num = { re: th.v.re * zl.re - th.v.im * zl.im, im: th.v.re * zl.im + th.v.im * zl.re };
      const d = den.re * den.re + den.im * den.im;
      const v = { re: (num.re * den.re + num.im * den.im) / d, im: (num.im * den.re - num.re * den.im) / d };
      assert.ok(Math.abs(dB(v) - dB(s.vLoad)) < 1e-6 || dB(s.vLoad) < -150, `network ${n} @ ${f}`);
    }
  }
});

test("textbook 2nd-order Butterworth low-pass into 8 Ω is −3.01 dB at its crossover", () => {
  const R = 8, fc = 2000, wc = TAU * fc;
  const parts: Part[] = [
    { pos: "series", kind: "L", L: ((R * Math.SQRT2) / wc) * 1000, rL: 0 },
    { pos: "shunt", kind: "C", C: (1 / (Math.SQRT2 * R * wc)) * 1e6 },
  ];
  const s = solveCircuit(ladderNetlist(parts), wc, cx(R), 0);
  assert.ok(Math.abs(dB(s.vLoad) + 3.0103) < 1e-6);
  assert.ok(Math.abs(deg(s.vLoad) + 90) < 1e-6);
  // An octave up: −12.3 dB (Butterworth: 10·log10(1 + 2⁴)).
  const up = solveCircuit(ladderNetlist(parts), 2 * wc, cx(R), 0);
  assert.ok(Math.abs(dB(up.vLoad) + 10 * Math.log10(17)) < 1e-6);
});

test("every part's current: the amplifier's real power = the parts' losses + the load's", () => {
  const r = rng(99);
  for (let n = 0; n < 50; n++) {
    const parts = randomLadder(r);
    const net = ladderNetlist(parts);
    for (const f of [50, 800, 6000]) {
      const w = TAU * f;
      const zl = driverZ(f);
      const rg = 0.1;
      const s = solveCircuit(net, w, zl, rg);
      const pAmp = s.iSource.re * 1 + 0; // EMF 1 V, real: P = Re(V·I*) with V = 1
      let losses = (s.iSource.re ** 2 + s.iSource.im ** 2) * rg;
      net.branches.forEach((b, k) => {
        const z = b.z(w);
        losses += (s.i[k]!.re ** 2 + s.i[k]!.im ** 2) * z.re;
      });
      losses += (s.iLoad.re ** 2 + s.iLoad.im ** 2) * zl.re;
      assert.ok(Math.abs(pAmp - losses) <= 1e-9 * Math.max(1, Math.abs(pAmp)), `network ${n} @ ${f}: ${pAmp} vs ${losses}`);
    }
  }
});

test("a floating node is an error, not a made-up curve", () => {
  const net: Netlist = { nodes: 3, input: 1, load: 2, branches: [{ a: 1, b: 2, z: () => cx(4) }] }; // node 3 joins nothing
  assert.throws(() => solveCircuit(net, TAU * 1000, cx(8), 0), CircuitError);
});

test("parts: off parts drop out; a 0 Ω part is a wire; kinds' impedances", () => {
  const w = TAU * 1000;
  const zl = cx(8);
  const on: Part[] = [{ pos: "series", kind: "R", R: 4 }];
  const withOff: Part[] = [...on, { pos: "shunt", kind: "R", R: 1, off: true }];
  assert.deepEqual(solveCircuit(ladderNetlist(withOff), w, zl, 0).vLoad, solveCircuit(ladderNetlist(on), w, zl, 0).vLoad);
  const wire = solveCircuit(ladderNetlist([{ pos: "series", kind: "R", R: 0 }]), w, zl, 0);
  assert.ok(Math.abs(dB(wire.vLoad)) < 1e-6);
  // R ∥ C at 1 kHz: 10 Ω ∥ 15.9 µF (−j10 Ω) = 5 − j5 Ω.
  const z = partZ({ pos: "series", kind: "RCp", R: 10, C: 1e6 / (w * 10) }, w);
  assert.ok(Math.abs(z.re - 5) < 1e-9 && Math.abs(z.im + 5) < 1e-9);
  // R ∥ L ∥ C at its resonance is R (+ the coil's DCR pulls it a little lower).
  const L = 1, C = 1e6 / (w * w * (L / 1000));
  assert.ok(Math.abs(partZ({ pos: "series", kind: "RLCp", R: 20, L, C }, w).re - 20) < 1e-6);
  assert.ok(partZ({ pos: "series", kind: "RLCp", R: 20, L, C, rL: 0.5 }, w).re < 20);
});

test("the ladder two-port's fast walks equal the solver: Thévenin source (with rg, and the DC reference), input impedance, bank gain", async () => {
  const { ladderTwoPort } = await import("../src/circuit/twoport.ts");
  const r = rng(7);
  const near = (a: Complex, b: Complex) => Math.hypot(a.re - b.re, a.im - b.im) <= 1e-9 * Math.max(1, Math.hypot(b.re, b.im));
  for (let n = 0; n < 200; n++) {
    const parts = randomLadder(r);
    const net = ladderNetlist(parts);
    const tp = ladderTwoPort(parts);
    for (const rg of [0, 0.3]) {
      for (const f of FREQS) {
        const w = TAU * f;
        const zl = driverZ(f);
        const ctx = `network ${n}, rg ${rg}, ${f.toFixed(0)} Hz: ${JSON.stringify(parts)}`;
        const th = tp.thevenin(w, rg);
        const ref = theveninAtLoad(net, w, rg);
        assert.ok(near(th.v, ref.v) && near(th.z, ref.z), `thevenin ${ctx}`);
        assert.ok(near(tp.bankGain(w, zl, rg), solveCircuit(net, w, zl, rg).vLoad), `gain ${ctx}`);
        assert.ok(near(tp.inputImpedance(w, zl), solveCircuit(net, w, zl, 0).zin), `zin ${ctx}`);
      }
    }
  }
});
