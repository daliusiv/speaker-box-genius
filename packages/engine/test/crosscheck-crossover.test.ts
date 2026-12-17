/**
 * Box response files and the multi-way crossover against VituixCAD 3 and XSim 4 (26 Nov 2026, laptop).
 * Setups are in fixtures/crosscheck/README.md; results and why the remaining gaps are there in
 * docs/validation.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ladder, type Part } from "../src/circuit/parts.ts";
import { ladderNetlist, solveCircuit } from "../src/circuit/mna.ts";
import type { DriverInput, EnclosureInput } from "../src/model.ts";
import { simFrdGrid, simFrdOptions, simulatedFrd } from "../src/simFrd.ts";
import { simulate, type SimulationOptions } from "../src/simulate.ts";
import { sumWays } from "../src/system.ts";

const DIR = join(import.meta.dirname, "fixtures", "crosscheck");
const rows = (p: string) =>
  readFileSync(join(DIR, p), "latin1")
    .split(/\r?\n/)
    .map((l) => l.trim().split(/\s+/).map(Number))
    .filter((r) => r.length >= 3 && r.slice(0, 3).every(Number.isFinite)) as [number, number, number][];
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const deg = (z: { re: number; im: number }) => (Math.atan2(z.im, z.re) * 180) / Math.PI;

// VituixCAD's "SBG Q45" driver (no coil inductance), lossless boxes.
const Q45: DriverInput = { fs: 30, qms: 5, qes: 0.45, vas_l: 50, re: 6, sd_cm2: 500, le_mh: 0 };
// The port is heard from its far end (VituixCAD's rule: its physical length); a PR (Dd + Dpr) / 2 away.
const prDistance = (Math.sqrt((4 * 500) / Math.PI) + Math.sqrt((4 * 200) / Math.PI)) / 2;
const R0: [string, EnclosureInput, SimulationOptions][] = [
  ["sealed20", { kind: "sealed", vb_l: 20, ql: 1000, qa: 1000 }, {}],
  ["vented50", { kind: "vented", vb_l: 50, ql: 1000, qa: 1000, qp: 1000, endCorrection: 0.85, ventDistance_cm: 15, port: { shape: "round", diameter_cm: 7, length_cm: 15 } }, { pathMode: "on-axis" }],
  ["pr50", { kind: "passive-radiator", vb_l: 50, ql: 1000, qa: 1000, ventDistance_cm: prDistance, pr: { mms_g: 46, sd_cm2: 200, qms: 10, vas_l: 214 }, prCount: 2 }, { pathMode: "on-axis" }],
];

for (const [name, box, opts] of R0) {
  test(`Box response file vs VituixCAD Enclosure: ${name}`, () => {
    const r = simulatedFrd(Q45, box, opts, null);
    const spl = rows(`vituixcad-r0/${name}-spl.txt`), z = rows(`vituixcad-r0/${name}-z.txt`);
    // Same 1/48-octave grid from 5 Hz: VituixCAD's points sit on ours (to its 6 significant figures).
    let n = 0;
    for (let i = 0; i < r.response.f.length; i++) {
      const f = r.response.f[i]!;
      if (f < 10 || f > 20000) continue;
      const j = spl.findIndex((x) => Math.abs(x[0] / f - 1) < 1e-4);
      assert.ok(j >= 0, `${f} Hz on VituixCAD's grid`);
      const dDb = Math.abs(r.response.v[i]! - spl[j]![1]);
      const dPh = Math.abs(wrap(r.response.phase[i]! - spl[j]![2]));
      // The files use the piston cone load (lighter above ka ≈ 0.5): +0.34 dB at the top; VituixCAD a fixed mass.
      assert.ok(dDb < (f <= 1000 ? 0.3 : 0.36), `${name} ${f.toFixed(1)} Hz: ${dDb.toFixed(3)} dB`);
      assert.ok(dPh < 1.5, `${name} ${f.toFixed(1)} Hz phase: ${dPh.toFixed(2)}°`);
      // Impedance: within 2 % off the peaks; on a peak's steep side the piston load's extra damping shows (≤ 3.2 %).
      const dz = Math.abs(r.impedance.v[i]! / z[j]![1] - 1);
      assert.ok(dz < 0.032, `${name} ${f.toFixed(1)} Hz |Z|: ${(dz * 100).toFixed(2)} %`);
      assert.ok(Math.abs(wrap(r.impedance.phase[i]! - z[j]![2])) < 2.1, `${name} ${f.toFixed(1)} Hz Z phase`);
      n++;
    }
    assert.ok(n > 500, `${n} points`);
  });
}

test("Box response file vs VituixCAD Enclosure: with VituixCAD's fixed cone mass, within 0.12 dB", () => {
  for (const [name, box, opts] of R0) {
    const r = simulate(Q45, box, { ...simFrdOptions(opts), coneLoad: "mass", frequencies: simFrdGrid() });
    const spl = rows(`vituixcad-r0/${name}-spl.txt`);
    for (let i = 0; i < r.freq.length; i++) {
      const f = r.freq[i]!;
      if (f < 10 || f > 1000) continue;
      const j = spl.findIndex((x) => Math.abs(x[0] / f - 1) < 1e-4);
      assert.ok(Math.abs(r.spl[i]! - spl[j]![1]) < 0.12, `${name} ${f.toFixed(1)} Hz`);
    }
  }
});

// The 2-way XSim ran: a 6.5" woofer in a 14 L sealed box and a 1" dome, each through its ladder, tweeter inverted.
const WOOFER: DriverInput = { fs: 38, qms: 3.2, qes: 0.42, vas_l: 28, re: 5.6, sd_cm2: 132, le_mh: 0.45 };
const TWEETER: DriverInput = { fs: 750, qms: 2.2, qes: 1.1, vas_l: 0.015, re: 4.7, sd_cm2: 7.1, le_mh: 0.05 };
const TWEETER_LIFT_DB = -2.14; // the dome's file was moved to meet the woofer near 90 dB
const PARTS = JSON.parse(readFileSync(join(DIR, "xsim-2way", "parts.json"), "utf8")) as { WOOF: Part[]; TWEET: Part[] };

function way(drv: DriverInput, box: EnclosureInput, parts: Part[], f: number[], liftDb: number) {
  const r = simulate(drv, box, { ...simFrdOptions({}), frequencies: f });
  const net = ladderNetlist(parts);
  return f.map((fr, k) => {
    const g = 10 ** ((r.spl[k]! + liftDb) / 20);
    const p = (r.phaseDeg[k]! * Math.PI) / 180;
    const zp = (r.impedancePhaseDeg[k]! * Math.PI) / 180;
    const zb = { re: r.impedanceOhm[k]! * Math.cos(zp), im: r.impedanceOhm[k]! * Math.sin(zp) };
    const s = solveCircuit(net, 2 * Math.PI * fr, zb, 0);
    const l = ladder(parts, zb, 2 * Math.PI * fr);
    assert.ok(Math.abs(20 * Math.log10(Math.hypot(s.vLoad.re, s.vLoad.im) / Math.hypot(l.t.re, l.t.im))) < 1e-9, `${fr} Hz: solver = ladder`);
    const h = { re: g * Math.cos(p), im: g * Math.sin(p) };
    return { h: { re: h.re * s.vLoad.re - h.im * s.vLoad.im, im: h.re * s.vLoad.im + h.im * s.vLoad.re }, zin: s.zin };
  });
}

function twoWay(file: string, tweeterBack_mm: number) {
  const xs = rows(file).filter((r) => r[0] >= 10 && r[0] <= 20000);
  const f = xs.map((r) => r[0]);
  const w = way(WOOFER, { kind: "sealed", vb_l: 14 }, PARTS.WOOF, f, 0);
  const t = way(TWEETER, { kind: "infinite-baffle" }, PARTS.TWEET, f, TWEETER_LIFT_DB);
  // Far away on axis, so an acoustic offset is a pure delay (XSim's driver delay).
  const s = sumWays(
    f,
    [
      { h: w.map((x) => x.h), drivers: [{ x_cm: 0, y_cm: 0, offset_mm: 0 }] },
      { h: t.map((x) => x.h), drivers: [{ x_cm: 0, y_cm: 0, offset_mm: tweeterBack_mm }], invert: true },
    ],
    { distance_m: 100, x_cm: 0, y_cm: 0 },
  ).sum;
  return { xs, f, s, w, t };
}

for (const [file, back] of [["xsim-2way/system.frd", 0], ["xsim-2way/system-tweeter-back.frd", 25.4]] as const) {
  test(`2-way crossover sum vs XSim (${back ? "tweeter 1 inch back" : "no offsets"})`, () => {
    const { xs, f, s } = twoWay(file, back);
    let sum = 0;
    for (let k = 0; k < f.length; k++) {
      const d = 20 * Math.log10(Math.hypot(s[k]!.re, s[k]!.im)) - xs[k]![1];
      const p = wrap(deg(s[k]!) - xs[k]![2]);
      sum += Math.abs(d);
      // XSim's shunt trap notch (≈ 1.07 kHz) is up to 0.4 dB shallower: it acts as if the trap had ≈ 0.08 Ω more.
      const nearTrap = f[k]! > 900 && f[k]! < 1250;
      assert.ok(Math.abs(d) < (nearTrap ? 0.45 : 0.2), `${f[k]} Hz: ${d.toFixed(3)} dB`);
      assert.ok(Math.abs(p) < (nearTrap ? 1.8 : 1.2), `${f[k]} Hz phase: ${p.toFixed(2)}°`);
    }
    assert.ok(sum / f.length < 0.035, `mean ${(sum / f.length).toFixed(3)} dB`);
  });
}

test("2-way crossover input impedance vs XSim: within 0.15 %", () => {
  const { f, w, t } = twoWay("xsim-2way/system.frd", 0);
  const zx = rows("xsim-2way/system.zma").filter((r) => r[0] >= 10 && r[0] <= 20000);
  for (let k = 0; k < f.length; k++) {
    const a = w[k]!.zin, b = t[k]!.zin;
    const y = { re: a.re / (a.re ** 2 + a.im ** 2) + b.re / (b.re ** 2 + b.im ** 2), im: -a.im / (a.re ** 2 + a.im ** 2) - b.im / (b.re ** 2 + b.im ** 2) };
    const z = { re: y.re / (y.re ** 2 + y.im ** 2), im: -y.im / (y.re ** 2 + y.im ** 2) };
    assert.ok(Math.abs(Math.hypot(z.re, z.im) / zx[k]![1] - 1) < 0.0015, `${f[k]} Hz |Z|`);
    assert.ok(Math.abs(wrap(deg(z) - zx[k]![2])) < 0.1, `${f[k]} Hz Z phase`);
  }
});

test("Shunt trap alone vs XSim: XSim's notch is shallower, elsewhere within 0.07 dB", () => {
  const xs = rows("xsim-2way/trap.frd").filter((r) => r[0] >= 10 && r[0] <= 20000);
  const f = xs.map((r) => r[0]);
  const w = way(WOOFER, { kind: "sealed", vb_l: 14 }, [PARTS.WOOF[0]!, PARTS.WOOF[4]!], f, 0);
  for (let k = 0; k < f.length; k++) {
    const d = 20 * Math.log10(Math.hypot(w[k]!.h.re, w[k]!.h.im)) - xs[k]![1];
    const nearTrap = f[k]! > 900 && f[k]! < 1250;
    assert.ok(Math.abs(d) < (nearTrap ? 0.3 : 0.07), `${f[k]} Hz: ${d.toFixed(3)} dB`);
  }
});

// MTM: the 2-way's two drivers with no crossover, woofers 9 cm above and below the tweeter, all three
// in parallel on 2.83 V; VituixCAD's polar export at its 2 m reference distance (drivers without
// off-axis files are omnidirectional in both programs, so this checks the geometry of the sum).
test("MTM lobing vs VituixCAD: vertical angles to ±60°, level and nulls within 0.12 dB", () => {
  for (const [file, ang, tol] of [["ver0", 0, 0.01], ["ver10", 10, 0.02], ["ver30", 30, 0.05], ["ver-30", -30, 0.05], ["ver60", 60, 0.12], ["hor30", 0, 0.01]] as const) {
    const xs = rows(`vituixcad-mtm/${file}.txt`).filter((r) => r[0] >= 20 && r[0] <= 20000);
    const f = xs.map((r) => r[0]);
    const w = way(WOOFER, { kind: "sealed", vb_l: 14 }, [], f, 0);
    const t = way(TWEETER, { kind: "infinite-baffle" }, [], f, TWEETER_LIFT_DB);
    const s = sumWays(
      f,
      [
        { h: w.map((x) => x.h), drivers: [{ x_cm: 0, y_cm: -9, offset_mm: 0 }, { x_cm: 0, y_cm: 9, offset_mm: 0 }] },
        { h: t.map((x) => x.h), drivers: [{ x_cm: 0, y_cm: 0, offset_mm: 0 }] },
      ],
      { distance_m: 2, x_cm: 0, y_cm: 0 },
      ang,
    ).sum;
    for (let k = 0; k < f.length; k++) {
      const d = 20 * Math.log10(Math.hypot(s[k]!.re, s[k]!.im)) - xs[k]![1];
      assert.ok(Math.abs(d) < tol, `${file} ${f[k]} Hz: ${d.toFixed(3)} dB`);
    }
  }
});
