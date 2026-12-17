/**
 * Boundary Lab (coupled interior FEM + exterior BEM, BEAT Engine) reference runs against the
 * engine's lumped model + cabinet edge diffraction. Run from packages/engine: node --experimental-strip-types validation/boundary-lab/compare.ts
 */
import { readFileSync } from "node:fs";
import { simulate } from "../../src/simulate.ts";
import { cabinetFields, cabinetDirection, type Dir3, type FrontSource } from "../../src/cabinetDiffraction.ts";
import type { DriverInput, EnclosureInput } from "../../src/model.ts";

const air = { rho: 1.21, c: 343.0 }; // Boundary Lab's defaults

interface Ref { freq: number[]; spl: number[]; z: number[]; xmm: number[]; hor: Record<string, number[]>; ver: Record<string, number[]> }
const load = (n: string): Ref => JSON.parse(readFileSync(new URL(`./${n}.json`, import.meta.url), "utf8"));

/** T/S from Boundary Lab's direct parameters; Mms = dry mass + air load of a baffled piston on both sides. */
function ts(p: { re: number; le_mh: number; bl: number; mmd: number; cms: number; rms: number; sd_m2: number }): DriverInput {
  const a = Math.sqrt(p.sd_m2 / Math.PI);
  const mms = p.mmd + 2 * ((8 * air.rho * a ** 3) / 3);
  const ws = 1 / Math.sqrt(mms * p.cms);
  return {
    fs: ws / (2 * Math.PI), qms: (ws * mms) / p.rms, qes: (ws * mms * p.re) / p.bl ** 2,
    vas_l: air.rho * air.c ** 2 * p.sd_m2 ** 2 * p.cms * 1000, re: p.re, le_mh: p.le_mh, sd_cm2: p.sd_m2 * 1e4,
  };
}

interface Case {
  name: string; driver: DriverInput; box: EnclosureInput; drivers: number; distance: number;
  cab: { w: number; h: number; d: number }; srcs: FrontSource[];
}

const cases: Case[] = [
  {
    name: "simple_sealed",
    driver: ts({ re: 3.3, le_mh: 0.29, bl: 7.9, mmd: 0.0397, cms: 0.00086, rms: 1.25, sd_m2: 0.0202126 }),
    box: { kind: "sealed", vb_l: 20.494, ql: 1e6, qa: 1e6 },
    drivers: 1, distance: 1,
    cab: { w: 0.33, h: 0.33, d: 0.2777 }, srcs: [{ x: 0.165, y: 0.165, a: Math.sqrt(0.0202126 / Math.PI) }],
  },
  {
    // Quarter model (xy symmetry) of a 2 × 18RS115-8 vented box: front 1.331 × 0.497 m, 0.5 m deep;
    // cones at x = ±0.401 m; centre slot port 13.8 × 46.1 cm (tapered panel; mean width), 36.9 cm
    // equivalent length; box air 271.3 L in the mesh minus ~24.4 L in the port. Bulk loss 0.02 → Qa ≈ 50.
    name: "vented_sub",
    driver: ts({ re: 4.5, le_mh: 5.1, bl: 40, mmd: 0.362, cms: 5.9e-5, rms: 9.01, sd_m2: 2 * (0.0497104 + 0.707946 * 0.0161538) }),
    box: { kind: "vented", vb_l: 246.9, port: { shape: "slot", width_cm: 13.78, height_cm: 46.1, length_cm: 36.9 }, ql: 1e6, qa: 50, qp: 1e6, ventDistance_cm: 40.1 },
    drivers: 2, distance: 3,
    cab: { w: 1.3314, h: 0.497, d: 0.5 },
    // Both cones (the port is left out: off-axis is compared above 80 Hz, where it is small).
    srcs: [0.6657 - 0.4014, 0.6657 + 0.4014].map((x) => ({ x, y: 0.2485, a: Math.sqrt((2 * (0.0497104 + 0.707946 * 0.0161538)) / Math.PI) })),
  },
];

const db = (c: { re: number; im: number }) => 20 * Math.log10(Math.hypot(c.re, c.im) + 1e-30);
const rms = (d: number[]) => Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
const band = (f: number[], d: number[], lo: number, hi: number) => d.filter((_, i) => f[i]! >= lo && f[i]! <= hi);
const fmt = (v: number) => (v >= 0 ? " " : "") + v.toFixed(2);

for (const c of cases) {
  const ref = load(c.name);
  const f = ref.freq;
  console.log(`\n=== ${c.name}  fs ${c.driver.fs.toFixed(1)} Hz, Qts ${((c.driver.qms * c.driver.qes) / (c.driver.qms + c.driver.qes)).toFixed(3)}, Vas ${c.driver.vas_l.toFixed(1)} L, Sd ${c.driver.sd_cm2.toFixed(0)} cm²`);
  const angles = ["30", "60", "90", "180"];
  const dirs: Dir3[] = [[0, 0, 1], ...angles.map((a) => cabinetDirection(+a, "hor")), ...angles.map((a) => cabinetDirection(+a, "ver"))];
  const per = cabinetFields(c.cab, c.srcs, f, dirs, { c: air.c, perOctave: 0 });
  // The sources move together: sum their fields, as a share of one source's.
  // Each field is against a point source at its own cone, so add each cone's path difference.
  const F = dirs.map((u, k) => f.map((fq, i) => {
    const kw = (2 * Math.PI * fq) / air.c;
    const t = per.reduce((s, src, n) => {
      const ph = kw * (u[0] * (c.srcs[n]!.x - c.cab.w / 2) + u[1] * (c.srcs[n]!.y - c.cab.h / 2));
      const v = src[k]![i]!;
      return { re: s.re + v.re * Math.cos(ph) - v.im * Math.sin(ph), im: s.im + v.re * Math.sin(ph) + v.im * Math.cos(ph) };
    }, { re: 0, im: 0 });
    return { re: t.re / per.length, im: t.im / per.length };
  }));
  const variants = [{ coneLoad: "mass" as const }, { coneLoad: "piston" as const }, ...(c.box.kind === "vented" ? [{ coneLoad: "mass" as const, portModel: "pipe" as const }] : [])];
  for (const v of variants) {
    const coneLoad = v.coneLoad;
    const r = simulate(c.driver, c.box, { frequencies: f, power: 2.83, convention: "volts", drivers: c.drivers, wiring: "parallel", distance_m: c.distance, space: "full", air, ...v });
    const dSpl = f.map((_, i) => r.spl[i]! + db(F[0]![i]!) - ref.spl[i]!);
    const dZ = f.map((_, i) => 20 * Math.log10(r.impedanceOhm[i]! / ref.z[i]!));
    const dX = f.map((_, i) => 20 * Math.log10(r.excursionMm[i]! / ref.xmm[i]!));
    const top = c.name === "vented_sub" ? 500 : 2000;
    const lvl = band(f, dSpl, 40, 100).reduce((a, b) => a + b, 0) / band(f, dSpl, 40, 100).length;
    const dAdj = dSpl.map((d) => d - lvl);
    console.log(`  ${JSON.stringify(v)}: level offset (40–100 Hz) ${lvl.toFixed(2)} dB; after it, SPL rms 20–100 ${rms(band(f, dAdj, 20, 100)).toFixed(2)} | 100–${top} ${rms(band(f, dAdj, 100, top)).toFixed(2)}   |Z| dB rms ${rms(dZ).toFixed(2)}   excursion dB rms (<200 Hz) ${rms(band(f, dX, 0, 200)).toFixed(2)}`);
    if (v === variants[0]) {
      console.log("    f Hz     BL SPL  ΔSPL(SBG−BL)  BL |Z|  SBG |Z|  BL x mm  SBG x mm");
      for (let i = 0; i < f.length; i += 6) console.log(`    ${f[i]!.toFixed(0).padStart(5)}  ${ref.spl[i]!.toFixed(2).padStart(6)}   ${fmt(dSpl[i]!).padStart(6)}      ${ref.z[i]!.toFixed(2).padStart(6)}  ${r.impedanceOhm[i]!.toFixed(2).padStart(6)}  ${ref.xmm[i]!.toFixed(3).padStart(7)}  ${r.excursionMm[i]!.toFixed(3).padStart(7)}`);
    }
  }
  // Off-axis relative to on-axis (magnitude), cabinet model vs BEM.
  const rowsOut: string[] = [];
  for (const [p, plane] of [["hor", 1], ["ver", 1 + angles.length]] as const) {
    angles.forEach((a, j) => {
      const ours = f.map((_, i) => db(F[plane + j]![i]!) - db(F[0]![i]!));
      const theirs = (ref as unknown as Record<string, Record<string, number[]>>)[p]![a]!;
      const d = f.map((_, i) => ours[i]! - theirs[i]!);
      const lo = c.name === "vented_sub" ? 80 : 20;
      const hi = Math.max(...f.filter((x) => x <= (c.name === "vented_sub" ? 500 : 2000)));
      rowsOut.push(`${p} ${a.padStart(3)}°: rms ${rms(band(f, d, lo, hi)).toFixed(2)} dB, max |Δ| ${Math.max(...band(f, d, lo, hi).map(Math.abs)).toFixed(2)} dB`);
    });
  }
  console.log("  off-axis (rel. on-axis), cabinet diffraction vs BEM:\n    " + rowsOut.join("\n    "));
}
