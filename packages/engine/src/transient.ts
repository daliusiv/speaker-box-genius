// Impulse and step response: the frequency response turned into time.
//
// The response is worked out at evenly spaced frequencies up to fMax (Hornresp's 20 kHz)
// and nothing above, then inverse-Fourier-transformed. Like Hornresp's impulse response,
// the result is scaled to a peak of ±1; the step response is the running sum of the
// impulse, scaled the same way.

import type { DriverInput, EnclosureInput } from "./model.ts";
import { simulate, type SimulationOptions } from "./simulate.ts";
import { FULL_MODEL_TOP_HZ } from "./edgeDiffraction.ts";

export interface TransientOptions {
  /** Samples per second. Default 48000 (Hornresp's). */
  sampleRate?: number;
  /** Samples: a power of two. Default 16384 (0.34 s at 48 kHz). */
  length?: number;
  /** Highest frequency included (Hz); the response is cut off above it. Default 20000. */
  fMax?: number;
  /** Time shown before the impulse arrives (ms). Default 5. */
  pre_ms?: number;
  /** Open baffle: every how many bins above 1200 Hz are worked out (default obBinStep; 1 = all, for tests). */
  obEvery?: number;
}

export interface TransientResult {
  /** Time of each sample (ms), 0 = the drive. */
  t_ms: Float64Array;
  /** Impulse response, scaled to a peak of ±1. */
  impulse: Float64Array;
  /** Step response (running sum of the impulse), scaled to a peak of ±1. */
  step: Float64Array;
}

/** In-place radix-2 FFT (sign −1 forward, +1 inverse, unscaled). */
export function fft(re: Float64Array, im: Float64Array, sign: 1 | -1): void {
  const n = re.length;
  if (n & (n - 1)) throw new Error("fft length must be a power of two");
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (sign * 2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k;
        const q = p + len / 2;
        const xr = re[q]! * cr - im[q]! * ci;
        const xi = re[q]! * ci + im[q]! * cr;
        re[q] = re[p]! - xr;
        im[q] = im[p]! - xi;
        re[p] = re[p]! + xr;
        im[p] = im[p]! + xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const scaled = (x: Float64Array) => {
  let peak = 0;
  for (const v of x) if (Math.abs(v) > peak) peak = Math.abs(v);
  return peak > 0 ? x.map((v) => v / peak) : x;
};

/**
 * Every how many bins an open baffle is worked out above FULL_MODEL_TOP_HZ (1 = every bin). Its
 * edge-diffraction model costs 2–60 ms per frequency up there, so all ~6,400 bins to 20 kHz took
 * minutes (a phone froze on the Impulse chart). Its response there is smooth on the scale of
 * c / the longest edge path: work it out every c / (5 × that path), at most 80 Hz apart, and
 * interpolate the bins in between (cubic, real and imaginary parts). Against every bin: within
 * 6e-4 of the peak.
 */
export function obBinStep(box: EnclosureInput, binHz: number): number {
  if (box.kind !== "open-baffle") return 1;
  const path_m = (Math.max(box.w_cm, box.h_cm) + (box.frame && box.frame !== "flat" ? (box.depth_cm ?? 0) : 0)) / 100;
  if (!(path_m > 0)) return 1;
  return Math.max(1, Math.floor(Math.min(330 / (5 * path_m), 80) / binHz));
}

/** Cubic (Catmull-Rom) through samples y at bins ks (ascending), at bin k. */
function cubicAt(ks: number[], y: Float64Array, j: number, k: number): number {
  const i0 = Math.max(0, j - 1), i3 = Math.min(ks.length - 1, j + 2);
  const x1 = ks[j]!, x2 = ks[j + 1]!;
  const u = (k - x1) / (x2 - x1);
  const p0 = y[i0]!, p1 = y[j]!, p2 = y[j + 1]!, p3 = y[i3]!;
  // Slopes per bin, scaled to the [x1, x2] interval.
  const m1 = ((p2 - p0) / (ks[Math.min(j + 1, ks.length - 1)]! - ks[i0]!)) * (x2 - x1);
  const m2 = ((p3 - p1) / (ks[i3]! - x1)) * (x2 - x1);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
}

/** Impulse and step response of a design, from its simulated pressure response (SPL and phase). */
export function transientResponse(driver: DriverInput, box: EnclosureInput, opts: SimulationOptions = {}, t: TransientOptions = {}): TransientResult {
  const fs = t.sampleRate ?? 48000;
  const n = t.length ?? 16384;
  const fTop = Math.min(t.fMax ?? 20000, fs / 2);
  const pre = Math.round(((t.pre_ms ?? 5) / 1000) * fs);
  const bins = Math.floor((fTop * n) / fs);
  // The bins worked out: all of them, or for an open baffle every `every`-th above the full model's top.
  const every = Math.max(1, Math.round(t.obEvery ?? obBinStep(box, fs / n)));
  const dense = Math.min(bins, Math.ceil((FULL_MODEL_TOP_HZ * n) / fs));
  const ks: number[] = [];
  for (let k = 1; k <= dense; k++) ks.push(k);
  for (let k = dense + every; k < bins; k += every) ks.push(k);
  if (ks[ks.length - 1] !== bins) ks.push(bins);
  const r = simulate(driver, box, { ...opts, frequencies: Float64Array.from(ks, (k) => (k * fs) / n) });
  const sr = new Float64Array(ks.length);
  const si = new Float64Array(ks.length);
  for (let j = 0; j < ks.length; j++) {
    const mag = 10 ** (r.spl[j]! / 20);
    const ph = (r.phaseDeg[j]! * Math.PI) / 180;
    sr[j] = mag * Math.cos(ph);
    si[j] = mag * Math.sin(ph);
  }
  // Spectrum: nothing at 0 Hz (a speaker can't hold a pressure), the response up to fTop, its
  // mirror image above fs/2 so the result is real, and nothing in between.
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let k = 1, j = 0; k <= bins; k++) {
    while (j < ks.length - 2 && ks[j + 1]! <= k) j++;
    if (ks[j] === k) {
      re[k] = sr[j]!;
      im[k] = si[j]!;
    } else if (ks[j + 1] === k) {
      re[k] = sr[j + 1]!;
      im[k] = si[j + 1]!;
    } else {
      re[k] = cubicAt(ks, sr, j, k);
      im[k] = cubicAt(ks, si, j, k);
    }
    if (k < n / 2) {
      re[n - k] = re[k]!;
      im[n - k] = -im[k]!;
    }
  }
  fft(re, im, 1);
  // Circular: negative times sit at the end. Put t = 0 at sample `pre`.
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = re[(i - pre + n) % n]! / n;
  const step = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) step[i] = sum += x[i]!;
  return {
    t_ms: Float64Array.from({ length: n }, (_, i) => ((i - pre) / fs) * 1000),
    impulse: scaled(x),
    step: scaled(step),
  };
}
