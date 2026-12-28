/** Curves for the System charts worked out from a way's or the sum's complex response. */
import type { Complex } from "@sbg/engine";

/** Phase in degrees, wrapped to ±180 with a break (NaN) where it wraps, so the line doesn't jump across. */
export function wrappedPhase(h: readonly Complex[]): Float64Array {
  const out = new Float64Array(h.length);
  let prev = NaN;
  h.forEach((c, k) => {
    const p = (Math.atan2(c.im, c.re) * 180) / Math.PI;
    out[k] = Number.isFinite(prev) && Math.abs(p - prev) > 180 ? NaN : p;
    prev = p;
  });
  return out;
}

/** Group delay (ms): −dφ/dω from the unwrapped phase, between neighbouring points. */
export function groupDelayMs(f: readonly number[], h: readonly Complex[]): Float64Array {
  const out = new Float64Array(h.length).fill(NaN);
  let ph = Math.atan2(h[0]!.im, h[0]!.re);
  const un = [ph];
  for (let k = 1; k < h.length; k++) {
    let p = Math.atan2(h[k]!.im, h[k]!.re);
    while (p - ph > Math.PI) p -= 2 * Math.PI;
    while (p - ph < -Math.PI) p += 2 * Math.PI;
    un.push(p);
    ph = p;
  }
  for (let k = 1; k < h.length - 1; k++) out[k] = (-(un[k + 1]! - un[k - 1]!) / (2 * Math.PI * (f[k + 1]! - f[k - 1]!))) * 1000;
  return out;
}

const mag = (c: Complex) => Math.hypot(c.re, c.im);
const db = (c: Complex) => 20 * Math.log10(Math.max(mag(c), 1e-12));

/**
 * The reverse-null check at each crossing: the sum with the upper way of the pair inverted, how far it
 * falls under the louder of the two within a third of an octave of the crossing (dB, negative). A deep
 * null (below about −15 dB) means the two ways' phases track through the crossover; a shallow one,
 * that the offsets or the polarity are off. `sum` is that flipped sum over the whole band (#1125).
 */
export function reverseNulls(f: readonly number[], hs: readonly (readonly Complex[] | null)[], crossings: readonly number[]): { lower: number; hz: number; depthDb: number; sum: Complex[] }[] {
  const out: { lower: number; hz: number; depthDb: number; sum: Complex[] }[] = [];
  crossings.forEach((hz, i) => {
    const a = hs[i], b = hs[i + 1];
    if (!a || !b) return;
    // Every way, with the upper one of the pair flipped.
    const sum = f.map((_, k) => {
      let re = 0, im = 0;
      hs.forEach((h, j) => {
        if (!h) return;
        const s = j === i + 1 ? -1 : 1;
        re += s * h[k]!.re;
        im += s * h[k]!.im;
      });
      return { re, im };
    });
    let worst = 0;
    let at = hz;
    f.forEach((fk, k) => {
      if (fk < hz / 2 ** (1 / 3) || fk > hz * 2 ** (1 / 3)) return;
      const d = db(sum[k]!) - Math.max(db(a[k]!), db(b[k]!));
      if (d < worst) {
        worst = d;
        at = fk;
      }
    });
    out.push({ lower: i, hz: at, depthDb: worst, sum });
  });
  return out;
}

/** The top of a subwoofer's band (Hz): what a receiver's or plate amplifier's low-pass still lets through (#1111). */
export const SUB_TOP_HZ = 200;

/**
 * Where the amplifier's load is judged (Hz): 20 Hz to 20 kHz, or to SUB_TOP_HZ for a speaker whose
 * every way is a subwoofer with no crossover parts (nothing above its band reaches it, #1111).
 */
export function loadBand(ways: readonly { role: string; parts: number }[], lowPass_hz: number | null = null): [number, number] {
  if (!(ways.length > 0 && ways.every((w) => w.role === "subwoofer" && w.parts === 0))) return [20, 20000];
  // Its input low-pass, when on (#1111 step 2): about 2.5 × its frequency, where a 24 dB/oct filter is ~30 dB down.
  return [20, lowPass_hz ? 2.5 * lowPass_hz : SUB_TOP_HZ];
}

/** The way that's loudest at a frequency: the one a hard load or a dip there most likely comes from. */
export function loudestWay(f: readonly number[], hs: readonly (readonly Complex[] | null)[], hz: number): number {
  const k = Math.max(0, f.findIndex((v) => v >= hz));
  let best = -1, top = -Infinity;
  hs.forEach((h, j) => {
    if (h && db(h[k]!) > top) {
      top = db(h[k]!);
      best = j;
    }
  });
  return best;
}

/** Phase (−180…180°) drawn on a dB chart: mapped onto its lower half, so it sits under the curves it explains. */
export function phaseOnDb(phaseDeg: Float64Array, yMin: number, yMax: number): Float64Array {
  const lo = yMin, hi = yMin + (yMax - yMin) / 2;
  return Float64Array.from(phaseDeg, (p) => lo + ((p + 180) / 360) * (hi - lo));
}

/**
 * A way that plays a datasheet or measured curve alone (#1828, B): its group delay only from `lo` to `hi`
 * (where the file has data) and where the way plays no more than `floorDb` below its own loudest level.
 * Elsewhere the way's slope is carried on from the file's edge, and its delay there means nothing.
 */
export function fileWayDelay(f: readonly number[], h: readonly Complex[], gd: Float64Array, lo: number, hi: number, floorDb = 40): Float64Array {
  const db = h.map((z) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-12));
  let top = -Infinity;
  db.forEach((v, k) => {
    if (f[k]! >= lo && f[k]! <= hi && v > top) top = v;
  });
  return Float64Array.from(gd, (v, k) => (f[k]! < lo || f[k]! > hi || db[k]! < top - floorDb ? NaN : v));
}

/**
 * The group-delay chart's top (ms): the highest delay from 20 Hz to 20 kHz, rounded up to 5 ms,
 * at least 10 ms (the old fixed top) and at most 60 ms, so a port's or PR's bass delay isn't cut off.
 */
export function groupDelayTop(f: readonly number[], ys: readonly Float64Array[]): number {
  let top = 0;
  for (const y of ys) y.forEach((v, k) => {
    if (f[k]! >= 20 && f[k]! <= 20000 && Number.isFinite(v) && v > top) top = v;
  });
  return Math.min(60, Math.max(10, Math.ceil(top / 5) * 5));
}

/** Impedance and its phase: the magnitude in ohms and the phase in degrees (−90…90 for a passive load). */
export function impedancePhase(z: readonly Complex[]): Float64Array {
  return Float64Array.from(z, (v) => (Math.atan2(v.im, v.re) * 180) / Math.PI);
}

/** The impedance chart's top (Ω) with phase on: the highest |Z| on the chart, rounded up to 5 Ω. */
export function impedanceTop(mag: Float64Array): number {
  let top = 0;
  mag.forEach((v) => {
    if (Number.isFinite(v) && v > top) top = v;
  });
  return Math.max(5, Math.ceil(top / 5) * 5);
}

/** Phase (−90…90°) drawn over a whole 0…`top` chart: −90° at the floor, 0° in the middle, +90° at the top. */
export function phaseOnScale(phaseDeg: Float64Array, top: number): Float64Array {
  return Float64Array.from(phaseDeg, (p) => ((Math.max(-90, Math.min(90, p)) + 90) / 180) * top);
}

/** A way's curve split where its data ends: solid up to `hz`, dashed (model only) above it. */
export function splitAt(f: readonly number[], y: Float64Array, hz: number): { data: Float64Array; model: Float64Array } {
  const k = f.findIndex((v) => v >= hz);
  const data = Float64Array.from(y, (v, i) => (k < 0 || i <= k ? v : NaN));
  const model = Float64Array.from(y, (v, i) => (k >= 0 && i >= k ? v : NaN));
  return { data, model };
}
