/**
 * Fill in a tweeter's missing moving mass from the maker's own data package: the voice-coil
 * model (Le + L2 ∥ R2) fitted to its impedance file (.zma), and Mms from the on-axis response
 * file's (.frd) passband sensitivity at 2.83 V / 1 m with Re, Fs, Qes and Sd:
 *
 *   η0 = 10^((SPL − 112.1) / 10) · Re / 8      (half space, 1 W into 8 Ω = 2.83 V)
 *   η0 = ρ · Fs · Sd² / (c · Qes · Mms)        (η0 = ρ Bl² Sd² / (2π c Re Mms²) with Bl² = 2π Fs Mms Re / Qes)
 *
 * Bl then follows from Qes. Fs, Qms, Qes and Re stay the maker's. Usage:
 *   node … fit-tweeters.ts <dir with one folder per model> [--write]
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fitImpedance, impedanceFitError, parseImpedance } from "../../engine/src/impedance.ts";
import { parseCurve } from "../../engine/src/measured.ts";
import { unpackCurve } from "../../engine/src/curveCodec.ts";

const RHO = 1.18, C = 345;
/** The schema's lowest plausible Mms (g). */
const MIN_MMS_G = 0.05;
/** Mms (kg) of a piston whose half-space sensitivity is `spl` dB at 2.83 V / 1 m, from Re, Fs, Qes and Sd (m²). */
export function massFromSensitivity(spl: number, re: number, fs: number, qes: number, sd_m2: number): number {
  const eta = 10 ** ((spl - 112.1) / 10) * (re / 8);
  return (RHO * fs * sd_m2 * sd_m2) / (C * qes * eta);
}

/** The half-space sensitivity (dB, 2.83 V / 1 m) a piston of this Mms (kg), Re, Fs, Qes and Sd (m²) has: the inverse. */
export function sensitivityOf(mms: number, re: number, fs: number, qes: number, sd_m2: number): number {
  const bl2 = (2 * Math.PI * fs * mms * re) / qes;
  const eta = (RHO / (2 * Math.PI * C)) * (bl2 * sd_m2 * sd_m2) / (re * mms * mms);
  return 112.1 + 10 * Math.log10(eta * (8 / re));
}

if (import.meta.main) main();

function main() {
const dir = process.argv[2]!;
const write = process.argv.includes("--write");

function find(root: string, re: RegExp): string | null {
  for (const n of readdirSync(root)) {
    const p = join(root, n);
    if (statSync(p).isDirectory()) {
      const f = find(p, re);
      if (f) return f;
    } else if (re.test(n)) return p;
  }
  return null;
}

/** Packages whose response files aren't the model's own: the coil is fitted, the mass left out. */
const NOT_ITS_OWN: Record<string, string> = {
  "ND25FN-4": "its data package's response files are the ND25FA-4's",
  "DC28FS-8": "its response curves (94.8 dB) and its stated sensitivity (89 dB) disagree by 6 dB",
};
/** Packages whose response file is about 6 dB above the same driver's datasheet curve and stated sensitivity: the traced curve gives the level. */
const SHEET_LEVEL = new Set(["DC28FT-8"]);

const rows: string[] = [];
for (const model of readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort()) {
  const file = join("drivers/dayton-audio", `${model.toLowerCase()}.json`);
  const d = JSON.parse(readFileSync(file, "utf8"));
  const ts = d.ts;
  const zma = find(join(dir, model), /\.zma$/i);
  const frd = find(join(dir, model), /@0(all)?\.frd$/i);
  if (!zma || !frd) {
    rows.push(`${model}: missing ${zma ? "" : "zma "}${frd ? "" : "frd"}`);
    continue;
  }
  const z = parseImpedance(readFileSync(zma, "utf8"));
  const coil = fitImpedance(z, ts.re, { inductance: "lr2", holdTs: true });
  const plain = fitImpedance(z, ts.re);
  const err = impedanceFitError(z, { ...coil }, 200, 20000);
  const sheet = SHEET_LEVEL.has(model);
  const spl = sheet ? unpackCurve(d.traced.frd).curve : parseCurve(readFileSync(frd, "utf8"), "spl");
  const lo = Math.max(2.5 * ts.fs, 2500), hi = 8000;
  const band = spl.f.flatMap((f, k) => (f >= lo && f <= hi ? [spl.v[k]!] : [])).sort((a, b) => a - b);
  const sens = band[Math.floor(band.length / 2)]!;
  const sd = ts.sd_cm2 * 1e-4;
  const mms = massFromSensitivity(sens, ts.re, ts.fs, ts.qes, sd); // kg
  const bl = Math.sqrt((2 * Math.PI * ts.fs * mms * ts.re) / ts.qes);
  const vas = RHO * C * C * sd * sd / ((2 * Math.PI * ts.fs) ** 2 * mms) * 1000;
  rows.push(
    `${model}: fit Fs ${plain.fs.toFixed(0)} (db ${ts.fs}) Qms ${plain.qms.toFixed(2)} (${ts.qms}) Qes ${plain.qes.toFixed(2)} (${ts.qes}) | Le ${coil.le_mh.toFixed(3)} L2 ${coil.l2_mh?.toFixed(3)} R2 ${coil.r2_ohm?.toFixed(1)} (db Le ${ts.le_mh}) err ${(err * 100).toFixed(1)} % | SPL ${sens.toFixed(1)} dB ${lo.toFixed(0)}–${hi} Hz → Mms ${(mms * 1000).toFixed(3)} g, Bl ${bl.toFixed(2)}, Vas ${vas.toFixed(4)} L`,
  );
  const r3 = (x: number) => Number(x.toPrecision(3));
  // A mass below the schema's 0.05 g means the response file's level isn't the bare dome's
  // (a faceplate or waveguide adds gain): fitting it would give a mass no dome has.
  const own = NOT_ITS_OWN[model] ?? (mms * 1000 < MIN_MMS_G ? `the mass its response level gives (${(mms * 1000).toFixed(3)} g) is below any dome's, so the response file carries gain the T/S model can't` : undefined);
  if (own) {
    rows.push(`${model}: coil only (${own})`);
    if (write) {
      d.ts = { ...ts, le_mh: r3(coil.le_mh), l2_mh: r3(coil.l2_mh!), r2_ohm: r3(coil.r2_ohm!) };
      d.notes = `Le, L2 and R2 fitted to Dayton Audio's impedance file (.zma). No Mms: ${own}, so it plays its files only.`;
      writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
    }
    continue;
  }
  if (write) {
    d.ts = { ...ts, le_mh: r3(coil.le_mh), l2_mh: r3(coil.l2_mh!), r2_ohm: r3(coil.r2_ohm!), mms_g: r3(mms * 1000), bl: r3(bl) };
    d.notes = `Le, L2 and R2 fitted to Dayton Audio's impedance file (.zma); Mms from the ${sheet ? "datasheet's on-axis curve" : "on-axis response file's sensitivity"} (${sens.toFixed(1)} dB, 2.83 V / 1 m, ${(lo / 1000).toFixed(1)}–8 kHz) with Re, Fs, Qes and Sd, and Bl from Qes. Fs, Qms, Qes and Re are Dayton's.`;
    writeFileSync(file, JSON.stringify(d, null, 2) + "\n");
  }
}
console.log(rows.join("\n"));
}
