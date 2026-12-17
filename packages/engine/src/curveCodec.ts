/**
 * Response and impedance files packed small enough for share links.
 *
 * A file (an FRD: Hz, dB, phase; or a ZMA: Hz, ohms, phase) is resampled onto a fixed log grid
 * of 96 points per octave (f = 1 kHz · 2^(j/96); a sharp breakup peak keeps its top to ~0.1 dB),
 * lightly smoothed where the file is denser than that (the points within each grid step are
 * averaged), its level quantised to 0.05 dB (ZMA: steps of
 * 0.5 % in ohms) and its unwrapped phase to 0.5°, each column stored as second differences
 * (smooth curves give tiny numbers), zigzag varints, base64url. Only the span the file covers is
 * stored. Links carry this; browser saves and project files keep the original text.
 *
 * Packed form: "<kind><j0>.<n>.<data>", kind "f" (FRD with phase), "g" (FRD, level only),
 * "z" (ZMA with phase), "y" (ZMA, ohms only).
 */
import type { Curve } from "./measured.ts";

export const PER_OCTAVE = 96;
const DB_STEP = 0.05;
const DEG_STEP = 0.5;
const LOG_OHM_STEP = Math.log(1.005);
/** The grid goes from about 1 Hz to 100 kHz. */
const J_MIN = -960;
const J_MAX = 640;

export const gridHz = (j: number) => 1000 * 2 ** (j / PER_OCTAVE);

/** Phase made continuous (no ±180° jumps), so it interpolates and differences smoothly. */
export function unwrapDeg(p: readonly number[]): number[] {
  const out: number[] = [];
  let off = 0;
  for (let i = 0; i < p.length; i++) {
    if (i > 0) {
      const d = p[i]! + off - out[i - 1]!;
      if (d > 180) off -= 360 * Math.round(d / 360);
      else if (d < -180) off += 360 * Math.round(-d / 360);
    }
    out.push(p[i]! + off);
  }
  return out;
}

/** Linear interpolation in log frequency (values held flat beyond the ends). */
function interp(f: readonly number[], v: readonly number[], x: number): number {
  if (x <= f[0]!) return v[0]!;
  const n = f.length;
  if (x >= f[n - 1]!) return v[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (f[m]! <= x) lo = m;
    else hi = m;
  }
  const t = Math.log(x / f[lo]!) / Math.log(f[hi]! / f[lo]!);
  return v[lo]! + t * (v[hi]! - v[lo]!);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function varints(values: readonly number[]): number[] {
  const bytes: number[] = [];
  for (const v of values) {
    // A level or phase too large to be one (1e308 in a file) rounds to ±Infinity: the loop below would never end.
    if (!Number.isFinite(v)) throw new RangeError("Curve values are out of range");
    let z = v >= 0 ? v * 2 : -v * 2 - 1;
    while (z >= 0x80) {
      bytes.push((z % 0x80) | 0x80);
      z = Math.floor(z / 0x80);
    }
    bytes.push(z);
  }
  return bytes;
}

function unvarints(bytes: readonly number[]): number[] {
  const out: number[] = [];
  let z = 0;
  let mul = 1;
  for (const b of bytes) {
    z += (b & 0x7f) * mul;
    if (b & 0x80) {
      mul *= 0x80;
      continue;
    }
    out.push(z % 2 === 0 ? z / 2 : -(z + 1) / 2);
    z = 0;
    mul = 1;
  }
  return out;
}

function toB64(bytes: readonly number[]): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) s += B64[n & 63]!;
  }
  return s;
}

function fromB64(s: string): number[] {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error("bad packed curve");
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}

/** Second differences: q0, q1−q0, then (q[i]−q[i−1])−(q[i−1]−q[i−2]). */
function diff2(q: readonly number[]): number[] {
  return q.map((v, i) => (i === 0 ? v : i === 1 ? v - q[0]! : v - 2 * q[i - 1]! + q[i - 2]!));
}

function undiff2(d: readonly number[]): number[] {
  const q: number[] = [];
  d.forEach((v, i) => q.push(i === 0 ? v : i === 1 ? v + q[0]! : v + 2 * q[i - 1]! - q[i - 2]!));
  return q;
}

/** Pack a parsed file ("spl" = FRD, "impedance" = ZMA). */
export function packCurve(c: Curve, kind: "spl" | "impedance"): string {
  const f0 = c.f[0]!;
  const f1 = c.f[c.f.length - 1]!;
  const j0 = Math.max(J_MIN, Math.ceil(PER_OCTAVE * Math.log2(f0 / 1000) - 1e-9));
  const j1 = Math.min(J_MAX, Math.floor(PER_OCTAVE * Math.log2(f1 / 1000) + 1e-9));
  if (j1 < j0) throw new Error("the file covers less than 1/96 octave");
  const n = j1 - j0 + 1;
  const lvl = kind === "spl" ? c.v : c.v.map((x) => Math.log(x));
  const step = kind === "spl" ? DB_STEP : LOG_OHM_STEP;
  const phase = c.phase ? unwrapDeg(c.phase) : null;
  const ql: number[] = [];
  const qp: number[] = [];
  const half = 2 ** (1 / (2 * PER_OCTAVE));
  let k = 0;
  for (let i = 0; i < n; i++) {
    const x = gridHz(j0 + i);
    // The file's points within this grid step: averaged when there are a few (light smoothing), else read off the line.
    while (k < c.f.length && c.f[k]! < x / half) k++;
    let m = k;
    let sl = 0;
    let sp = 0;
    while (m < c.f.length && c.f[m]! < x * half) {
      sl += lvl[m]!;
      if (phase) sp += phase[m]!;
      m++;
    }
    const cnt = m - k;
    const L = cnt >= 3 ? sl / cnt : interp(c.f, lvl, x);
    ql.push(Math.round(L / step));
    if (phase) qp.push(Math.round((cnt >= 3 ? sp / cnt : interp(c.f, phase, x)) / DEG_STEP));
  }
  const data = toB64(varints([...diff2(ql), ...(phase ? diff2(qp) : [])]));
  const tag = kind === "spl" ? (phase ? "f" : "g") : phase ? "z" : "y";
  return `${tag}${j0}.${n}.${data}`;
}

/** Back from packCurve: the grid points, levels (dB or ohms) and phase (wrapped to ±180°) if packed. */
export function unpackCurve(s: string): { kind: "spl" | "impedance"; curve: Curve } {
  const m = /^([fgzy])(-?\d{1,4})\.(\d{1,4})\.([A-Za-z0-9_-]*)$/.exec(s);
  if (!m) throw new Error("bad packed curve");
  const tag = m[1]!;
  const j0 = Number(m[2]);
  const n = Number(m[3]);
  if (j0 < J_MIN || j0 + n - 1 > J_MAX || n < 1) throw new Error("bad packed curve");
  const hasPhase = tag === "f" || tag === "z";
  const nums = unvarints(fromB64(m[4]!));
  if (nums.length !== (hasPhase ? 2 * n : n)) throw new Error("bad packed curve");
  const kind = tag === "f" || tag === "g" ? "spl" : "impedance";
  const ql = undiff2(nums.slice(0, n));
  const f = Array.from({ length: n }, (_, i) => gridHz(j0 + i));
  const v = kind === "spl" ? ql.map((q) => q * DB_STEP) : ql.map((q) => Math.exp(q * LOG_OHM_STEP));
  const curve: Curve = { f, v };
  if (hasPhase) {
    curve.phase = undiff2(nums.slice(n)).map((q) => {
      const d = q * DEG_STEP;
      return d - 360 * Math.round(d / 360);
    });
  }
  return { kind, curve };
}
