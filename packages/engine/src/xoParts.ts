/**
 * What the makers of a passive crossover's parts agree on: E-series values, a coil's usual DC
 * resistance, and the parts that aren't the filter itself (a level's L-pad, a Zobel, a baffle step
 * part). Used by the web app's starting points and by the crossover tuner (xoTune.ts), so both
 * build and read the same networks.
 */
import type { Part } from "./circuit/parts.ts";

/** A typical air-core coil's DC resistance (Ω) for its inductance (mH): about 18 AWG. */
export const estimatedDcr = (mH: number) => Number((0.45 * mH ** 0.6).toFixed(2));

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const E48 = [1, 1.05, 1.1, 1.15, 1.21, 1.27, 1.33, 1.4, 1.47, 1.54, 1.62, 1.69, 1.78, 1.87, 1.96, 2.05, 2.15, 2.26, 2.37, 2.49, 2.61, 2.74, 2.87, 3.01, 3.16, 3.32, 3.48, 3.65, 3.83, 4.02, 4.22, 4.42, 4.64, 4.87, 5.11, 5.36, 5.62, 5.9, 6.19, 6.49, 6.81, 7.15, 7.5, 7.87, 8.25, 8.66, 9.09, 9.53];

/** The series of values resistors and capacitors are sold in (IEC 60063). */
export type Series = "E12" | "E24" | "E48";
const SERIES: Record<Series, readonly number[]> = { E12, E24, E48 };

/** The nearest value in an E series (by ratio). */
export function roundE(v: number, series: Series): number {
  if (!(v > 0)) return v;
  const list = SERIES[series];
  const dec = 10 ** Math.floor(Math.log10(v));
  let best = v;
  let err = Infinity;
  for (const m of [...list.map((x) => x * dec), 10 * dec]) {
    const e = Math.abs(Math.log(v / m));
    if (e < err) {
      err = e;
      best = m;
    }
  }
  return Number(best.toPrecision(3));
}

/** The next value up (`dir` 1) or down (−1) an E series from `v`, itself one of its values. */
export function stepE(v: number, series: Series, dir: 1 | -1): number {
  // Past the half-way point to the neighbour, whichever series: E12's steps are ×1.21, E24's ×1.10, E48's ×1.05.
  const ratio = { E12: 1.21, E24: 1.1, E48: 1.05 }[series];
  for (const k of [1, 1.3, 1.6]) {
    const next = roundE(v * ratio ** (dir * k), series);
    if (dir > 0 ? next > v * 1.001 : next < v * 0.999) return next;
  }
  return v;
}

/**
 * The nearest value coils are sold in (mH): every 0.1 mH from 0.3 to 1 mH, E12 below and above.
 */
export function snapCoil(mH: number): number {
  if (!(mH > 0)) return mH;
  if (mH >= 0.3 && mH <= 1) return Number((Math.round(mH * 10) / 10).toFixed(1));
  // Just under 0.3 mH, E12's nearest is 0.33: past the size next to it here.
  return mH < 0.3 ? Math.min(0.3, roundE(mH, "E12")) : roundE(mH, "E12");
}

/** The nearest value a part is sold in: capacitors and resistors on the series, coils `snapCoil`. */
export const snapValue = (v: number, key: "R" | "L" | "C", series: Series): number => (key === "L" ? snapCoil(v) : roundE(v, series));

/** The next value a part is sold in, up or down from any `v`: the arrow keys on a field that snaps. */
export function stepSold(v: number, key: "R" | "L" | "C", series: Series, dir: 1 | -1): number {
  const at = snapValue(v, key, series);
  if (dir > 0 ? at > v * (1 + 1e-9) : at < v * (1 - 1e-9)) return at;
  return key === "L" ? stepCoil(at, dir) : stepE(at, series, dir);
}

/** A part with every value on one it is sold in. A coil's DCR goes with its size, the same wire; one that stays keeps it. */
export function snapPart(p: Part, series: Series): Part {
  const L = p.L ? snapCoil(p.L) : p.L;
  return {
    ...p,
    ...(p.R ? { R: roundE(p.R, series) } : {}),
    ...(p.L ? { L: L!, ...(p.rL && L !== p.L ? { rL: Number((p.rL * (L! / p.L) ** 0.6).toFixed(2)) } : {}) } : {}),
    ...(p.C ? { C: roundE(p.C, series) } : {}),
  };
}

/** How many of a network's values aren't on ones parts are sold in. */
export const offSeries = (parts: readonly Part[], series: Series): number =>
  parts.reduce((n, p) => n + (["R", "L", "C"] as const).filter((k) => p[k] && Math.abs(snapValue(p[k]!, k, series) / p[k]! - 1) > 1e-6).length, 0);

/** The coil sizes next to `mH` (itself one snapCoil gives). */
export function stepCoil(mH: number, dir: 1 | -1): number {
  if (dir > 0 ? mH >= 0.3 && mH < 0.999 : mH > 0.31 && mH <= 1.001) return Number((mH + dir * 0.1).toFixed(1));
  // 0.27 is the size below 0.3; 1.2 the one above 1.
  if (dir < 0 && mH <= 0.31 && mH >= 0.299) return 0.27;
  if (dir > 0 && mH >= 0.269 && mH < 0.3) return 0.3;
  return stepE(mH, "E12", dir);
}

/** A Zobel: a resistor and a capacitor in series, across the way. */
export const isZobel = (p: Part) => p.pos === "shunt" && p.kind === "RC";

/** A baffle step part (the web app's bscPart): a coil with a resistor across it, in line, with no capacitor. */
export const isBsc = (p: Part) => p.pos === "series" && p.kind === "RLCp" && !(p.C! > 0.001);

/** An L-pad's loss (dB, ≤ 0) into a resistive load z: Rs in line, then Rp across the driver. */
export function lPadDb(rs: number, rp: number, z: number): number {
  const zl = rp > 0 ? (rp * z) / (rp + z) : z;
  return 20 * Math.log10(zl / (rs + zl));
}

/**
 * Where a way's L-pad starts (its in-line R), or −1: the last in-line R followed by an R across,
 * with no filter coil or capacitor after it (Zobels, notches, traps or shelves after it still let
 * it count: projects saved before #1047 put added parts after the pad). A locked resistor is a part of its
 * own, never one of a pad's: a level or a tune would replace it (#1947).
 */
export function padAt(network: readonly Part[]): number {
  const filter = (p: Part) => (p.kind === "L" || p.kind === "C") && !p.off;
  const free = (p: Part) => !p.off && !p.lock;
  for (let k = network.length - 2; k >= 0; k--) {
    const p = network[k]!;
    const rp = network[k + 1]!;
    if (filter(p) || filter(rp)) return -1;
    if (free(p) && free(rp) && p.pos === "series" && p.kind === "R" && rp.pos === "shunt" && rp.kind === "R") return k;
  }
  return -1;
}

/** Below this cut (dB) no L-pad is built: the level stays a trim. */
export const PAD_FROM_DB = -0.5;

/** Where a new L-pad goes: before the trailing Zobels (next to the driver). */
export function padPlace(network: readonly Part[]): number {
  let cut = network.length;
  while (cut > 0 && network[cut - 1]!.pos === "shunt" && network[cut - 1]!.kind === "RC" && !network[cut - 1]!.off) cut--;
  return cut;
}

/**
 * A way's network and trim for a total level (dB): a cut becomes an L-pad of `series` resistors before
 * the driver (and its Zobels), sized for the way's impedance z in its passband; what the rounding
 * leaves, or a boost (a resistor can't add level), stays as the way's trim.
 */
export function withLevel(network: readonly Part[], levelDb: number, z: number, series: Series = "E24"): { network: Part[]; level_db: number } {
  const k = padAt(network);
  const cut = padPlace(network);
  const head = k < 0 ? network.slice(0, cut) : network.slice(0, k);
  const zobels = k < 0 ? network.slice(cut) : network.slice(k + 2);
  if (!(levelDb <= PAD_FROM_DB) || !(z > 0)) return { network: [...head, ...zobels], level_db: Math.round(levelDb * 10) / 10 };
  const a = 10 ** (levelDb / 20);
  const rs = roundE(z * (1 - a), series);
  const rp = roundE((z * a) / (1 - a), series);
  const got = lPadDb(rs, rp, z);
  return {
    network: [...head, { pos: "series", kind: "R", R: rs }, { pos: "shunt", kind: "R", R: rp }, ...zobels],
    level_db: Math.round((levelDb - got) * 10) / 10,
  };
}

/** A network without its L-pad (the level's two resistors): what a starting point is compared by (#1124). */
export function withoutPad(network: readonly Part[]): Part[] {
  const k = padAt(network);
  return k < 0 ? network.slice() : [...network.slice(0, k), ...network.slice(k + 2)];
}
