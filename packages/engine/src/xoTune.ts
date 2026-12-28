/**
 * The crossover tuner: takes a textbook network for each way (its parts, in order) and moves the
 * coils' and capacitors' values, each way's polarity and the levels until the speaker meets a goal
 * better: flat on axis, flat across the listening window, an even spread off axis, or an easy load.
 *
 * What stays as it is: which parts there are and their order, and every part that isn't the filter
 * (Zobels, a baffle step part, anything added). Levels aren't free either: at every step each way
 * sits where Match levels would put it for those parts (wayLevel.ts), so a tuned crossover is
 * already level matched.
 *
 * It can also start from a crossover that is there (`mode: "parts"`): then every resistor, coil and
 * capacitor of every part is free unless the part is locked, off or the way's L-pad, and what has to
 * be beaten is that crossover as it plays, at its own levels and polarities.
 *
 * How it searches: the misses (dB) at every 1/12 octave and in each direction are the residuals of
 * a least-squares problem in the logarithm of the part values, solved by damped Gauss-Newton steps
 * (Levenberg-Marquardt) inside half to twice the textbook value, for the likeliest polarities, each
 * from six fixed starts. The result is then put on values parts are sold in and stepped value
 * by value while that helps. There is no randomness and no clock in here: the same input gives the
 * same parts. A caller with a time limit stops reading `tuneSteps` and keeps the last `best`.
 *
 * Off axis, a driver is a flat piston of its cone area (or its polar files), behind the baffle
 * shaded by it: enough to steer by. The Directivity charts work out the cabinet's edges as well.
 */
import type { Complex } from "./complex.ts";
import { epdr } from "./circuit/ratings.ts";
import { partZ, type Part } from "./circuit/parts.ts";
import { besselJ1 } from "./line.ts";
import { polarGrid, soundPowerWeight, type Plane } from "./spinorama.ts";
import { C_AIR, type Listening, type PlacedDriver } from "./system.ts";
import { matchedLevels } from "./wayLevel.ts";
import { isBsc, isZobel, PAD_FROM_DB, padAt, padPlace, roundE, snapCoil, stepCoil, stepE, withoutPad, type Series } from "./xoParts.ts";

export type TuneGoal = "balanced" | "flat" | "wide" | "even" | "amp";

/** How much each part of the result counts (dB² each, before the guards every goal shares). */
export interface GoalWeights {
  /** On axis, from its own mean. */
  onAxis: number;
  /** The listening window's average (CTA-2034: 0°, ±10° up and down, ±10/20/30° to the sides). */
  window: number;
  /** The window's nine directions one by one, so an average can't hide a hole in one of them. */
  angles: number;
  /** The directivity index (listening window less sound power) against its own smooth trend. */
  spread: number;
  /** The amplifier's load: the hard spots of impedance and phase together, as its equivalent resistance (EPDR). */
  load: number;
}

export const GOAL_WEIGHTS: Record<TuneGoal, GoalWeights> = {
  balanced: { onAxis: 0.6, window: 0.6, angles: 0.4, spread: 0, load: 0.1 },
  flat: { onAxis: 1.4, window: 0.1, angles: 0.1, spread: 0, load: 0 },
  wide: { onAxis: 0.2, window: 0.9, angles: 0.7, spread: 0, load: 0 },
  even: { onAxis: 0.3, window: 0.3, angles: 0.3, spread: 3, load: 0 },
  amp: { onAxis: 0.5, window: 0.4, angles: 0.2, spread: 0, load: 1 },
};

export interface TuneWay {
  /** One driver before the network, on the baffle, on axis (2.83 V); null: the way can't be worked out and keeps its parts. */
  source: Complex[] | null;
  zBank: Complex[] | null;
  /** How much louder the bank plays than one driver (wayLevel.ts), for matching levels. */
  bankGain?: number[];
  /** The input filters in front of the amplifier for this way (EQ, high-pass). */
  input?: Complex[] | null;
  /** Where its drivers sit; each plays `share` × the source. */
  drivers: PlacedDriver[];
  share: number;
  includesTiming?: boolean;
  /** The cone's radius (m), for its spread off axis. */
  radius_m: number;
  /** Measured or published spread: [direction of `tuneDirections(goal)`][tuneGrid(f)], relative to on axis. */
  polar?: Complex[][] | null;
  /** The band its level is matched in (Hz) and its impedance there (Ω), as Match levels takes them. */
  band: [number, number];
  zPass: number;
  /** Its polarity stays (the lowest way, a 2.5-way's second woofer). */
  keepPolarity: boolean;
  /** Where it is high-passed (Hz): the tune mustn't let much more through below than the textbook. */
  highPass: number | null;
  /** It plays, but its parts and polarity stay as they are (its neighbour can't be worked out, so there is nothing to fit it to). */
  fixed?: boolean;
}

export interface TuneInput {
  /** The grid of every curve here (Hz): 48 points an octave (simFrdGrid). */
  f: number[];
  ways: TuneWay[];
  /** The textbook parts, and the polarity they start with; in "parts" mode the ways as they are, with their trims (dB). A locked part keeps its values. */
  start: { network: Part[]; invert: boolean; level_db?: number }[];
  /**
   * "textbook" (or left out): `start` is a starting point, its filter parts are tuned and it is judged at matched
   * levels. "parts": `start` is a crossover someone has; every part is tuned and it is judged as it is.
   */
  mode?: "textbook" | "parts";
  /** The slope the response is aimed at (dB an octave, down is negative); left out: flat. The ways' levels follow it. */
  tilt_db_oct?: number;
  /** The values capacitors and resistors land on; left out: E24. Coils have sizes of their own (snapCoil). */
  series?: Series;
  /** Neighbouring ways, the point they should cross at, and how far (octaves) that may move. */
  crossings: { lower: number; upper: number; hz: number; octaves: number }[];
  listening: Listening;
  /** The front's width (m): what shades a driver behind it. */
  baffle_m: number;
  /** The band the response is judged over (Hz). */
  range: [number, number];
  /** Bands inside it that aren't judged (Hz): where a way that can't be worked out would play. */
  skip?: [number, number][];
  goal: TuneGoal;
  /** The lowest impedance the speaker may reach (Ω). */
  minZ: number;
  /** A level may be an L-pad; false: trims only. */
  pad: boolean;
  /** The amplifier's output and cable resistance (Ω). */
  rg: number;
  /** Leave the values unrounded (tests). */
  exact?: boolean;
}

/** What a crossover does, on the whole grid: the numbers a tune is judged by. */
export interface TuneFigures {
  /** Half the distance from the highest to the lowest point over the range (dB): "±". With a tilt, from that slope. */
  onAxis_pm: number;
  window_pm: number;
  /** RMS from its own mean, or from the tilted line through it (dB). */
  onAxis_rms: number;
  window_rms: number;
  /** The worst single direction of the window and up to 25° up and down (dB RMS), and which. */
  worst_rms: number;
  worst: { plane: Plane; deg: number };
  /** Each of those directions (dB RMS), in the order of `tuneDirections`. */
  each_rms: number[];
  /** The directivity index's RMS off its smooth trend (dB); null unless the goal needs it. */
  spread_rms: number | null;
  minZ: number;
  minEpdr: number;
}

export interface TuneResult {
  networks: Part[][];
  levels_db: number[];
  invert: boolean[];
  before: TuneFigures;
  after: TuneFigures;
  /** False: nothing beat the parts it started from, which are what `networks` holds. */
  improved: boolean;
  /** The weighted score the goal is judged by (dB², lower is better), before and after. */
  score: [number, number];
}

/** How far a value may go from the textbook's, or from the part's that is there (×, either way). */
export const TUNE_SPAN = 2;
/**
 * The sizes a tune of the parts that are there stays between (Ω, mH, µF), however often it is run: each run may go to
 * twice a value, and run after run would end at a 470 µF film capacitor.
 */
export const TUNE_LIMITS: Record<"R" | "L" | "C", readonly [number, number]> = { R: [0.1, 100], L: [0.05, 15], C: [0.1, 220] };
/** Coarse steps of the 48-an-octave grid used while searching: 1/12 octave. */
const STEP = 4;

export interface TuneDirection {
  plane: Plane;
  deg: number;
}

/** The listening window first (on axis is number 0), then 15°, 20° and 25° up and down (guarded, not aimed at); for "even", the rest of the CTA-2034 grid. */
export function tuneDirections(goal: TuneGoal): TuneDirection[] {
  const window: TuneDirection[] = [{ plane: "hor", deg: 0 }];
  for (const deg of [10, -10]) window.push({ plane: "ver", deg });
  for (const deg of [10, -10, 20, -20, 30, -30]) window.push({ plane: "hor", deg });
  for (const deg of [15, -15, 20, -20, 25, -25]) window.push({ plane: "ver", deg });
  if (goal !== "even") return window;
  return [...window, ...polarGrid().filter((g) => !window.some((w) => w.plane === g.plane && w.deg === g.deg))];
}
const WINDOW = 9;
/**
 * The directions no goal may make clearly worse than the textbook: the window and 15°, 20° and 25° up and
 * down. A null between drivers is narrow and its place depends on more than a piston knows: beside it is close enough. */
const GUARDED = 15;

/** The points of the grid the search works on: every 1/12 octave from 20 Hz to 20 kHz. */
export function tuneGrid(f: readonly number[]): number[] {
  const out: number[] = [];
  const k0 = f.findIndex((x) => x >= 20);
  for (let k = k0; k >= 0 && k < f.length && f[k]! <= 20000; k += STEP) out.push(k);
  return out;
}

/** Can the tuner change this part of a starting point? The filter's own coils and capacitors; not Zobels, baffle step parts, pads or parts that are locked or switched off. */
const tunable = (p: Part) => !p.off && !p.lock && (p.kind === "L" || p.kind === "C") && !isZobel(p) && !isBsc(p);

type ValueKey = "R" | "L" | "C";
const KEYS: Record<Part["kind"], readonly ValueKey[]> = { R: ["R"], L: ["L"], C: ["C"], RC: ["R", "C"], RCp: ["R", "C"], RLC: ["R", "L", "C"], RLCp: ["R", "L", "C"] };
/** A value that is there: a baffle step part's capacitor is 0, a trap may have no resistor. */
const there = (p: Part, k: ValueKey) => (p[k] ?? 0) > (k === "C" ? 0.001 : 0);
/** The values of a part the tuner moves. The way's L-pad isn't among the parts it is asked about: Match levels makes that. */
function freeValues(p: Part, mode: TuneInput["mode"]): readonly ValueKey[] {
  if (mode !== "parts") return tunable(p) ? KEYS[p.kind].filter((k) => p[k]! > 0) : [];
  return p.off || p.lock ? [] : KEYS[p.kind].filter((k) => there(p, k));
}

const db = (re: number, im: number) => 10 * Math.log10(re * re + im * im + 1e-30);
/** A miss counts a little more the bigger it is: one 6 dB hole is worse than many 1 dB ripples of the same RMS. */
const stretch = (d: number) => d * Math.sqrt(1 + (d / 3) ** 2);

/** One set of networks, levels and polarities as the evaluator takes it. */
interface Setting {
  networks: Part[][];
  levels_db: number[];
  invert: boolean[];
}

interface WayCurve {
  /** Voltage transfer per frequency, no level. */
  tr: Float64Array;
  ti: Float64Array;
  /** Admittance the network presents. */
  yr: Float64Array;
  yi: Float64Array;
}

/** Everything about the speaker that the network doesn't change, on one grid. */
class Stage {
  readonly n: number;
  readonly dirs: TuneDirection[];
  readonly w: Float64Array;
  readonly inRange: number[];
  private readonly zr: Float64Array[];
  private readonly zi: Float64Array[];
  /** source × input × share × path and spread: [way][dir] re/im. */
  private readonly pr: Float64Array[][];
  private readonly pi: Float64Array[][];
  /** The way's level (dB) before the network, with its bank, and the points of its band. */
  private readonly srcDb: Float64Array[];
  readonly bandK: number[][];
  private readonly fixed = new WeakMap<Part, { r: Float64Array; i: Float64Array }>();
  readonly sp: number[];
  readonly ks: readonly number[];
  readonly input: TuneInput;

  constructor(input: TuneInput, ks: readonly number[]) {
    this.input = input;
    this.ks = ks;
    const n = (this.n = ks.length);
    this.w = Float64Array.from(ks, (k) => 2 * Math.PI * input.f[k]!);
    this.dirs = tuneDirections(input.goal);
    this.sp = this.dirs.map((d) => (d.deg % 10 ? 0 : soundPowerWeight(d.deg)) * (d.deg === 0 || d.deg === 180 ? 2 : 1));
    const [lo, hi] = input.range;
    this.inRange = ks.flatMap((k, j) => (input.f[k]! >= lo && input.f[k]! <= hi && !input.skip?.some(([a, b]) => input.f[k]! >= a && input.f[k]! <= b) ? [j] : []));
    const grid = tuneGrid(input.f);
    const l = input.listening;
    this.zr = input.ways.map((w) => Float64Array.from(ks, (k) => w.zBank?.[k]?.re ?? 8));
    this.zi = input.ways.map((w) => Float64Array.from(ks, (k) => w.zBank?.[k]?.im ?? 0));
    this.srcDb = input.ways.map((w) => Float64Array.from(ks, (k) => (w.source ? db(w.source[k]!.re, w.source[k]!.im) + 20 * Math.log10(w.bankGain?.[k] ?? 1) : NaN)));
    this.bandK = input.ways.map((w) => ks.flatMap((k, j) => (input.f[k]! >= w.band[0] && input.f[k]! <= w.band[1] ? [j] : [])));
    this.pr = input.ways.map(() => this.dirs.map(() => new Float64Array(n)));
    this.pi = input.ways.map(() => this.dirs.map(() => new Float64Array(n)));
    input.ways.forEach((w, i) => {
      if (!w.source) return;
      this.dirs.forEach((dir, d) => {
        const a = (dir.deg * Math.PI) / 180;
        const ux = dir.plane === "hor" ? Math.sin(a) : 0;
        const uy = dir.plane === "ver" ? Math.sin(a) : 0;
        const lx = l.x_cm / 100 + l.distance_m * ux;
        const ly = l.y_cm / 100 - l.distance_m * uy;
        const lz = l.distance_m * Math.cos(a);
        const legs = w.drivers.map((p) => {
          const r = Math.hypot(lx - p.x_cm / 100, ly - p.y_cm / 100, lz + p.offset_mm / 1000);
          const r0 = Math.hypot((l.x_cm - p.x_cm) / 100, (l.y_cm - p.y_cm) / 100, l.distance_m + p.offset_mm / 1000);
          const ref = w.includesTiming ? r0 : l.distance_m;
          return { g: ref / r, dr: r - ref };
        });
        for (let j = 0; j < n; j++) {
          const k = ks[j]!;
          const k0 = this.w[j]! / C_AIR;
          let re = 0;
          let im = 0;
          for (const { g, dr } of legs) {
            re += Math.cos(-k0 * dr) * g;
            im += Math.sin(-k0 * dr) * g;
          }
          let s = w.source![k]!;
          const x = w.input?.[k];
          if (x) s = { re: s.re * x.re - s.im * x.im, im: s.re * x.im + s.im * x.re };
          // The files' spread is given on the search grid: the nearest of its points on the full one.
          const polar = w.polar?.[d]?.[Math.max(0, Math.min(grid.length - 1, Math.round((k - grid[0]!) / STEP)))];
          const D = d === 0 ? { re: 1, im: 0 } : (polar ?? { re: pistonSpread(k0, w.radius_m, dir.deg, input.baffle_m / 2), im: 0 });
          const pr = re * D.re - im * D.im;
          const pi = re * D.im + im * D.re;
          this.pr[i]![d]![j] = w.share * (s.re * pr - s.im * pi);
          this.pi[i]![d]![j] = w.share * (s.re * pi + s.im * pr);
        }
      });
    });
  }

  /** A part's impedance on the grid; kept for the parts the search never changes. */
  private z(p: Part): { r: Float64Array; i: Float64Array } {
    const hit = this.fixed.get(p);
    if (hit) return hit;
    const r = new Float64Array(this.n);
    const i = new Float64Array(this.n);
    for (let j = 0; j < this.n; j++) {
      const z = partZ(p, this.w[j]!);
      r[j] = z.re;
      i[j] = z.im;
    }
    const out = { r, i };
    if (p.kind !== "L" && p.kind !== "C" && p.kind !== "R") this.fixed.set(p, out);
    return out;
  }

  /** Way i through `parts`: the ladder of circuit/parts.ts, one part at a time over the whole grid. */
  through(i: number, parts: readonly Part[]): WayCurve {
    const n = this.n;
    const vr = new Float64Array(n).fill(1);
    const vi = new Float64Array(n);
    const ir = new Float64Array(n);
    const ii = new Float64Array(n);
    const zr = this.zr[i]!;
    const zi = this.zi[i]!;
    for (let j = 0; j < n; j++) {
      const m = zr[j]! * zr[j]! + zi[j]! * zi[j]!;
      ir[j] = zr[j]! / m;
      ii[j] = -zi[j]! / m;
    }
    for (let q = parts.length - 1; q >= 0; q--) {
      const p = parts[q]!;
      if (p.off) continue;
      const simple = p.kind === "L" || p.kind === "C" || p.kind === "R";
      const z = simple ? null : this.z(p);
      const R = p.kind === "R" ? Math.max(p.R ?? 0, 1e-9) : p.kind === "L" ? (p.rL ?? 0) : 0;
      const L = p.kind === "L" ? Math.max((p.L ?? 0) / 1000, 1e-15) : 0;
      const C = p.kind === "C" ? Math.max(p.C ?? 0, 1e-9) / 1e6 : 0;
      for (let j = 0; j < n; j++) {
        const w = this.w[j]!;
        const a = z ? z.r[j]! : R;
        const b = z ? z.i[j]! : C ? -1 / (w * C) : w * L;
        if (p.pos === "series") {
          const x = ir[j]! * a - ii[j]! * b;
          const y = ir[j]! * b + ii[j]! * a;
          vr[j]! += x;
          vi[j]! += y;
        } else {
          const m = a * a + b * b;
          const x = (vr[j]! * a + vi[j]! * b) / m;
          const y = (vi[j]! * a - vr[j]! * b) / m;
          ir[j]! += x;
          ii[j]! += y;
        }
      }
    }
    const tr = new Float64Array(n);
    const ti = new Float64Array(n);
    const yr = new Float64Array(n);
    const yi = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const m = vr[j]! * vr[j]! + vi[j]! * vi[j]!;
      tr[j] = vr[j]! / m;
      ti[j] = -vi[j]! / m;
      // I ÷ V at the input.
      yr[j] = (ir[j]! * vr[j]! + ii[j]! * vi[j]!) / m;
      yi[j] = (ii[j]! * vr[j]! - ir[j]! * vi[j]!) / m;
    }
    return { tr, ti, yr, yi };
  }

  /** The way's mean level (dB) in its band through `c`; NaN when it has no response. */
  bandLevel(i: number, c: WayCurve): number {
    const ks = this.bandK[i]!;
    let s = 0;
    for (const j of ks) s += this.srcDb[i]![j]! + db(c.tr[j]!, c.ti[j]!);
    return ks.length ? s / ks.length : NaN;
  }

  /** The way's own level (dB) at point j with gain `g` dB. */
  wayDb = (i: number, c: WayCurve, g: number, j: number) => this.srcDb[i]![j]! + db(c.tr[j]!, c.ti[j]!) + g;

  /** Power in each direction at every point, and the amplifier's load, for these curves, gains (dB) and polarities. */
  sum(curves: readonly (WayCurve | null)[], gains: readonly number[], invert: readonly boolean[]): { power: Float64Array[]; zr: Float64Array; zi: Float64Array } {
    const n = this.n;
    const yr = new Float64Array(n);
    const yi = new Float64Array(n);
    for (const c of curves) {
      if (!c) continue;
      for (let j = 0; j < n; j++) {
        yr[j]! += c.yr[j]!;
        yi[j]! += c.yi[j]!;
      }
    }
    const zr = new Float64Array(n);
    const zi = new Float64Array(n);
    const div = new Float64Array(n);
    const rg = this.input.rg;
    for (let j = 0; j < n; j++) {
      const m = yr[j]! * yr[j]! + yi[j]! * yi[j]!;
      zr[j] = yr[j]! / m;
      zi[j] = -yi[j]! / m;
      // |Z ÷ (Z + Rg)|²: the same for every way, so only its size matters.
      div[j] = (zr[j]! ** 2 + zi[j]! ** 2) / ((zr[j]! + rg) ** 2 + zi[j]! ** 2);
    }
    const h = curves.map((c, i) => {
      if (!c || !this.input.ways[i]!.source) return null;
      const g = 10 ** (gains[i]! / 20) * (invert[i] ? -1 : 1);
      return { r: c.tr.map((x) => x * g), i: c.ti.map((x) => x * g) };
    });
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    const power = this.dirs.map((_, d) => {
      re.fill(0);
      im.fill(0);
      h.forEach((x, i) => {
        if (!x) return;
        const pr = this.pr[i]![d]!;
        const pi = this.pi[i]![d]!;
        for (let j = 0; j < n; j++) {
          re[j]! += x.r[j]! * pr[j]! - x.i[j]! * pi[j]!;
          im[j]! += x.r[j]! * pi[j]! + x.i[j]! * pr[j]!;
        }
      });
      const p = new Float64Array(n);
      for (let j = 0; j < n; j++) p[j] = (re[j]! * re[j]! + im[j]! * im[j]!) * div[j]! + 1e-30;
      return p;
    });
    return { power, zr, zi };
  }

  /** The curves (dB, over the range) a sum is judged by. */
  curves(power: readonly Float64Array[]): { singles: Float64Array[]; window: Float64Array; spread: Float64Array | null } {
    const js = this.inRange;
    const singles = power.slice(0, GUARDED).map((p) => Float64Array.from(js, (j) => 10 * Math.log10(p[j]!)));
    const window = Float64Array.from(js, (j) => {
      let s = 0;
      for (let d = 0; d < WINDOW; d++) s += power[d]![j]!;
      return 10 * Math.log10(s / WINDOW);
    });
    let spread: Float64Array | null = null;
    if (power.length > GUARDED) {
      const di = Float64Array.from(js, (j, q) => {
        let s = 0;
        for (let d = 0; d < power.length; d++) s += this.sp[d]! * power[d]![j]!;
        return window[q]! - 10 * Math.log10(s);
      });
      const x = js.map((j) => Math.log2(this.w[j]!));
      spread = offTrend(x, di);
    }
    // A tilted target: what is left once its slope is taken out is judged as a flat one is.
    const tilt = this.input.tilt_db_oct ?? 0;
    if (tilt)
      js.forEach((j, q) => {
        const line = tilt * Math.log2(this.w[j]! / (2 * Math.PI * 1000));
        for (const y of singles) y[q]! -= line;
        window[q]! -= line;
      });
    return { singles, window, spread };
  }
}

/** y less its least-squares quadratic in x. */
function offTrend(x: readonly number[], y: Float64Array): Float64Array {
  const m = x.reduce((a, b) => a + b, 0) / x.length;
  // Orthogonal polynomials by Gram-Schmidt: 1, x, x².
  const basis: Float64Array[] = [];
  const out = Float64Array.from(y);
  for (let p = 0; p < 3; p++) {
    const b = Float64Array.from(x, (v) => (v - m) ** p);
    for (const q of basis) {
      let s = 0;
      for (let k = 0; k < b.length; k++) s += b[k]! * q[k]!;
      for (let k = 0; k < b.length; k++) b[k]! -= s * q[k]!;
    }
    const norm = Math.sqrt(b.reduce((a, v) => a + v * v, 0)) || 1;
    for (let k = 0; k < b.length; k++) b[k]! /= norm;
    basis.push(b);
    let s = 0;
    for (let k = 0; k < b.length; k++) s += out[k]! * b[k]!;
    for (let k = 0; k < b.length; k++) out[k]! -= s * b[k]!;
  }
  return out;
}

/** 2·J₁(x)/x. */
const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);

/**
 * A flat piston of radius `a` at `deg` off its axis against on axis (its sign kept: past the first
 * null a lobe is upside down); from 90° on, its value there shaded by a front of half-width `b`.
 */
export function pistonSpread(k0: number, a: number, deg: number, b: number): number {
  const t = Math.abs(deg);
  const front = jinc(k0 * a * Math.sin((Math.min(t, 90) * Math.PI) / 180));
  if (t <= 90) return front;
  const back = -Math.cos((t * Math.PI) / 180);
  return front / Math.sqrt(1 + (k0 * b * back) ** 2);
}

const mean = (y: Float64Array) => y.reduce((a, b) => a + b, 0) / (y.length || 1);
const rms = (y: Float64Array) => {
  const m = mean(y);
  return Math.sqrt(y.reduce((a, b) => a + (b - m) ** 2, 0) / (y.length || 1));
};
const plusMinus = (y: Float64Array) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of y) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return (hi - lo) / 2;
};

/** The figures of one crossover on the whole grid. */
function figuresOf(st: Stage, s: Setting): TuneFigures {
  const curves = s.networks.map((net, i) => (st.input.ways[i]!.zBank ? st.through(i, net) : null));
  const { power, zr, zi } = st.sum(curves, s.levels_db, s.invert);
  const c = st.curves(power);
  let minZ = Infinity;
  let minEpdr = Infinity;
  for (let j = 0; j < st.n; j++) {
    minZ = Math.min(minZ, Math.hypot(zr[j]!, zi[j]!));
    minEpdr = Math.min(minEpdr, epdr({ re: zr[j]!, im: zi[j]! }));
  }
  let worst = 0;
  const each = c.singles.map(rms);
  each.forEach((v, d) => {
    if (v > each[worst]!) worst = d;
  });
  return {
    onAxis_pm: plusMinus(c.singles[0]!),
    window_pm: plusMinus(c.window),
    onAxis_rms: each[0]!,
    window_rms: rms(c.window),
    worst_rms: each[worst]!,
    worst: st.dirs[worst]!,
    each_rms: each,
    spread_rms: c.spread ? Math.sqrt(c.spread.reduce((a, b) => a + b * b, 0) / c.spread.length) : null,
    minZ,
    minEpdr,
  };
}

/** The least and the most a value that starts at `at` may become. One that is past a size limit already may only come back towards it. */
function spanOf(at: number, key: ValueKey, mode: TuneInput["mode"]): [number, number] {
  const [lo, hi] = [at / TUNE_SPAN, at * TUNE_SPAN];
  if (mode !== "parts") return [lo, hi];
  const [least, most] = TUNE_LIMITS[key];
  return [Math.min(at, Math.max(lo, least)), Math.max(at, Math.min(hi, most))];
}

/** One value the search moves: which part of which way, and which of its values. */
interface Knob {
  way: number;
  part: number;
  key: ValueKey;
  /** The value it starts from (Ω, mH or µF). */
  at: number;
  /** How far down (≤ 0) and up it may go, as the natural log of value ÷ start. */
  down: number;
  up: number;
}

const SPAN = Math.log(TUNE_SPAN);
const reach = (at: number, key: ValueKey, mode: TuneInput["mode"]) => {
  if (mode !== "parts") return { down: -SPAN, up: SPAN };
  const [lo, hi] = spanOf(at, key, mode);
  return { down: Math.log(lo / at), up: Math.log(hi / at) };
};

/** How far a way's level sits from the others' for a tilt (dB): the slope's own at the middle of its band, about 1 kHz. */
export const tiltAim = (tilt_db_oct: number, [lo, hi]: readonly [number, number]): number => tilt_db_oct * Math.log2(Math.sqrt(lo * hi) / 1000);

const aimOf = (input: TuneInput): number[] => input.ways.map((w) => (input.tilt_db_oct ? tiltAim(input.tilt_db_oct, w.band) : 0));

/** Networks as they play: each way's curve, its trim (dB), and how loud the least loud way is in its band (dB; from the tilt, if there is one). */
interface Played {
  curves: (WayCurve | null)[];
  gains: number[];
  target: number;
}

/** The search's own state: the coarse stage, the parts it starts from, and what it is held to. */
class Search {
  readonly st: Stage;
  readonly knobs: Knob[];
  readonly base: Part[][];
  /** Where each way's own L-pad was ("parts" mode): the new one goes back there. −1: next to the driver. */
  readonly pads: number[];
  /** How far each way's level sits from the others' for the tilt (dB). */
  private readonly aim: number[];
  /** The score of what the tune has to beat. */
  readonly startScore: number;
  private readonly weights: GoalWeights;
  /** The textbook's own numbers the guards compare with. */
  private readonly hard: { below: Map<number, Float64Array>; bass: Map<number, { was: Float64Array; under: number[]; over: number[] }>; target: number; z: number; reach: number; epdr: number; each: number[]; leads: [number, number][]; wish: number; guard: number; window: number };
  /** Curves by way, for the last few networks: a step in one way's part leaves the others as they were. */
  private readonly memo: Map<string, { c: WayCurve; level: number }>[];
  private readonly padMemo: Map<string, { c: WayCurve; level: number }>[];
  readonly input: TuneInput;

  constructor(input: TuneInput, st?: Stage) {
    this.input = input;
    this.st = st ?? new Stage(input, tuneGrid(input.f));
    this.weights = GOAL_WEIGHTS[input.goal];
    this.base = input.start.map((s) => withoutPad(s.network));
    this.pads = input.start.map((s) => (input.mode === "parts" ? padAt(s.network) : -1));
    this.aim = aimOf(input);
    this.memo = input.ways.map(() => new Map());
    this.padMemo = input.ways.map(() => new Map());
    this.knobs = this.base.flatMap((net, way) => (input.ways[way]!.source && input.ways[way]!.zBank && !input.ways[way]!.fixed ? net.flatMap((p, part) => freeValues(p, input.mode).map((key) => ({ way, part, key, at: p[key]!, ...reach(p[key]!, key, input.mode) }))) : []));
    this.hard = { below: new Map(), bass: new Map(), target: -Infinity, z: Infinity, reach: Infinity, epdr: 0, each: [], leads: [], wish: 0.5, guard: 6, window: Infinity };
    const zero = new Float64Array(this.knobs.length);
    const first = this.settle(this.networks(zero));
    // What has to be beaten: a starting point at matched levels, or the crossover that is there exactly as it plays.
    const start = input.mode === "parts" ? this.asItIs() : first;
    const inverted = input.start.map((s) => s.invert);
    const { power, zr, zi } = this.st.sum(start.curves, start.gains, inverted);
    this.hard.z = Math.min(...Array.from(zr, (r, j) => Math.hypot(r, zi[j]!)));
    this.hard.epdr = Math.min(...Array.from(zr, (r, j) => epdr({ re: r, im: zi[j]! })));
    this.hard.each = this.st.curves(power).singles.map(rms);
    this.hard.target = start.target;
    // The most the drivers allow: in a way's own band the speaker is about that way alone, so its lowest impedance there is the ceiling.
    this.hard.reach = Math.min(...input.ways.flatMap((w, i) => (w.source && w.zBank && this.st.bandK[i]!.length ? [Math.min(...this.st.bandK[i]!.map((j) => Math.hypot(w.zBank![this.st.ks[j]!]!.re, w.zBank![this.st.ks[j]!]!.im)))] : [])));
    // A limit far past the drivers' reach must not drown the response: the wish counts at most four times the textbook's own misses.
    const asked = Array.from(zr, (r, j) => Math.max(0, 20 * Math.log10((Math.min(input.minZ, this.hard.reach) * 1.01) / Math.hypot(r, zi[j]!)))).reduce((a, v) => a + 0.25 * v * v, 0);
    const misses = this.weights.onAxis * this.hard.each[0]! ** 2 + this.weights.window * rms(this.st.curves(power).window) ** 2;
    if (asked > 4 * misses && misses > 0) this.hard.wish = 0.5 * Math.sqrt((4 * misses) / asked);
    // Where the ways cross and what each driver is given are held to those parts at matched levels, in either mode: a
    // tweeter that was 6 dB too quiet has to be let up.
    this.hard.leads = this.leads(first.curves, first.gains).map(([a, b]) => [Math.max(0, a), Math.max(0, b)]);
    this.hard.window = rms(this.st.curves(power).window);
    // The guards weigh with the textbook's whole score: a very hard load to begin with mustn't outvote them.
    this.startScore = this.score(this.missesOf(start.curves, start.gains, start.target, inverted));
    this.hard.guard = Math.max(6, Math.sqrt(this.startScore));
    const low = 2 * Math.PI * input.range[0];
    input.ways.forEach((w, i) => {
      const c = first.curves[i];
      if (!c || !w.source) return;
      const was = Float64Array.from(c.tr, (t, j) => db(t, c.ti[j]!) + first.gains[i]!);
      // A way that plays the bass: under the judged band nothing shows in the response, but its cone moves with what
      // it is given there (a low-pass that rang on the box's resonance doubled a woofer's travel). Next to the textbook
      // it gets no more there than over the band's first octave, and 2 dB: louder bass is fine, a peak under it isn't.
      if (w.highPass === null) {
        const js = Array.from(was.keys());
        return void this.hard.bass.set(i, { was, under: js.filter((j) => this.st.w[j]! < low), over: js.filter((j) => this.st.w[j]! >= low && this.st.w[j]! <= 2 * low) });
      }
      // A high-passed way, up to its point: what the textbook would pass with the point as far down as it may move, and
      // 1 dB: a tweeter's cone moves with what gets through here. Further down, the textbook's own and 2 dB.
      const steps = 12 * (input.crossings.find((k) => k.upper === i)?.octaves ?? 0.2);
      const top = 2 * Math.PI * w.highPass;
      this.hard.below.set(
        i,
        was.map((v, j) => {
          if (this.st.w[j]! > top || this.st.w[j]! < top / 6) return Infinity;
          if (this.st.w[j]! <= top / 1.5) return v + 2;
          const at = Math.min(was.length - 1, j + steps);
          const a = Math.floor(at);
          return was[a]! + (was[Math.min(was.length - 1, a + 1)]! - was[a]!) * (at - a) + 1;
        }),
      );
    });
  }

  /** How far past what they may be given under the judged band the bass ways are (dB), point by point. */
  private pastBass(curves: readonly (WayCurve | null)[], gains: readonly number[]): number[] {
    const out: number[] = [];
    for (const [i, { was, under, over }] of this.hard.bass) {
      const c = curves[i];
      if (!c || !under.length) continue;
      const more = (j: number) => db(c.tr[j]!, c.ti[j]!) + gains[i]! - was[j]!;
      const lift = over.length ? Math.max(0, over.reduce((a, j) => a + more(j), 0) / over.length) : 0;
      for (const j of under) out.push(Math.max(0, more(j) - 2 - lift));
    }
    return out;
  }

  /** How far past what it may be given any way is driven (dB), and how much quieter than the textbook the speaker is (dB). */
  costs(nets: readonly Part[][]): { driven: number; quieter: number } {
    const { curves, gains, target } = this.settle(nets);
    let driven = 0;
    for (const [i, most] of this.hard.below) {
      const c = curves[i];
      if (c) for (let j = 0; j < this.st.n; j++) if (most[j]! < Infinity) driven = Math.max(driven, db(c.tr[j]!, c.ti[j]!) + gains[i]! - most[j]!);
    }
    for (const v of this.pastBass(curves, gains)) driven = Math.max(driven, v);
    return { driven, quieter: this.hard.target - target };
  }

  /** The start's networks as they are, with their own pads and trims. */
  private asItIs(): Played {
    const { ways, start } = this.input;
    const curves = start.map((s, i) => (ways[i]!.zBank ? this.st.through(i, s.network) : null));
    const gains = start.map((s) => s.level_db ?? 0);
    const levels = curves.flatMap((c, i) => (c ? [this.st.bandLevel(i, c) + gains[i]! - this.aim[i]!] : [])).filter(Number.isFinite);
    return { curves, gains, target: Math.min(...levels) };
  }

  /** The start's networks with the knobs at x (natural log of value ÷ its start), pads out. A coil's DCR follows its size (∝ L^0.6). */
  networks(x: ArrayLike<number>): Part[][] {
    const out = this.base.map((net) => net.slice());
    this.knobs.forEach((k, q) => {
      const p = out[k.way]![k.part]!;
      out[k.way]![k.part] = withValue(p, k.key, k.at * Math.exp(x[q]!));
    });
    return out;
  }

  private through(memo: Map<string, { c: WayCurve; level: number }>, i: number, net: readonly Part[]) {
    const key = net.map((p) => `${p.R ?? ""},${p.L ?? ""},${p.C ?? ""}`).join(";");
    const hit = memo.get(key);
    if (hit) return hit;
    const c = this.st.through(i, net);
    const v = { c, level: this.st.bandLevel(i, c) };
    if (memo.size >= 6) memo.delete(memo.keys().next().value!);
    memo.set(key, v);
    return v;
  }

  /** Every way at the level Match levels gives it (unrounded): its curve through its pad, and its trim. */
  private settle(nets: readonly Part[][]): Played {
    const { ways, pad } = this.input;
    const plain = nets.map((net, i) => (ways[i]!.zBank ? this.through(this.memo[i]!, i, net) : null));
    const target = Math.min(...plain.flatMap((p, i) => (p && Number.isFinite(p.level) ? [p.level - this.aim[i]!] : [])));
    const gains = nets.map(() => 0);
    const curves = plain.map((p, i) => {
      if (!p) return null;
      if (!Number.isFinite(p.level)) return p.c;
      const by = target + this.aim[i]! - p.level;
      const z = ways[i]!.zPass;
      if (!pad || !(by <= PAD_FROM_DB) || !(z > 0)) {
        gains[i] = by;
        return p.c;
      }
      const a = 10 ** (by / 20);
      const at = this.pads[i]! < 0 ? padPlace(nets[i]!) : this.pads[i]!;
      const net: Part[] = [...nets[i]!.slice(0, at), { pos: "series", kind: "R", R: z * (1 - a) }, { pos: "shunt", kind: "R", R: (z * a) / (1 - a) }, ...nets[i]!.slice(at)];
      const padded = this.through(this.padMemo[i]!, i, net);
      gains[i] = target + this.aim[i]! - padded.level;
      return padded.c;
    });
    return { curves, gains, target };
  }

  /** The misses for networks at the levels Match levels gives them: their squares add up to the score. */
  residuals(nets: readonly Part[][], invert: readonly boolean[], x?: ArrayLike<number>): Float64Array {
    const s = this.settle(nets);
    return this.missesOf(s.curves, s.gains, s.target, invert, x);
  }

  private missesOf(curves: readonly (WayCurve | null)[], gains: readonly number[], target: number, invert: readonly boolean[], x?: ArrayLike<number>): Float64Array {
    const { st, weights: W, input } = this;
    const { power, zr, zi } = st.sum(curves, gains, invert);
    const c = st.curves(power);
    const out: number[] = [];
    const flat = (y: Float64Array, weight: number) => {
      const m = mean(y);
      const k = Math.sqrt(weight / y.length);
      for (const v of y) out.push(k * stretch(v - m));
    };
    flat(c.singles[0]!, W.onAxis);
    if (W.window) flat(c.window, W.window);
    if (W.angles) for (const y of c.singles.slice(0, WINDOW)) flat(y, W.angles / WINDOW);
    // No single direction clearly worse than the textbook has it, whatever the goal gains elsewhere.
    c.singles.forEach((y, d) => out.push(this.hard.guard * Math.max(0, rms(y) - this.hard.each[d]! - (d ? 0.1 : 0))));
    out.push(this.hard.guard * Math.max(0, rms(c.window) - this.hard.window));
    if (W.spread && c.spread) {
      const k = Math.sqrt(W.spread / c.spread.length);
      for (const v of c.spread) out.push(k * stretch(v));
    }
    // The load: never under the limit (nor, where the textbook is already under it, lower than that);
    // for the goals that ask, an easy one.
    const floor = Math.min(input.minZ, this.hard.z) * 1.01;
    // An easy load may not end up harder than it started; the other goals may give up a tenth.
    const hold = input.goal === "amp" ? 1 : 0.9;
    const wished = Math.min(input.minZ, this.hard.reach) * 1.01;
    for (let j = 0; j < st.n; j++) {
      const m = Math.hypot(zr[j]!, zi[j]!);
      const under = Math.max(0, 20 * Math.log10(floor / m));
      const wish = Math.max(0, 20 * Math.log10(wished / m));
      // With its phase: no goal may leave the amplifier a load more than a tenth harder than the textbook's.
      const e = epdr({ re: zr[j]!, im: zi[j]! });
      out.push(10 * under, this.hard.wish * wish, (input.goal === "amp" ? 4 : 1) * Math.max(0, 20 * Math.log10((hold * this.hard.epdr) / e)));
      // An easy load is one with no hard spot: the deeper under the limit, the more it counts (its square).
      if (W.load) out.push(Math.sqrt(W.load) * 0.03 * Math.max(0, 20 * Math.log10((1.2 * input.minZ) / e)) ** 2);
    }
    // Neighbours cross near their point. Where the drivers' own roll-offs already take the textbook past its leeway, no
    // further than that, with a light pull back: dragging the crossing over cost more flatness than it was worth.
    this.leads(curves, gains).forEach((l, k) =>
      l.forEach((v, e) => {
        const was = this.hard.leads[k]![e]!;
        out.push(0.7 * Math.max(0, v - was), 0.1 * Math.max(0, Math.min(v, was)));
      }),
    );
    // No way is given more than it may be where its cone and coil are in reach.
    for (const v of this.pastBass(curves, gains)) out.push(0.2 * this.hard.guard * v);
    for (const [i, most] of this.hard.below) {
      const c1 = curves[i];
      if (c1) for (let j = 0; j < st.n; j++) if (most[j]! < Infinity) out.push(0.2 * this.hard.guard * Math.max(0, db(c1.tr[j]!, c1.ti[j]!) + gains[i]! - most[j]!));
    }
    // Not at the price of loudness: past 1 dB quieter than the textbook it counts, and with the textbook's whole score
    // (a hard load was made easy by padding every way down, 3 dB quieter).
    out.push(0.5 * this.hard.guard * Math.max(0, this.hard.target - 1 - target));
    // Between equals, the values nearest the textbook's.
    if (x) for (let q = 0; q < x.length; q++) out.push(0.01 * x[q]!);
    return Float64Array.from(out);
  }

  /** For each crossing, how far (dB) the wrong way leads at the lower and at the upper end of its leeway (≤ 0: they cross inside it). */
  private leads(curves: readonly (WayCurve | null)[], gains: readonly number[]): [number, number][] {
    const { st, input } = this;
    return input.crossings.map((k) => {
      const a = curves[k.lower];
      const b = curves[k.upper];
      if (!a || !b || !input.ways[k.lower]!.source || !input.ways[k.upper]!.source) return [0, 0];
      // How much louder the upper way is at `hz` (dB): a straight line through the third of an octave around it.
      const lead = (hz: number) => {
        let m = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (let j = 0; j < st.n; j++) {
          const o = Math.log2(st.w[j]! / (2 * Math.PI * hz));
          if (Math.abs(o) > 1 / 6) continue;
          const y = st.wayDb(k.upper, b, gains[k.upper]!, j) - st.wayDb(k.lower, a, gains[k.lower]!, j);
          m++;
          sx += o;
          sy += y;
          sxx += o * o;
          sxy += o * y;
        }
        const d = m * sxx - sx * sx;
        return d > 0 ? (sy * sxx - sx * sxy) / d : 0;
      };
      return [lead(k.hz * 2 ** -k.octaves), -lead(k.hz * 2 ** k.octaves)];
    });
  }

  score = (r: Float64Array) => r.reduce((a, b) => a + b * b, 0);
}

/** The part with one of its values at `v` (Ω, mH or µF); a coil's DCR goes with its size, the same wire. */
function withValue(p: Part, key: ValueKey, v: number): Part {
  if (key !== "L") return { ...p, [key]: v };
  return { ...p, L: v, ...(p.rL ? { rL: p.rL * (v / p.L!) ** 0.6 } : {}) };
}

/** The next value up or down that `key` is sold in, from one that is. */
const stepValue = (v: number, key: ValueKey, dir: 1 | -1, series: Series) => (key === "L" ? stepCoil(v, dir) : stepE(v, series, dir));

/**
 * The part with its free values on ones it is sold in: capacitors and resistors on the series, coils `snapCoil`;
 * a coil's DCR to 0.01 Ω. `was`: the part it started from; a crossover that was there keeps every value within
 * its span ("parts" mode, spanOf), so the nearest value inside is taken.
 */
function snapped(p: Part, was: Part, mode: TuneInput["mode"], series: Series): Part {
  const keys = freeValues(p, mode);
  if (!keys.length) return p;
  let q = p;
  for (const key of keys) {
    let v = key === "L" ? snapCoil(p.L!) : roundE(p[key]!, series);
    if (mode === "parts") {
      const [lo, hi] = spanOf(was[key]!, key, mode);
      if (v > hi * EDGE) v = stepValue(v, key, -1, series);
      if (v < lo / EDGE) v = stepValue(v, key, 1, series);
    }
    q = withValue(q, key, v);
  }
  return q.rL && keys.includes("L") ? { ...q, rL: Number(q.rL.toFixed(2)) } : q;
}
/** Rounding noise at the edge of the span. */
const EDGE = 1 + 1e-9;

/** Solves (A + λ·diag A)·d = b by Cholesky; null when A isn't positive. */
function solveDamped(A: Float64Array[], b: Float64Array, lambda: number): Float64Array | null {
  const n = b.length;
  const L = A.map((r) => new Float64Array(r.length));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i]![j]! + (i === j ? lambda * A[i]![i]! + 1e-9 : 0);
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      if (i === j) {
        if (!(s > 0)) return null;
        L[i]![i] = Math.sqrt(s);
      } else L[i]![j] = s / L[j]![j]!;
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= L[i]![k]! * y[k]!;
    y[i] = s / L[i]![i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]!;
    for (let k = i + 1; k < n; k++) s -= L[k]![i]! * y[k]!;
    y[i] = s / L[i]![i]!;
  }
  return y;
}

interface Point {
  x: Float64Array;
  invert: boolean[];
  score: number;
}

/** Damped Gauss-Newton from `p`, at most `iterations` steps; yields after each. */
function* descend(s: Search, p: Point, iterations: number): Generator<Point, Point> {
  const n = s.knobs.length;
  let x = p.x;
  let r = s.residuals(s.networks(x), p.invert, x);
  let score = s.score(r);
  let lambda = 1e-2;
  let small = 0;
  for (let it = 0; it < iterations && small < 3; it++) {
    const h = 5e-3;
    const J: Float64Array[] = [];
    for (let q = 0; q < n; q++) {
      const y = Float64Array.from(x);
      const step = x[q]! + h > s.knobs[q]!.up ? -h : h;
      y[q]! += step;
      const rq = s.residuals(s.networks(y), p.invert, y);
      for (let k = 0; k < rq.length; k++) rq[k] = (rq[k]! - r[k]!) / step;
      J.push(rq);
    }
    const g = J.map((c) => -c.reduce((a, v, k) => a + v * r[k]!, 0));
    // A value at its bound that wants to go on past it stays out of this step.
    const free = g.flatMap((v, q) => ((x[q]! >= s.knobs[q]!.up - 1e-9 && v > 0) || (x[q]! <= s.knobs[q]!.down + 1e-9 && v < 0) ? [] : [q]));
    if (!free.length) break;
    const A = free.map(() => new Float64Array(free.length));
    for (let a = 0; a < free.length; a++) {
      const ja = J[free[a]!]!;
      for (let c = 0; c <= a; c++) {
        const jc = J[free[c]!]!;
        let sum = 0;
        for (let k = 0; k < ja.length; k++) sum += ja[k]! * jc[k]!;
        A[a]![c] = A[c]![a] = sum;
      }
    }
    const b = Float64Array.from(free, (q) => g[q]!);
    let moved = false;
    for (let tries = 0; tries < 8 && !moved; tries++) {
      const d = solveDamped(A, b, lambda);
      if (d) {
        const y = Float64Array.from(x);
        free.forEach((q, k) => (y[q] = Math.max(s.knobs[q]!.down, Math.min(s.knobs[q]!.up, x[q]! + Math.max(-0.35, Math.min(0.35, d[k]!))))));
        const ry = s.residuals(s.networks(y), p.invert, y);
        const sy = s.score(ry);
        if (sy < score) {
          small = (score - sy) / score < 1e-3 ? small + 1 : 0;
          x = y;
          r = ry;
          score = sy;
          moved = true;
          lambda = Math.max(1e-5, lambda / 4);
          break;
        }
      }
      lambda = Math.min(1e4, lambda * 5);
    }
    yield { x, invert: p.invert, score };
    if (!moved) break;
  }
  return { x, invert: p.invert, score };
}

/** The step a tune has got to: `best` is a finished crossover (real values, levels set) whenever it is there. */
export interface TuneStep {
  /** How far through its own plan (0–1). */
  done: number;
  best: TuneResult | null;
}

/**
 * The starts for each polarity, as steps from the parts there (natural log): those themselves; their
 * neighbours' corners pulled apart, for drivers whose own roll-offs already do part of the filter's
 * work; pushed together; and three uneven sets.
 */
function startsOf(s: Search): Float64Array[] {
  const n = s.knobs.length;
  // A low-pass part (coil in line, capacitor across) gets a lower corner from a bigger value; a high-pass part a higher one from a smaller.
  const apart = Float64Array.from(s.knobs, (k) => {
    const p = s.base[k.way]![k.part]!;
    if (p.kind !== "L" && p.kind !== "C") return 0;
    return (p.kind === "L") === (p.pos === "series") ? 0.25 : -0.25;
  });
  const uneven = (a: number, b: number) => Float64Array.from({ length: n }, (_, q) => 0.35 * Math.sin(a + (q + 1) * b));
  return [new Float64Array(n), apart, apart.map((v) => -v), uneven(1.7, 2.1), uneven(4.1, 4.7), uneven(0.4, 1.3)].map((x) => x.map((v, q) => Math.max(s.knobs[q]!.down, Math.min(s.knobs[q]!.up, v))));
}

/**
 * Tunes the crossover, a step at a time (each a few ms to a few tens of ms): read it to the end for
 * the answer, or stop at any step and keep the last `best`.
 */
export function* tuneSteps(given: TuneInput): Generator<TuneStep, TuneResult> {
  const full = new Stage(given, given.f.flatMap((f, k) => (f >= 20 && f <= 20000 ? [k] : [])));
  const W = GOAL_WEIGHTS[given.goal];
  const response = (x: TuneFigures) => W.onAxis * x.onAxis_rms ** 2 + W.window * x.window_rms ** 2;
  const range = (x: TuneFigures) => W.onAxis * x.onAxis_pm ** 2 + W.window * x.window_pm ** 2;
  const free = given.ways.flatMap((w, i) => (!w.keepPolarity && !w.fixed && w.source && w.zBank ? [i] : []));
  const flipped = (from: readonly boolean[], m: number) => from.map((v, i) => (free.includes(i) && m & (1 << free.indexOf(i)) ? !v : v));
  const series = given.series ?? "E24";
  const asIs = given.mode === "parts";
  /** Networks as Match levels leaves them, to the last rounding: the very function its button calls. */
  const finished = (nets: Part[][], invert: boolean[]): Setting => {
    const m = matchedLevels(given.f, given.ways, nets.map((network) => ({ network })), (i) => given.ways[i]!.band, (i) => given.ways[i]!.zPass, given.pad, series, given.tilt_db_oct ? aimOf(given) : undefined);
    return { networks: nets.map((n, i) => m?.[i]?.network ?? n), levels_db: nets.map((_, i) => (m?.[i]?.level_db ?? given.start[i]!.level_db ?? 0) + 0), invert };
  };
  /** The networks with a stand-in where each way's own L-pad was, for `finished` to put the new one there (or none). */
  const padded = (s: Search, nets: Part[][]): Part[][] => nets.map((n, i) => (s.pads[i]! < 0 || !given.ways[i]!.source || !given.ways[i]!.zBank ? n : [...n.slice(0, s.pads[i]!), { pos: "series", kind: "R", R: 1 }, { pos: "shunt", kind: "R", R: 100 }, ...n.slice(s.pads[i]!)]));
  // A way that can't be worked out keeps its parts, its pad included.
  const whole = (nets: Part[][]) => nets.map((n, i) => (given.ways[i]!.source && given.ways[i]!.zBank ? n : given.start[i]!.network));
  const usable = given.ways.filter((w) => w.source && w.zBank).length;
  // The textbook parts it has to beat: with the polarities that sum flattest at matched levels. Those it was handed
  // were picked at the levels the speaker had, so a second build started from another textbook than the first
  // (a 5-way's came out with other parts). Between equals, the ones handed in.
  const handed = given.start.map((s) => s.invert);
  // A crossover that is there is judged as it is: its own levels and polarities, its own pads.
  const plain: Setting = asIs ? { networks: given.start.map((s) => s.network), levels_db: given.start.map((s) => s.level_db ?? 0), invert: handed } : finished(given.start.map((s) => s.network), handed);
  let startInvert = handed;
  // On the search's coarse grid, and each way through its parts once: only the signs change.
  const coarse = new Stage(given, tuneGrid(given.f));
  if (usable >= 2 && free.length && !asIs) {
    const curves = plain.networks.map((net, i) => (given.ways[i]!.zBank ? coarse.through(i, net) : null));
    const missOf = (invert: readonly boolean[]) => {
      const c = coarse.curves(coarse.sum(curves, plain.levels_db, invert).power);
      return W.onAxis * rms(c.singles[0]!) ** 2 + W.window * rms(c.window) ** 2;
    };
    let least = missOf(handed) * (1 - 1e-6);
    for (let m = 1; m < 2 ** free.length; m++) {
      const invert = flipped(handed, m);
      const miss = missOf(invert);
      if (miss < least) [least, startInvert] = [miss, invert];
    }
  }
  const input: TuneInput = { ...given, start: given.start.map((s, i) => ({ ...s, invert: startInvert[i]! })) };
  const begun = { ...plain, invert: startInvert };
  const before = figuresOf(full, begun);
  const s = new Search(input, coarse);
  const zero = new Float64Array(s.knobs.length);
  const startScore = asIs ? s.startScore : s.score(s.residuals(s.networks(zero), startInvert));
  const nothing: TuneResult = { ...begun, before, after: before, improved: false, score: [startScore, startScore] };
  yield { done: 0, best: nothing };
  // A range with (next to) nothing in it judges nothing: no result can be better by it.
  if (usable < 2 || !s.knobs.length || coarse.inRange.length < 6) return nothing;

  let best = nothing;
  /** Offers finished networks; kept when their score, on real values, beats the best so far. */
  const offer = (nets: Part[][], invert: boolean[], score: number): void => {
    // Better by a hair isn't worth new parts.
    if (!(score < best.score[1] - (best.improved ? 0 : 0.02 * startScore))) return;
    const set = finished(padded(s, whole(nets)), invert);
    const after = figuresOf(full, set);
    // On real values and every point of the grid: a response no worse than the textbook's (RMS and ±), whatever else got
    // better, the impedance held, and no single direction clearly worse.
    if (input.goal === "amp" && after.minEpdr < 0.985 * before.minEpdr) return;
    // Nor one that plays clearly quieter, or gives a driver clearly more than it may have.
    const { driven, quieter } = s.costs(nets);
    if (driven > 1 || quieter > 2) return;
    if (after.each_rms.some((v, d) => v > before.each_rms[d]! + 0.3)) return;
    if (!(response(after) <= response(before) && range(after) <= range(before)) || after.minZ < 0.985 * Math.min(input.minZ, before.minZ)) return;
    best = { ...set, before, after, improved: true, score: [startScore, score] };
  };
  // A way whose parts stay as they are keeps them to the last digit.
  const real = (x: Float64Array) => (input.exact ? s.networks(x) : s.networks(x).map((n, i) => (input.ways[i]!.fixed ? n : n.map((p, j) => snapped(p, s.base[i]![j]!, input.mode, series)))));
  const offerPoint = (p: Point) => {
    const nets = real(p.x);
    offer(nets, p.invert, s.score(s.residuals(nets, p.invert)));
  };

  // 1. A few steps from every start with each of the likeliest four polarities.
  const masks = Array.from({ length: 2 ** free.length }, (_, m) => {
    const invert = flipped(startInvert, m);
    return { invert, score: s.score(s.residuals(s.networks(zero), invert)) };
  }).sort((a, b) => a.score - b.score);
  // The textbook's values with every polarity first: something finished early, for a slow phone or an early Stop.
  const runs = startsOf(s).flatMap((x) => masks.slice(0, 4).map(({ invert }): Point => ({ x, invert, score: Infinity })));
  const run = function* (p: Point, iterations: number, from: number, to: number): Generator<TuneStep, Point> {
    let end = p;
    let it = 0;
    for (const q of descend(s, p, iterations)) {
      end = q;
      yield { done: from + ((to - from) * ++it) / iterations, best };
    }
    offerPoint(end);
    yield { done: to, best };
    return end;
  };
  let points: Point[] = [];
  for (const [k, p] of runs.entries()) points.push(yield* run(p, 5, (0.45 * k) / runs.length, (0.45 * (k + 1)) / runs.length));

  // 2. The best five all the way.
  points = points.sort((a, b) => a.score - b.score).slice(0, 5);
  const ends: Point[] = [];
  for (const [k, p] of points.entries()) ends.push(yield* run(p, 25, 0.45 + 0.07 * k, 0.45 + 0.07 * (k + 1)));
  ends.sort((a, b) => a.score - b.score);

  if (input.exact) {
    offerPoint(ends[0]!);
    yield { done: 1, best };
    return best;
  }

  // 3. On real values: each part one size up or down, as long as that helps.
  const edge = asIs ? EDGE : 1.02;
  for (const [k, end] of ends.slice(0, 2).entries()) {
    let nets = real(end.x);
    let score = s.score(s.residuals(nets, end.invert));
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const [q, knob] of s.knobs.entries()) {
        for (const dir of [1, -1] as const) {
          const p = nets[knob.way]![knob.part]!;
          const v = stepValue(p[knob.key]!, knob.key, dir, series);
          const [lo, hi] = spanOf(knob.at, knob.key, input.mode);
          if (v > hi * edge || v < lo / edge) continue;
          const was = s.base[knob.way]![knob.part]!;
          const to = withValue(knob.key === "L" ? { ...p, L: was.L!, ...(was.rL ? { rL: was.rL } : {}) } : p, knob.key, v);
          const next = nets.map((n, i) => (i === knob.way ? n.map((y, j) => (j === knob.part ? snapped(to, was, input.mode, series) : y)) : n));
          const sc = s.score(s.residuals(next, end.invert));
          if (sc < score * 0.9995) {
            nets = next;
            score = sc;
            moved = true;
            break;
          }
        }
        if (q % 4 === 3) yield { done: 0.81 + 0.09 * k + (0.09 * (pass + q / s.knobs.length)) / 6, best };
      }
      offer(nets, end.invert, score);
      if (!moved) break;
    }
  }
  yield { done: 1, best };
  return best;
}

/** Tunes the crossover to the end (no time limit). */
export function tune(input: TuneInput): TuneResult {
  const steps = tuneSteps(input);
  for (;;) {
    const n = steps.next();
    if (n.done) return n.value;
  }
}
