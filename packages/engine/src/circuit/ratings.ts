/**
 * What the crossover's parts and the amplifier go through: each part's average power with music,
 * the peak voltage on capacitors and peak current in coils, and how hard the speaker is to drive.
 */
import type { Complex } from "../complex.ts";
import { solveCircuit, type Netlist } from "./mna.ts";
import { partZ, type Part } from "./parts.ts";

/**
 * Share of a signal's power at each frequency of a log grid (sums to 1). "pink": equal power per
 * octave across the grid, music's usual long-term spectrum before any programme shaping.
 */
export function spectrumWeights(freqs: readonly number[], kind: "pink" = "pink"): number[] {
  void kind;
  const n = freqs.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  // Each point stands for the band halfway (in log) to its neighbours.
  const lf = freqs.map((f) => Math.log(f));
  const widths = lf.map((_, i) => ((i < n - 1 ? lf[i + 1]! : lf[i]!) - (i > 0 ? lf[i - 1]! : lf[i]!)) / 2);
  const total = widths.reduce((a, b) => a + b, 0);
  return widths.map((x) => x / total);
}

export interface PartStress {
  /** Index in the ladder. */
  part: number;
  /** Average power (W) with music at the given drive. */
  powerW: number;
  /** Highest peak voltage across it (V) with a sine at the full drive, and where. */
  vPeak: number;
  vPeakHz: number;
  /** Highest peak current through it (A) with a sine at the full drive, and where. */
  iPeak: number;
  iPeakHz: number;
}

const mag2 = (z: Complex) => z.re * z.re + z.im * z.im;

/**
 * Every part's stress with the amplifier at `volts` RMS (its rated power into the speaker's nominal
 * impedance: √(P·R)), behind rg, into the bank's impedance `zl(f)`. Music: the drive spread over the
 * grid by `spectrumWeights`. Peaks: a sine at the full drive at each frequency (the worst case a
 * test tone or a loud narrow-band passage reaches).
 */
export function partStresses(net: Netlist, parts: readonly Part[], freqs: readonly number[], zl: (f: number) => Complex, rg: number, volts: number): PartStress[] {
  const weights = spectrumWeights(freqs);
  const out = new Map<number, PartStress>();
  for (const b of net.branches) if (b.part !== undefined) out.set(b.part, { part: b.part, powerW: 0, vPeak: 0, vPeakHz: 0, iPeak: 0, iPeakHz: 0 });
  const vPk = volts * Math.SQRT2;
  freqs.forEach((f, k) => {
    const w = 2 * Math.PI * f;
    const s = solveCircuit(net, w, zl(f), rg);
    net.branches.forEach((b, j) => {
      if (b.part === undefined) return;
      const st = out.get(b.part)!;
      const i = s.i[j]!;
      const z = partZ(parts[b.part]!, w);
      const i2 = mag2(i);
      st.powerW += weights[k]! * volts * volts * i2 * z.re;
      const vp = vPk * Math.sqrt(i2 * mag2(z));
      const ip = vPk * Math.sqrt(i2);
      if (vp > st.vPeak) [st.vPeak, st.vPeakHz] = [vp, f];
      if (ip > st.iPeak) [st.iPeak, st.iPeakHz] = [ip, f];
    });
  });
  return [...out.values()].sort((a, b) => a.part - b.part);
}

/**
 * Equivalent peak dissipation resistance (EPDR) of a load: the resistor that would heat a class-B
 * amplifier's output devices as much at their worst moment. Rails ±1 V: an output v = Vp·sin φ into
 * |Z|∠θ draws i = Vp/|Z|·sin(φ − θ); the device conducting dissipates (1 − v)·i. A resistor R peaks
 * at 1/(4R), so EPDR = 1 / (4·peak). Equal to R for a resistor, lower as the phase angle grows.
 */
/** EPDR of a 1 Ω load at phase angle θ (EPDR scales with |Z|), by search: see epdr. */
function epdrUnit(th: number): number {
  // For a given φ the dissipation (v − v²·sin φ)·sin(φ − θ) is a parabola in v: its best v on
  // (0, 1] is 1/(2 sin φ) when that's below 1, else the full swing. That leaves a 1-D search over φ,
  // coarse then refined around the best step.
  const at = (phi: number) => {
    const c = Math.sin(phi - th);
    if (c <= 0) return 0;
    const s = Math.sin(phi);
    const v = s > 0.5 ? 1 / (2 * s) : 1;
    return (v - v * v * s) * c;
  };
  const N = 720;
  let best = 0;
  let bestPhi = 0;
  for (let b = 0; b < N; b++) {
    const phi = (b / N) * 2 * Math.PI;
    const p = at(phi);
    if (p > best) [best, bestPhi] = [p, phi];
  }
  let lo = bestPhi - (2 * Math.PI) / N;
  let hi = bestPhi + (2 * Math.PI) / N;
  for (let k = 0; k < 40; k++) {
    const a1 = lo + (hi - lo) / 3;
    const a2 = hi - (hi - lo) / 3;
    if (at(a1) < at(a2)) lo = a1;
    else hi = a2;
  }
  best = Math.max(best, at((lo + hi) / 2));
  return 1 / (4 * best);
}

/** epdrUnit every 0.1° from −90° to 90°, built on first use (EPDR is |Z| times a function of the phase alone). */
let UNIT: Float64Array | null = null;
const STEPS = 1800;

export function epdr(z: Complex): number {
  const m = Math.hypot(z.re, z.im);
  const th = Math.atan2(z.im, z.re);
  // A passive load stays within ±90°; anything past (rounding) is searched directly.
  if (Math.abs(th) > Math.PI / 2) return m * epdrUnit(th);
  if (!UNIT) UNIT = Float64Array.from({ length: STEPS + 1 }, (_, k) => epdrUnit(-Math.PI / 2 + (k / STEPS) * Math.PI));
  const x = ((th + Math.PI / 2) / Math.PI) * STEPS;
  const k = Math.min(STEPS - 1, Math.floor(x));
  const t = x - k;
  return m * (UNIT[k]! * (1 - t) + UNIT[k + 1]! * t);
}

/** The lowest EPDR across frequencies, and where. */
export function hardestLoad(freqs: readonly number[], z: (f: number) => Complex): { epdr: number; hz: number } {
  let best = { epdr: Infinity, hz: 0 };
  for (const f of freqs) {
    const e = epdr(z(f));
    if (e < best.epdr) best = { epdr: e, hz: f };
  }
  return best;
}

/**
 * Where a network makes a cone move more than it would without it (a series capacitor ringing
 * with the driver's impedance peak just below the crossover): the largest ratio of the two
 * excursion curves, where the driven excursion is a meaningful share of Xmax. Null when it
 * never rises by more than `minRatio`.
 */
export function excursionPeak(freqs: ArrayLike<number>, withNet: ArrayLike<number>, without: ArrayLike<number>, xmax_mm: number, minRatio = 1.3, minShare = 0.25): { hz: number; ratio: number; mm: number } | null {
  let best: { hz: number; ratio: number; mm: number } | null = null;
  for (let k = 0; k < freqs.length; k++) {
    const a = withNet[k]!;
    const b = without[k]!;
    if (!(b > 0) || a < minShare * xmax_mm) continue;
    const r = a / b;
    if (r >= minRatio && (!best || r > best.ratio)) best = { hz: freqs[k]!, ratio: r, mm: a };
  }
  return best;
}
