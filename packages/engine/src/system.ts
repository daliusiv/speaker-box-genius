/**
 * The speaker as a whole: each way's drivers placed on the baffle, summed at the listening point
 * (or at a vertical angle), with polarity, levels and acoustic offsets; the levels that make the
 * ways meet, suggested crossover points, and dips in the sum that point at a polarity or offset
 * mistake.
 */
import type { Complex } from "./complex.ts";

/** Speed of sound (m/s) for path lengths. */
export const C_AIR = 343.2;

/** Where a driver sits: from the baffle's left and top (cm), and how far its acoustic centre is behind the baffle (mm). */
export interface PlacedDriver {
  x_cm: number;
  y_cm: number;
  offset_mm: number;
}

export interface WayInput {
  /** One driver's response on its own axis at 1 m (pressure, complex), network, level and all, on the shared grid. */
  h: Complex[];
  /** Where each of the way's drivers sits (1 for most ways, 2 for an MTM pair). */
  drivers: PlacedDriver[];
  /** Inverted polarity. */
  invert?: boolean;
  /** Muted ways are left out of the sum. */
  muted?: boolean;
  /** The file already has its time of flight (a timing-reference measurement): no path delay is added. */
  includesTiming?: boolean;
}

export interface Listening {
  /** Distance from the baffle (m), on axis. */
  distance_m: number;
  /** Where the listening axis meets the baffle (cm from left, from top). */
  x_cm: number;
  y_cm: number;
}

/** A typical acoustic offset (mm behind the baffle) when nothing is measured: domes ≈ 0, cones about 0.18 × their diameter. */
export function estimatedOffsetMm(kind: "dome" | "cone" | "waveguide", sd_cm2: number): number {
  if (kind === "dome") return 0;
  if (kind === "waveguide") return 12;
  const d_mm = 20 * Math.sqrt(sd_cm2 / Math.PI);
  return Math.round(0.18 * d_mm);
}

/** The listener: on axis at distance d, or that far away at a vertical angle (positive = above the axis). */
function listener(l: Listening, angleDeg: number): [number, number, number] {
  const a = (angleDeg * Math.PI) / 180;
  // Baffle coordinates in metres: x right, y down, z out of the baffle.
  return [l.x_cm / 100, l.y_cm / 100 - l.distance_m * Math.sin(a), l.distance_m * Math.cos(a)];
}

/**
 * Sum every way at the listener, per frequency. Each driver is a point source at its acoustic
 * centre: its response is moved by the path difference to the listener (delay and 1/r, against the
 * listening distance). A file that already includes timing keeps its own on-axis timing: only the
 * change of path from the listening axis is added (none on axis), as sumWaysToward does.
 */
export function sumWays(freqs: readonly number[], ways: readonly WayInput[], l: Listening, angleDeg = 0): { sum: Complex[]; ways: Complex[][] } {
  const [lx, ly, lz] = listener(l, angleDeg);
  const out = ways.map((w) => {
    const sign = w.invert ? -1 : 1;
    const paths = w.drivers.map((d) => {
      const r = Math.hypot(lx - d.x_cm / 100, ly - d.y_cm / 100, lz + d.offset_mm / 1000);
      const r0 = Math.hypot(l.x_cm / 100 - d.x_cm / 100, l.y_cm / 100 - d.y_cm / 100, l.distance_m + d.offset_mm / 1000);
      return { r, ref: w.includesTiming ? r0 : l.distance_m };
    });
    return freqs.map((f, k) => {
      const k0 = (2 * Math.PI * f) / C_AIR;
      let re = 0;
      let im = 0;
      for (const { r, ref } of paths) {
        const g = (sign * ref) / r;
        const ph = -k0 * (r - ref);
        const c = Math.cos(ph) * g;
        const s = Math.sin(ph) * g;
        re += w.h[k]!.re * c - w.h[k]!.im * s;
        im += w.h[k]!.re * s + w.h[k]!.im * c;
      }
      return { re, im };
    });
  });
  const sum = freqs.map((_, k) => {
    let re = 0;
    let im = 0;
    out.forEach((w, i) => {
      if (ways[i]!.muted) return;
      re += w[k]!.re;
      im += w[k]!.im;
    });
    return { re, im };
  });
  return { sum, ways: out };
}

const dB = (z: Complex) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-30);

/** A way's level over its band: the mean dB between lo and hi. */
export function bandLevel(freqs: readonly number[], h: readonly Complex[], lo: number, hi: number): number {
  let s = 0;
  let n = 0;
  freqs.forEach((f, k) => {
    if (f >= lo && f <= hi) {
      s += dB(h[k]!);
      n++;
    }
  });
  return n ? s / n : NaN;
}

/** Level changes (dB, ≤ 0) that bring every way to the target: by default the least sensitive way's level. */
export function matchLevels(levels: readonly number[], target?: number): number[] {
  const t = target ?? Math.min(...levels);
  return levels.map((v) => t - v);
}

/** Closest two suggested crossover points may sit (× in frequency): 1.5 octaves, so each way between them keeps a band (#1249). */
export const MIN_XO_SPACING = 2 ** 1.5;

/**
 * Suggested crossover points between neighbouring ways: the geometric middle of where both can
 * play. `ranges[i]` is way i's usable band (low to high: e.g. a tweeter from 3 × Fs; a cone up to
 * ka ≈ 1, or its file's no-data limit). Where two don't overlap, the gap's middle (and the
 * suggestion is flagged). Points closer than MIN_XO_SPACING are spread apart round their middle
 * (in log frequency, as little as they can move), so a way squeezed between two neighbours still
 * gets a band: two points 16 Hz apart left a 5-way's woofer nothing, and the sum a 13–15 dB hole (#1249).
 */
export function suggestCrossovers(ranges: readonly [number, number][]): { hz: number; overlap: boolean }[] {
  const n = Math.max(0, ranges.length - 1);
  const mids = Array.from({ length: n }, (_, i) => Math.sqrt(ranges[i + 1]![0] * ranges[i]![1]));
  const spaced = spread(mids, MIN_XO_SPACING);
  return spaced.map((hz, i) => ({ hz: Math.round(hz), overlap: ranges[i]![1] >= ranges[i + 1]![0] }));
}

/**
 * Points (Hz, in order) moved as little as they can (least squares in log frequency) so that each
 * is at least `ratio` × the one below: pool-adjacent-violators on log f − i · log ratio.
 */
export function spread(points: readonly number[], ratio: number): number[] {
  const step = Math.log(ratio);
  const t = points.map((p, i) => Math.log(p) - i * step);
  // Blocks of pooled points: their mean and size.
  const blocks: { mean: number; n: number }[] = [];
  for (const v of t) {
    blocks.push({ mean: v, n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2]!.mean > blocks[blocks.length - 1]!.mean) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      blocks.push({ mean: (a.mean * a.n + b.mean * b.n) / (a.n + b.n), n: a.n + b.n });
    }
  }
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(Math.exp(b.mean + out.length * step));
  return out;
}

/**
 * Deep dips in the sum within an octave of a crossover point: where the sum falls more than `depth`
 * dB below the louder way (a cancellation), or more than `hole` dB below the sum around it (both ways
 * low there, or partly cancelling; #1081). "Around it" is the sum an octave below and an octave above,
 * joined by a straight line in log frequency, so a tilt isn't a hole. Usually a polarity or offset
 * mistake. `db` is the deeper of the two (negative).
 */
export function deepDips(freqs: readonly number[], sum: readonly Complex[], ways: readonly Complex[][], crossovers: readonly number[], depth = 10, hole = 6): { hz: number; db: number }[] {
  const out: { hz: number; db: number }[] = [];
  const at = (f: number) => {
    let k = freqs.findIndex((x) => x >= f);
    if (k < 0) k = freqs.length - 1;
    return dB(sum[k]!);
  };
  for (const fc of crossovers) {
    // The sum an octave either side, and the straight line between them (log frequency).
    const lo = at(fc / 2);
    const hi = at(fc * 2);
    const line = (f: number) => lo + ((hi - lo) * Math.log(f / (fc / 2))) / Math.log(4);
    let worst: { hz: number; db: number } | null = null;
    freqs.forEach((f, k) => {
      if (f < fc / 2 || f > fc * 2) return;
      const loud = Math.max(...ways.map((w) => dB(w[k]!)));
      const s = dB(sum[k]!);
      const d = s - loud;
      const h = s - line(f);
      const v = Math.min(d < -depth ? d : 0, h < -hole ? h : 0);
      if (v < 0 && (!worst || v < worst.db)) worst = { hz: f, db: v };
    });
    // Two crossings an octave apart search the same stretch: one dip is reported once (#1249).
    const w = worst as { hz: number; db: number } | null;
    if (!w) continue;
    const near = out.findIndex((d) => Math.abs(Math.log2(d.hz / w.hz)) < 1 / 3);
    if (near < 0) out.push(w);
    else if (w.db < out[near]!.db) out[near] = w;
  }
  return out;
}
