/**
 * A way's response from its sources: a driver file brought to half space (taking out the baffle
 * it was measured on), and the simulated box joined to the datasheet curve above a splice
 * frequency. The caller then puts the joined curve on the speaker's own baffle (baffleTransfer).
 */
import { baffleTransfer, type Baffle } from "./baffle.ts";
import { wrapDeg } from "./frd.ts";
import { excessDelayMs, interpLog, minimumPhase, unwrap } from "./minphase.ts";

/** A response on a grid: dB and phase (degrees). */
export interface Response {
  f: number[];
  db: number[];
  phaseDeg: number[];
}

/** A response file as read: phase only if it had one. */
export interface FileResponse {
  f: number[];
  db: number[];
  phaseDeg?: number[];
}

/**
 * Where a file was measured: in half space (an infinite baffle), on the IEC baffle (taken as half
 * space: it only differs below ~200 Hz, far under any splice), on a test box's front (its
 * diffraction is taken out), or on this speaker (it already has its baffle: the speaker's baffle
 * model must not be added again).
 */
export type MeasuredOn = "half" | "iec" | "speaker" | { box_w_cm: number; box_h_cm: number; x_cm?: number; y_cm?: number };

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/** The file in half space: a test box's diffraction divided out (magnitude and phase); other kinds as they are. */
export function toHalfSpace(c: FileResponse, on: MeasuredOn, sd_cm2?: number): FileResponse {
  if (typeof on === "string") return c;
  const b: Baffle = {
    width: on.box_w_cm / 100,
    height: on.box_h_cm / 100,
    x: (on.x_cm ?? on.box_w_cm / 2) / 100,
    y: (on.y_cm ?? on.box_h_cm / 2) / 100,
    ...(sd_cm2 ? { sd_cm2 } : {}),
  };
  const h = baffleTransfer(c.f, b);
  return {
    f: c.f,
    db: c.db.map((v, i) => v - 10 * Math.log10(h.re[i]! ** 2 + h.im[i]! ** 2)),
    ...(c.phaseDeg ? { phaseDeg: c.phaseDeg.map((p, i) => wrapDeg(p - deg(Math.atan2(h.im[i]!, h.re[i]!)))) } : {}),
  };
}

/** Raised-cosine weight in log frequency: 0 below lo, 1 above hi. */
function fade(f: number, lo: number, hi: number): number {
  if (f <= lo) return 0;
  if (f >= hi) return 1;
  const t = Math.log(f / lo) / Math.log(hi / lo);
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

export interface SpliceInput {
  /** The simulated box (half space), with the model's own phase. */
  sim: Response;
  /** The datasheet curve, already in half space. */
  sheet: FileResponse;
  /** Where the simulation hands over to the datasheet. */
  spliceHz: number;
  /** Crossfade width (octaves), centred on the splice. Default ⅓. */
  fadeOct?: number;
  /**
   * False: the phase below the splice is the joined curve's minimum phase too, not the simulation's own
   * (a horn, whose path delay would otherwise move the sum with the next way). Default true.
   */
  simPhase?: boolean;
}

export interface Spliced extends Response {
  /** dB added to the datasheet curve to meet the simulation. */
  levelShiftDb: number;
  /** "joined": minimum phase of the joined magnitude; "sheet": the file's phase above the splice (its delay taken out). */
  phaseFrom: "joined" | "sheet";
}

/**
 * Join the simulation to the datasheet above the splice, on the simulation's grid:
 * 1. level: the datasheet curve is moved to the simulation's level over the ⅔ octave below the splice;
 * 2. magnitude: crossfaded in dB over `fadeOct` around the splice;
 * 3. phase: minimum phase of the whole joined magnitude, unless the datasheet has its own phase,
 *    which is then kept above the splice (with its time of flight taken out) and faded in. Below the
 *    splice it follows the simulation's own phase (unless `simPhase` is false).
 *
 * The minimum phase alone can't give the bottom: it depends on the level below the grid's first point
 * (5 Hz), which it has to guess, and was several ms of group delay off (#1718). The simulation's own
 * magnitude gets the same guess, so its exact phase less its minimum phase is what's missing.
 */
export function spliceSource(p: SpliceInput): Spliced {
  const { sim, sheet, spliceHz } = p;
  const half = (p.fadeOct ?? 1 / 3) / 2;
  const lo = spliceHz * 2 ** -half;
  const hi = spliceHz * 2 ** half;
  const sheetDb = Array.from(interpLog(sheet.f, sheet.db, sim.f));
  // Level match over the ⅔ octave below the splice, where both should hold.
  let sum = 0;
  let n = 0;
  sim.f.forEach((f, i) => {
    if (f >= spliceHz * 2 ** (-2 / 3) && f <= spliceHz && f >= sheet.f[0]!) {
      sum += sim.db[i]! - sheetDb[i]!;
      n++;
    }
  });
  const shift = n > 0 ? sum / n : 0;
  const db = sim.f.map((f, i) => {
    const w = fade(f, lo, hi);
    return (1 - w) * sim.db[i]! + w * (sheetDb[i]! + shift);
  });
  const joined = Array.from(minimumPhase(sim.f, db, sim.f), deg);
  // What the simulation's phase has on top of its own minimum phase, with the whole turns and the
  // delay it has at the splice taken out (the model places its cone a few cm back), so it meets
  // the joined curve's phase there.
  const own = p.simPhase ?? true;
  const simMp = own ? minimumPhase(sim.f, sim.db, sim.f) : null;
  const extra = Array.from(unwrap(sim.phaseDeg.map((d, i) => (simMp ? rad(d) - simMp[i]! : 0))), deg);
  const k = sim.f.findIndex((f) => f >= spliceHz);
  const at = k < 0 ? sim.f.length - 1 : k;
  const turns = Math.round(extra[at]! / 360) * 360;
  const lag = (extra[at]! - turns) / sim.f[at]!;
  const mp = sim.f.map((f, i) => joined[i]! + (1 - fade(f, lo, hi)) * (extra[i]! - turns - lag * f));
  if (!sheet.phaseDeg) return { f: sim.f, db, phaseDeg: mp.map(wrapDeg), levelShiftDb: shift, phaseFrom: "joined" };
  // The file's phase, its time of flight removed, lined up with the joined minimum phase at the splice.
  const delay = excessDelayMs(sheet.f, sheet.db, sheet.phaseDeg, [Math.max(sheet.f[0]! * 2, spliceHz / 2), Math.min(sheet.f[sheet.f.length - 1]! / 1.5, spliceHz * 8)]) ?? 0;
  const raw = unwrap(sheet.phaseDeg.map((d, i) => rad(d) + 2 * Math.PI * sheet.f[i]! * (delay / 1000)));
  const sheetPh = Array.from(interpLog(sheet.f, Array.from(raw, deg), sim.f));
  const mpU = Array.from(unwrap(mp.map(rad)), deg);
  const offset = Math.round((mpU[at]! - sheetPh[at]!) / 360) * 360;
  const phaseDeg = sim.f.map((f, i) => {
    const w = fade(f, lo, hi);
    return wrapDeg((1 - w) * mpU[i]! + w * (sheetPh[i]! + offset));
  });
  return { f: sim.f, db, phaseDeg, levelShiftDb: shift, phaseFrom: "sheet" };
}

/**
 * The phase a magnitude-only impedance file carries: a driver's impedance is minimum phase, so its
 * phase follows from |Z| (a datasheet's traced curve, a ZMA with no phase column). Pairing such a
 * magnitude with another model's phase gives a load no driver has (#1130).
 */
export function zPhaseFromMagnitude(f: ArrayLike<number>, ohm: ArrayLike<number>, grid: ArrayLike<number>): number[] {
  // Worked out on the admittance 1/Z (minimum phase too): its top end falls, and minimumPhase carries
  // a falling slope on past the last point, where a rising |Z| would be held flat and lose phase.
  const db = Array.from(ohm, (v) => -20 * Math.log10(Math.max(v, 1e-6)));
  return Array.from(minimumPhase(f, db, grid), (r) => -deg(r));
}

/**
 * Impedance: the simulated (in-box) curve below `joinHz` (about 3 × Fs), the file above, crossfaded
 * over ⅓ octave. A file with a phase column gives its phase above the join; one without gets the
 * minimum phase of the joined magnitude there (`zPhaseFromMagnitude`).
 */
export function joinImpedance(sim: { f: number[]; ohm: number[]; phaseDeg: number[] }, file: { f: number[]; ohm: number[]; phaseDeg?: number[] }, joinHz: number): { f: number[]; ohm: number[]; phaseDeg: number[] } {
  const lo = joinHz * 2 ** (-1 / 6);
  const hi = joinHz * 2 ** (1 / 6);
  const fm = interpLog(file.f, file.ohm.map((v) => Math.log(v)), sim.f);
  const ohm = sim.f.map((f, i) => {
    const w = fade(f, lo, hi);
    return Math.exp((1 - w) * Math.log(sim.ohm[i]!) + w * fm[i]!);
  });
  const fp = file.phaseDeg ? interpLog(file.f, file.phaseDeg, sim.f) : zPhaseFromMagnitude(sim.f, ohm, sim.f);
  return {
    f: sim.f,
    ohm,
    phaseDeg: sim.f.map((f, i) => {
      const w = fade(f, lo, hi);
      return (1 - w) * sim.phaseDeg[i]! + w * fp[i]!;
    }),
  };
}

/** Default splice: where one cone's ka = 1 (c / 2πa), the box model's honest limit. */
export const defaultSpliceHz = (sd_cm2: number, c = 343.2) => c / (2 * Math.PI * Math.sqrt(sd_cm2 / 1e4 / Math.PI));
