/**
 * Minimum phase from a magnitude response (folded real cepstrum), for curves without phase:
 * datasheet traces, and the joined simulated + datasheet curve of a way. Ported from
 * SpeakerCrossoverPublic (dsp.js), typed.
 */

/**
 * The FFT's rotation factors for one stage (cos and sin of ±2πk/len, k < len/2), kept between calls:
 * every minimum-phase run uses the same lengths, and working them out was about a third of its time.
 */
const TWIDDLES = new Map<number, { wr: Float64Array; wi: Float64Array }>();
function twiddles(len: number, inverse: boolean): { wr: Float64Array; wi: Float64Array } {
  const key = inverse ? -len : len;
  let t = TWIDDLES.get(key);
  if (!t) {
    const ang = ((2 * Math.PI) / len) * (inverse ? 1 : -1);
    const half = len >> 1;
    t = { wr: new Float64Array(half), wi: new Float64Array(half) };
    for (let k = 0; k < half; k++) {
      t.wr[k] = Math.cos(ang * k);
      t.wi[k] = Math.sin(ang * k);
    }
    TWIDDLES.set(key, t);
  }
  return t;
}

/** In-place radix-2 complex FFT. Length must be a power of two. */
function fftMp(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]!;
      re[i] = re[j]!;
      re[j] = t;
      t = im[i]!;
      im[i] = im[j]!;
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const { wr, wi } = twiddles(len, inverse);
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const xr = re[b]! * wr[k]! - im[b]! * wi[k]!;
        const xi = re[b]! * wi[k]! + im[b]! * wr[k]!;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a]! += xr;
        im[a]! += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) {
    re[i]! /= n;
    im[i]! /= n;
  }
}

/**
 * The spectrum of a real sequence (length N, a power of two), bins 0…N/2: one complex FFT of half
 * the length on the even and odd samples, then untangled (#1229: half the work of a full FFT).
 */
function realFftHalf(x: Float64Array): { re: Float64Array; im: Float64Array } {
  const N = x.length;
  const M = N >> 1;
  const zr = new Float64Array(M);
  const zi = new Float64Array(M);
  for (let n = 0; n < M; n++) {
    zr[n] = x[2 * n]!;
    zi[n] = x[2 * n + 1]!;
  }
  fftMp(zr, zi, false);
  const { wr, wi } = twiddles(N, false);
  const re = new Float64Array(M + 1);
  const im = new Float64Array(M + 1);
  for (let k = 0; k <= M; k++) {
    const a = k % M;
    const b = (M - k) % M;
    // E = (Z[k] + conj Z[M−k]) / 2, O = (Z[k] − conj Z[M−k]) / 2i; X[k] = E + W^k·O.
    const er = (zr[a]! + zr[b]!) / 2;
    const ei = (zi[a]! - zi[b]!) / 2;
    const or = (zi[a]! + zi[b]!) / 2;
    const oi = -(zr[a]! - zr[b]!) / 2;
    const c = k < M ? wr[k]! : -1;
    const sn = k < M ? wi[k]! : 0;
    re[k] = er + (or * c - oi * sn);
    im[k] = ei + (or * sn + oi * c);
  }
  return { re, im };
}

/** Unwrap a phase array (radians). */
export function unwrap(ph: ArrayLike<number>): Float64Array {
  const out = new Float64Array(ph.length);
  if (!ph.length) return out;
  out[0] = ph[0]!;
  let off = 0;
  for (let i = 1; i < ph.length; i++) {
    const d = ph[i]! - ph[i - 1]!;
    if (d > Math.PI) off -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    else if (d < -Math.PI) off += 2 * Math.PI * Math.round(-d / (2 * Math.PI));
    out[i] = ph[i]! + off;
  }
  return out;
}

/** ys(xs) onto grid, linear in log frequency, holding the end values. */
export function interpLog(xs: ArrayLike<number>, ys: ArrayLike<number>, grid: ArrayLike<number>): Float64Array {
  const n = xs.length;
  const out = new Float64Array(grid.length);
  let j = 0;
  for (let i = 0; i < grid.length; i++) {
    const f = grid[i]!;
    if (f <= xs[0]!) {
      out[i] = ys[0]!;
      continue;
    }
    if (f >= xs[n - 1]!) {
      out[i] = ys[n - 1]!;
      continue;
    }
    while (j < n - 2 && xs[j + 1]! < f) j++;
    const t = Math.log(f / xs[j]!) / Math.log(xs[j + 1]! / xs[j]!);
    out[i] = ys[j]! + t * (ys[j + 1]! - ys[j]!);
  }
  return out;
}

const N_MP = 131072;
const FS_MP = 192000;
/** The low end's corner, at least this many bins up (minimumPhaseOf). */
const PAIR_BINS = 32;

/**
 * Minimum phase (radians) of a magnitude response in dB, on `grid`. Below the first point the
 * magnitude is extended with the slope of the lowest third of an octave (0–24 dB/octave), and above
 * the last with the top third's (0 to −24 dB/octave), so the ends don't make a phase artefact.
 */
export function minimumPhase(fIn: ArrayLike<number>, dbIn: ArrayLike<number>, grid: ArrayLike<number>): Float64Array {
  // The same curve asked for again (a crossover part or a level changed, the way's source didn't):
  // the last few answers are kept, compared value by value, so nothing but the two FFTs is skipped.
  for (let i = MP_RECENT.length - 1; i >= 0; i--) {
    const r = MP_RECENT[i]!;
    if (sameValues(r.f, fIn) && sameValues(r.db, dbIn) && sameValues(r.grid, grid)) {
      if (i !== MP_RECENT.length - 1) MP_RECENT.push(MP_RECENT.splice(i, 1)[0]!);
      return r.out.slice();
    }
  }
  const out = minimumPhaseOf(fIn, dbIn, grid);
  // A raw measurement of tens of thousands of points isn't kept (the grids the app works on are ~1,300).
  if (fIn.length + dbIn.length + grid.length > MP_KEEP_VALUES) return out;
  if (MP_RECENT.length >= MP_KEEP) MP_RECENT.shift();
  MP_RECENT.push({ f: Float64Array.from(fIn), db: Float64Array.from(dbIn), grid: Float64Array.from(grid), out: out.slice() });
  return out;
}

/** How many minimum-phase answers are kept: a 5-way speaker's sources and the sheets they join, with room to spare. */
const MP_KEEP = 24;
const MP_KEEP_VALUES = 12000;
const MP_RECENT: { f: Float64Array; db: Float64Array; grid: Float64Array; out: Float64Array }[] = [];

function sameValues(a: Float64Array, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Between b and c (t from 0 to 1), a cubic through both with the slope their neighbours give
 * (Catmull–Rom). Straight lines between the bins, 1.5 Hz apart, make the group delay a staircase at
 * the bottom (#1718).
 */
function cubicBetween(a: number, b: number, c: number, d: number, t: number): number {
  return b + (t / 2) * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

function minimumPhaseOf(fIn: ArrayLike<number>, dbIn: ArrayLike<number>, grid: ArrayLike<number>): Float64Array {
  const N = N_MP;
  const half = N / 2;
  const df = FS_MP / N;
  const bins = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) bins[k] = Math.max(k, 0.5) * df;
  const db = interpLog(fIn, dbIn, bins);
  const f0 = fIn[0]!;
  const db0 = dbIn[0]!;
  let j = 1;
  while (j < fIn.length - 1 && fIn[j]! < f0 * 1.26) j++;
  let slope = (dbIn[j]! - db0) / Math.log2(fIn[j]! / f0);
  if (!Number.isFinite(slope)) slope = 0;
  slope = Math.min(24, Math.max(0, slope));
  // Above the last point, carry on with the top third of an octave's slope (0 to −24 dB/octave):
  // holding the level flat would leave out a roll-off the phase below depends on.
  const n = fIn.length;
  const f1 = fIn[n - 1]!;
  const db1 = dbIn[n - 1]!;
  let m = n - 2;
  while (m > 0 && fIn[m]! > f1 / 1.26) m--;
  let slopeHi = (db1 - dbIn[m]!) / Math.log2(f1 / fIn[m]!);
  if (!Number.isFinite(slopeHi)) slopeHi = 0;
  slopeHi = Math.max(-24, Math.min(0, slopeHi));
  // The low end's slope, carried on to DC, can't be sampled: the FFT's lowest bins hold a floor,
  // and a floor of n×6 dB/octave adds about n·(bin/f) rad of phase far above it (3.5° at 20 Hz for a
  // sealed box). So take out an exact minimum-phase pair with the same slope first, (jx/(1 + jx))ⁿ
  // with x = f/fLo, work on what's left (flat towards DC) and add the pair's phase back.
  const order = slope / (20 * Math.log10(2));
  // Any corner gives the same phase in theory; one at least 32 bins up (47 Hz) leaves a remainder the
  // bins can follow. At the first point (5 Hz on the app's grid, 3 bins) every other bin came out high
  // and the group delay was a staircase several ms off below about 15 Hz (#1718).
  const fLo = Math.max(f0, PAIR_BINS * df);
  const pairLo = (f: number) => (order ? -10 * order * Math.log10(1 + (fLo / f) ** 2) : 0);
  // The top end the same way: a roll-off carried on past the FFT's band (96 kHz) leaves out phase that
  // grows with frequency (26° at 19 kHz for a 12 dB/octave roll-off ending at 20 kHz; VituixCAD's
  // Minimum phase has 0.5°). Take out (1/(1 + jf/fHi))ᵐ with the top slope and add its phase back. Its
  // corner sits two octaves inside the band, so at the last point it's on its asymptote and what's left
  // past it is flat (a corner at the last point leaves a 3 dB-per-order kink: 2.7° at 19 kHz).
  const orderHi = -slopeHi / (20 * Math.log10(2));
  const fHi = f1 / 4;
  const pairHi = (f: number) => (orderHi ? -10 * orderHi * Math.log10(1 + (f / fHi) ** 2) : 0);
  const logMag = new Float64Array(N);
  const LN = Math.LN10 / 20;
  for (let k = 0; k <= half; k++) {
    const f = bins[k]!;
    let v = db[k]!;
    if (f < f0) v = db0 - slope * Math.log2(f0 / f);
    else if (f > f1) v = db1 + slopeHi * Math.log2(f / f1);
    v -= pairLo(f) + pairHi(f);
    logMag[k] = v * LN;
    if (k > 0 && k < half) logMag[N - k] = logMag[k]!;
  }
  // The real cepstrum: the inverse FFT of a real, even sequence is real, the forward one over N.
  const re = realFftHalf(logMag).re;
  const cr = new Float64Array(N);
  cr[0] = re[0]! / N;
  for (let n = 1; n < half; n++) cr[n] = (2 * re[n]!) / N;
  cr[half] = re[half]! / N;
  // Folded and back: only the imaginary part up to N/2 is used.
  const ci = realFftHalf(cr).im;
  const out = new Float64Array(grid.length);
  for (let i = 0; i < grid.length; i++) {
    const x = grid[i]! / df;
    const k = Math.min(half - 1, Math.floor(x));
    const t = x - k;
    out[i] = cubicBetween(k > 0 ? ci[k - 1]! : -ci[1]!, ci[k]!, ci[k + 1]!, k + 2 <= half ? ci[k + 2]! : -ci[half - 1]!, t) + order * (Math.PI / 2 - Math.atan(grid[i]! / fLo)) - orderHi * Math.atan(grid[i]! / fHi);
  }
  return out;
}

/**
 * Excess delay (ms): the time a measured phase lags its own minimum phase, from the slope of
 * the difference over a band where the curve is loud enough to trust. A big value means the
 * file kept the time of flight (a timing reference or a far mic); a small one, none.
 */
export function excessDelayMs(f: ArrayLike<number>, db: ArrayLike<number>, phaseDeg: ArrayLike<number>, band: [number, number] = [1000, 10000]): number | null {
  const mp = minimumPhase(f, db, f);
  const meas = unwrap(Array.from(phaseDeg, (d) => (d * Math.PI) / 180));
  const xs: number[] = [];
  const ys: number[] = [];
  let peak = -Infinity;
  for (let i = 0; i < f.length; i++) peak = Math.max(peak, db[i]!);
  for (let i = 0; i < f.length; i++) {
    if (f[i]! < band[0] || f[i]! > band[1] || db[i]! < peak - 20) continue;
    xs.push(2 * Math.PI * f[i]!);
    ys.push(meas[i]! - mp[i]!);
  }
  if (xs.length < 4) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  return sxx > 0 ? (-sxy / sxx) * 1000 : null;
}
