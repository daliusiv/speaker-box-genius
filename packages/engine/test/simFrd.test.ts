import { test } from "node:test";
import assert from "node:assert/strict";
import { baffleTransfer, type Baffle } from "../src/baffle.ts";
import { writeFrd, writeZma } from "../src/frd.ts";
import { parseCurve } from "../src/measured.ts";
import type { DriverInput, EnclosureInput } from "../src/model.ts";
import { kaOneHz, simFrdGrid, simFrdHeader, simFrdOptions, simulatedFrd, SIM_FRD_VOLTS } from "../src/simFrd.ts";
import { simulate } from "../src/simulate.ts";

// A 6.5" woofer with coil inductance (so the impedance rises at the top, as a real one does).
const DRV: DriverInput = { fs: 38, qms: 3.2, qes: 0.42, vas_l: 28, re: 5.6, sd_cm2: 132, le_mh: 0.45, xmax_mm: 6, pe_w: 80 };
const BAFFLE: Baffle = { width: 0.22, height: 0.36, x: 0.11, y: 0.12, sd_cm2: DRV.sd_cm2 };

const BOXES: [string, EnclosureInput][] = [
  ["sealed", { kind: "sealed", vb_l: 14 }],
  ["vented", { kind: "vented", vb_l: 20, port: { shape: "round", diameter_cm: 5, length_cm: 18 } }],
  ["passive radiator", { kind: "passive-radiator", vb_l: 20, pr: { mms_g: 60, sd_cm2: 200, xmax_mm: 10, qms: 5, vas_l: 25 }, prCount: 1 }],
  ["infinite baffle", { kind: "infinite-baffle" }],
  ["transmission line", { kind: "line", segments: [{ length_cm: 150, startArea_cm2: 160, endArea_cm2: 120 }], driverAt_cm: 20 }],
  ["bandpass", { kind: "bandpass", rear: { vb_l: 10 }, front: { vb_l: 8, port: { shape: "round", diameter_cm: 5, length_cm: 15 } }, qicl: Infinity }],
];

test("grid: 1/48 octave from 5 Hz, ending on 40 kHz", () => {
  const g = simFrdGrid();
  assert.equal(g[0], 5);
  assert.equal(g.at(-1), 40000);
  assert.equal(g.length, 624);
  for (let i = 1; i < g.length - 1; i++) assert.ok(Math.abs(g[i]! / g[i - 1]! - 2 ** (1 / 48)) < 1e-12);
  assert.ok(g.at(-1)! / g.at(-2)! > 1 && g.at(-1)! / g.at(-2)! <= 2 ** (1 / 48));
});

for (const [name, box] of BOXES) {
  test(`${name}: finite over the whole range, same as the plain simulation at 2.83 V / 1 m`, () => {
    const r = simulatedFrd(DRV, box, {}, null);
    const ref = simulate(DRV, box, { power: SIM_FRD_VOLTS, convention: "volts", coneLoad: "piston", frequencies: simFrdGrid() });
    for (let i = 0; i < r.response.f.length; i++) {
      for (const x of [r.response.v[i]!, r.response.phase[i]!, r.impedance.v[i]!, r.impedance.phase[i]!]) assert.ok(Number.isFinite(x), `${name} ${r.response.f[i]} Hz`);
      assert.equal(r.response.v[i], ref.spl[i]);
      assert.equal(r.impedance.v[i], ref.impedanceOhm[i]);
    }
  });
}

test("filters, EQ, passive parts, Rg, limits and the drive level are left out", () => {
  const box: EnclosureInput = { kind: "vented", vb_l: 20, port: { shape: "round", diameter_cm: 5, length_cm: 18 } };
  const plain = simulatedFrd(DRV, box, {}, null);
  const busy = simulatedFrd(
    DRV,
    box,
    {
      power: 100,
      rg: 0.5,
      highPass: { type: "butterworth", order: 2, freq: 30 },
      eq: [{ type: "peaking", freq: 60, gain_db: 4, q: 1 }] as never,
      passive: { branches: [{ pos: "series", r: 1, l_mh: 1, c_uf: 0 }] } as never,
      amp: { volts: 10 },
      fMin: 20,
      fMax: 200,
      distance_m: 2,
      space: "full",
      coneLoad: "mass",
    },
    null,
  );
  assert.deepEqual(busy, plain);
});

test("on a baffle = half space × the baffle's complex transfer", () => {
  const box: EnclosureInput = { kind: "sealed", vb_l: 14 };
  const half = simulatedFrd(DRV, box, {}, null);
  const on = simulatedFrd(DRV, box, {}, BAFFLE);
  const h = baffleTransfer(half.response.f, BAFFLE);
  for (let i = 0; i < half.response.f.length; i++) {
    const dB = 10 * Math.log10(h.re[i]! ** 2 + h.im[i]! ** 2);
    assert.ok(Math.abs(on.response.v[i]! - half.response.v[i]! - dB) < 1e-9);
    const dp = on.response.phase[i]! - half.response.phase[i]! - (Math.atan2(h.im[i]!, h.re[i]!) * 180) / Math.PI;
    assert.ok(Math.abs((((dp + 180) % 360) + 360) % 360 - 180) < 1e-9);
  }
  assert.deepEqual(on.impedance, half.impedance);
  // Low down the baffle takes the half-space curve to full space (the edge model at 1 m: about −5.9 dB).
  assert.ok(Math.abs(on.response.v[0]! - half.response.v[0]! + 6.02) < 0.15);
});

test("approximate above: ka = 1 of one cone, or the baffle's trusted limit if lower", () => {
  const box: EnclosureInput = { kind: "sealed", vb_l: 14 };
  const half = simulatedFrd(DRV, box, {}, null);
  assert.ok(Math.abs(half.approxAboveHz - kaOneHz(DRV.sd_cm2)) < 1e-9);
  assert.ok(half.approxAboveHz > 800 && half.approxAboveHz < 900); // 13 cm cone: ~840 Hz
  const on = simulatedFrd(DRV, box, {}, BAFFLE);
  assert.ok(on.approxAboveHz <= half.approxAboveHz);
});

test("the bank as wired: two in parallel +6 dB and half the impedance, in series the same level and double", () => {
  const box: EnclosureInput = { kind: "infinite-baffle" };
  const one = simulatedFrd(DRV, box, {}, null);
  const par = simulatedFrd(DRV, box, { drivers: 2, wiring: "parallel" }, null);
  const ser = simulatedFrd(DRV, box, { drivers: 2, wiring: "series" }, null);
  const i = one.response.f.findIndex((f) => f >= 150);
  // Two cones side by side load each other (one piston of 2·Sd: more air mass on each), about −0.3 dB.
  assert.ok(Math.abs(par.response.v[i]! - one.response.v[i]! - 6.02) < 0.5);
  assert.ok(Math.abs(ser.response.v[i]! - one.response.v[i]!) < 0.5);
  assert.ok(Math.abs(par.response.v[i]! - ser.response.v[i]! - 6.02) < 0.01);
  assert.ok(Math.abs(par.impedance.v[0]! / one.impedance.v[0]! - 0.5) < 0.01);
  assert.ok(Math.abs(ser.impedance.v[0]! / one.impedance.v[0]! - 2) < 0.01);
});

test("impedance: Re at the bottom (sealed), rising with the coil's inductance at the top", () => {
  const r = simulatedFrd(DRV, { kind: "sealed", vb_l: 14 }, {}, null);
  assert.ok(r.impedance.v[0]! > DRV.re && r.impedance.v[0]! / DRV.re < 1.1);
  assert.ok(r.impedance.v.at(-1)! > 3 * DRV.re);
});

test(".frd and .zma round-trip through the reader", () => {
  const r = simulatedFrd(DRV, { kind: "vented", vb_l: 20, port: { shape: "round", diameter_cm: 5, length_cm: 18 } }, {}, BAFFLE);
  const header = simFrdHeader({ program: "Speaker Box Genius", driver: "Test 6.5", design: "Ported 20 L", drivers: 1, wiring: "parallel", baffle: BAFFLE, approxAboveHz: r.approxAboveHz, link: "https://example.org/#z=abc" });
  const frd = writeFrd(r.response, header);
  const zma = writeZma(r.impedance, header);
  assert.ok(frd.startsWith("* Speaker Box Genius: simulated Test 6.5, Ported 20 L\r\n"));
  assert.ok(zma.includes("* Freq(Hz)\tZ(Ohm)\tPhase(degrees)\r\n"));
  for (const [text, kind, src] of [[frd, "spl", r.response], [zma, "impedance", r.impedance]] as const) {
    const c = parseCurve(text, kind, 10, { phase: true });
    assert.equal(c.f.length, src.f.length);
    for (let i = 0; i < src.f.length; i += 37) {
      assert.ok(Math.abs(c.f[i]! / src.f[i]! - 1) < 1e-4);
      assert.ok(Math.abs(c.v[i]! - src.v[i]!) <= Math.abs(src.v[i]!) * 1e-4 + 1e-9);
      assert.ok(Math.abs(c.phase![i]! - src.phase[i]!) <= Math.abs(src.phase[i]!) * 1e-4 + 1e-9);
    }
  }
});

test("header lines say what the files are", () => {
  const h = simFrdHeader({ program: "SBG", driver: "W", design: "Sealed 14 L", drivers: 2, wiring: "series", baffle: null, approxAboveHz: 843.4 });
  assert.deepEqual(h, [
    "SBG: simulated W, Sealed 14 L",
    "Driver alone in its box: no filters, EQ or passive parts; 2.83 V at 1 m",
    "2 drivers, series (the bank as wired)",
    "Half space (2 pi), no baffle",
    "Phase: the model's own, no time of flight",
    "Approximate above 843 Hz (cone breakup and beaming not modelled)",
  ]);
});

test("options keep the box physics", () => {
  const o = simFrdOptions({ drivers: 3, wiring: "series", portModel: "pipe", leakage: "absorbed", endCorrection: 0.85 });
  assert.equal(o.drivers, 3);
  assert.equal(o.portModel, "pipe");
  assert.equal(o.leakage, "absorbed");
  assert.equal(o.endCorrection, 0.85);
  assert.equal(o.coneLoad, "piston");
  assert.equal(o.rg, undefined);
});
