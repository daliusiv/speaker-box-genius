/**
 * Quality gate for traced datasheet curves (#1085, plan D7): a curve is stored only when it agrees
 * with the driver's own published values. Pure, so `pnpm db:traces` (before writing) and
 * `validate:db` (on what is stored) run the same checks.
 *
 * - Impedance: its peak within 10 % of Fs and its height within 35 % of Re·(1 + Qms/Qes); its minimum
 *   above the peak between 0.9 and 1.35 × Re (a coil's rise and the voice-coil temperature keep it
 *   above Re; much more means a wrong axis; a heavy coil's own Re and Le may put it higher); it runs on past the resonance, to 8 × Fs at least (a
 *   trace that stops on the way up the peak is no impedance curve), with no hole wider than ⅓ octave.
 * - Response: its level over the passband no more than 4 dB below and 2 dB above the sensitivity the
 *   datasheet states (makers quote a figure their own chart often falls a few dB short of: 152 of
 *   185 responses refused at 2 dB read 0 to 4 dB under it; Dalius, 8 Dec 2026) or, without one,
 *   within 3 dB of the one worked out from T/S, at the chart's reference; no hole
 *   wider than ⅓ octave between 100 Hz (or 1.5 × Fs) and 15 kHz. A subwoofer may also be at that
 *   level just above its resonance (2 × Fs to 200 Hz or more), and its curve is asked for to 500 Hz.
 * - Off-axis: not louder than on-axis above 2 kHz (more than 1 dB at over 15 % of its points: an
 *   on-axis dip can leave a few points above), and within 1 dB of it below 300 Hz.
 *   A failing angle is dropped; the rest stay.
 * - No two angles the same line above 2 kHz, on-axis included: charts that draw every angle in one
 *   colour can send the tracer along one line twice (six SEAS drivers, #1669). Which angle a shared
 *   line belongs to can't be told, so both go.
 */
import { sensitivity1W } from "../../engine/src/similar.ts";
import { unpackCurve } from "../../engine/src/curveCodec.ts";
import type { Curve } from "../../engine/src/measured.ts";
import type { Driver, TracedCurves } from "../../schema/src/index.ts";

export interface TraceProblem {
  curve: "frd" | "zma" | `off ${number}° ${"hor" | "ver"}`;
  message: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

const within = (c: Curve, lo: number, hi: number) => c.f.map((f, i) => [f, c.v[i]!] as const).filter(([f]) => f >= lo && f <= hi);

/** Holes wider than ⅓ octave inside [lo, hi] (Hz). */
export function holes(c: Curve, lo: number, hi: number): [number, number][] {
  const out: [number, number][] = [];
  const f = c.f.filter((x) => x >= lo && x <= hi);
  if (!f.length) return [[lo, hi]];
  if (Math.log2(f[0]! / lo) > 1 / 3) out.push([lo, f[0]!]);
  for (let i = 1; i < f.length; i++) if (Math.log2(f[i]! / f[i - 1]!) > 1 / 3) out.push([f[i - 1]!, f[i]!]);
  if (Math.log2(hi / f[f.length - 1]!) > 1 / 3) out.push([f[f.length - 1]!, hi]);
  return out;
}

/**
 * The lowest impedance above the resonance that the driver's own T/S values give (Re in series with
 * Le, and the motional peak from Fs, Qms and Qes); null without Le or the Q values.
 */
export function modelMinimum(ts: Driver["ts"]): number | null {
  const { fs, re, qms, qes, le_mh } = ts;
  if (!(le_mh && le_mh > 0 && qms && qes && qms > 0 && qes > 0)) return null;
  const res = (re * qms) / qes;
  let min = Infinity;
  for (let f = fs * 1.5; f <= 20000; f *= 2 ** (1 / 24)) {
    const x = qms * (f / fs - fs / f);
    const zr = re + res / (1 + x * x), zi = (-res * x) / (1 + x * x) + 2 * Math.PI * f * le_mh * 1e-3;
    min = Math.min(min, Math.hypot(zr, zi));
  }
  return Number.isFinite(min) ? min : null;
}

/** An impedance curve must reach this many times Fs: past the resonance and into where the coil's rise shows. */
export const IMPEDANCE_REACH = 8;

export function checkImpedance(d: Pick<Driver, "ts">, z: Curve): string[] {
  const out: string[] = [];
  const { fs, re } = d.ts;
  const near = within(z, fs / 3, fs * 3);
  if (!near.length) return [`doesn't cover Fs (${fs} Hz)`];
  const peak = near.reduce((b, p) => (p[1] > b[1] ? p : b));
  if (Math.abs(peak[0] / fs - 1) > 0.1) out.push(`peak at ${peak[0].toFixed(0)} Hz, Fs is ${fs} Hz (more than 10 % apart)`);
  const { qms, qes } = d.ts;
  if (qms && qes && qms > 0 && qes > 0) {
    const zmax = re * (1 + qms / qes);
    if (Math.abs(peak[1] / zmax - 1) > 0.35) out.push(`peak ${peak[1].toFixed(1)} Ω, T/S give ${zmax.toFixed(1)} Ω (more than 35 % apart)`);
  }
  // A curve the tracer lost on the peak's flank ends there: it has the resonance and nothing a crossover needs.
  const top = z.f[z.f.length - 1]!;
  if (top < IMPEDANCE_REACH * fs) out.push(`stops at ${top.toFixed(0)} Hz, before ${IMPEDANCE_REACH} × Fs (${(IMPEDANCE_REACH * fs).toFixed(0)} Hz)`);
  const gaps = holes(z, Math.max(z.f[0]!, fs / 2), Math.min(top, 20000));
  if (gaps.length) out.push(`holes wider than ⅓ octave: ${gaps.map(([a, b]) => `${a.toFixed(0)}–${b.toFixed(0)} Hz`).join(", ")}`);
  const above = within(z, peak[0] * 1.5, Math.max(peak[0] * 1.5, 20000));
  if (above.length) {
    const min = Math.min(...above.map((p) => p[1]));
    // A long, heavy coil (a subwoofer's) lifts the low point well above Re: the driver's own Re, Le and
    // resonance say how far, and the bound follows them where that is beyond 1.35 × Re.
    const most = Math.max(1.35 * re, 1.15 * (modelMinimum(d.ts) ?? 0));
    if (min < 0.9 * re || min > most) out.push(`minimum above the peak ${min.toFixed(2)} Ω, Re is ${re} Ω (outside 0.9–${(most / re).toFixed(2)} × Re)`);
  }
  return out;
}

/** Expected passband level (dB) at the chart's reference, from T/S; null when T/S can't give it. */
export function expectedLevel(d: Pick<Driver, "ts" | "nominal_ohms">, ref: TracedCurves["ref"]): number | null {
  const { fs, vas_l, qes, re } = d.ts;
  if (!(fs > 0 && vas_l && vas_l > 0 && qes && qes > 0)) return null;
  const w1 = sensitivity1W({ fs, vas_l, qes });
  if (w1 === null) return null;
  // sensitivity1W is for 1 W into Re. 1 W on nominal = √Znom volts → Znom/Re watts into Re; 2.83 V → 8/Re watts.
  return ref === "1W/1m" ? w1 + 10 * Math.log10(d.nominal_ohms / re) : w1 + 10 * Math.log10(8 / re);
}

/** `top`: where the datasheet's chart ends (some stop at 10 kHz); holes are looked for up to it, or 15 kHz. */
/**
 * The longest stretch where the curve doesn't move by more than 0.05 dB and sits on a round level (a
 * multiple of 5 dB, where charts draw their gridlines), if it spans 1.2 octaves or more: the
 * tracer riding a gridline. A smoothed chart can be flat for that long on its own (Dayton), but not
 * exactly on a gridline's level.
 */
export function flatRun(c: Curve): { f: number; oct: number } | null {
  let best: { f: number; oct: number } | null = null;
  let i0 = 0;
  for (let i = 1; i <= c.f.length; i++) {
    const still = i < c.f.length && Math.abs(c.v[i]! - c.v[i0]!) <= 0.05;
    if (!still) {
      const oct = Math.log2(c.f[i - 1]! / c.f[i0]!);
      const v = c.v[i0]!;
      if (oct >= 1.2 && Math.abs(v - 5 * Math.round(v / 5)) <= 0.15 && (!best || oct > best.oct)) best = { f: c.f[i0]!, oct };
      i0 = i;
    }
  }
  return best;
}

/** How far below and above the datasheet's stated sensitivity a traced response's passband may read (dB). */
export const STATED_UNDER_DB = 4, STATED_OVER_DB = 2;

export function checkResponse(d: Pick<Driver, "ts" | "nominal_ohms" | "type">, c: Curve, ref: TracedCurves["ref"], stated?: number, top = 15000): string[] {
  const out: string[] = [];
  const lo = Math.max(100, 1.5 * d.ts.fs);
  // A subwoofer's chart is asked for what a subwoofer is used for: to 500 Hz, wherever its curve goes on to.
  const gaps = holes(c, lo, Math.min(d.type === "subwoofer" ? 500 : 15000, top));
  if (gaps.length) out.push(`holes wider than ⅓ octave: ${gaps.map(([a, b]) => `${a.toFixed(0)}–${b.toFixed(0)} Hz`).join(", ")}`);
  const flat = flatRun(c);
  if (flat) out.push(`dead flat for ${flat.oct.toFixed(1)} octaves from ${flat.f.toFixed(0)} Hz: a gridline, not a response`);
  // A frequency axis read a decade low (its labels lost a digit: "200" read as 20) passes every check above
  // with the curve's own levels: no response chart starts below 4 Hz, and only a subwoofer's stops short of 3 kHz.
  if (c.f.length) {
    const first = c.f[0]!, last = c.f[c.f.length - 1]!;
    if (first < 4) out.push(`starts at ${first.toFixed(1)} Hz: its frequency axis was read too low`);
    else if (d.type !== "subwoofer" && last < 3000) out.push(`stops at ${last.toFixed(0)} Hz: not the whole response of a ${d.type} (or its frequency axis was read too low)`);
  }
  const want = stated ?? expectedLevel(d, ref);
  // Against a stated sensitivity a chart may read up to 4 dB low, 2 dB high; against T/S, 3 dB either way.
  const [under, over] = stated !== undefined ? [STATED_UNDER_DB, STATED_OVER_DB] : [3, 3];
  if (want !== null) {
    // Passband: two octaves above the resonance region, below breakup for big cones.
    const pbLo = Math.max(200, 3 * d.ts.fs);
    const pbHi = Math.max(pbLo * 2, d.type === "tweeter" ? 10000 : Math.min(2000, 1e5 / Math.sqrt(d.ts.sd_cm2)));
    const bands: [number, number][] = [[pbLo, pbHi]];
    // A subwoofer with a long, heavy coil is already falling there: its level is the one just above
    // its resonance. (A PA subwoofer measured in free field reads low down there and right higher up:
    // either band at the stated level will do.)
    if (d.type === "subwoofer") bands.push([Math.max(2 * d.ts.fs, 40), Math.max(4 * d.ts.fs, 200)]);
    const lvls = bands.map(([a, b]) => median(within(c, a, b).map((p) => p[1]))).filter((v) => Number.isFinite(v));
    if (!lvls.length) out.push(`no points in the passband (${pbLo.toFixed(0)}–${pbHi.toFixed(0)} Hz)`);
    else {
      const fits = (v: number) => v - want >= -under && v - want <= over;
      const lvl = lvls.find(fits) ?? lvls.reduce((x, y) => (Math.abs(y - want) < Math.abs(x - want) ? y : x));
      if (!fits(lvl)) {
        const how = stated === undefined ? `more than ${under} dB apart` : lvl < want ? `more than ${under} dB below it` : `more than ${over} dB above it`;
        out.push(`passband ${lvl.toFixed(1)} dB, ${stated !== undefined ? "the datasheet states" : "T/S gives"} ${want.toFixed(1)} dB (${how})`);
      }
    }
  }
  return out;
}

/**
 * A lookup of `c`'s value at the point nearest a frequency, within 1/12 octave (NaN when none is
 * that close; of points equally near, the later one).
 *
 * A curve runs up in frequency, so each lookup is a binary search. Scanning the whole curve for
 * every point cost a few ms per off-axis curve, and `loadDatabase` re-checks every traced curve:
 * with ~1,150 traced drivers that was most of a 5–15 s load, paid by each test file and script
 * that reads the database. A curve that doesn't run up is scanned whole, as before.
 */
export function nearest(c: Curve): (f: number) => number {
  const n = c.f.length;
  const dist = (i: number, f: number) => Math.abs(Math.log2(c.f[i]! / f));
  let rising = n > 0 && c.f[0]! > 0;
  for (let i = 1; i < n && rising; i++) rising = c.f[i]! >= c.f[i - 1]!;
  if (!rising)
    return (f) => {
      let best = NaN;
      let bd = 1 / 12;
      for (let i = 0; i < n; i++) {
        const d = dist(i, f);
        if (d <= bd) (bd = d), (best = c.v[i]!);
      }
      return best;
    };
  return (f) => {
    // The first point above f (n when there is none); the one before it is the last at or below f.
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (c.f[m]! <= f) lo = m + 1;
      else hi = m;
    }
    // Later points as near as that one (repeated frequencies) win, as in a scan from the start.
    let up = lo;
    while (up + 1 < n && dist(up + 1, f) <= dist(up, f)) up++;
    let down = lo - 1;
    while (down > 0 && dist(down - 1, f) < dist(down, f)) down--;
    const du = up < n ? dist(up, f) : NaN;
    const dd = down >= 0 ? dist(down, f) : NaN;
    if (du <= 1 / 12 && !(dd < du)) return c.v[up]!;
    return dd <= 1 / 12 ? c.v[down]! : NaN;
  };
}

/**
 * True when two curves are one line above 2 kHz: 90 % of `b`'s points there within 0.25 dB of `a`.
 * A big cone's first 15° stays near on-axis up there, but not that near (the closest pair of real
 * angles in the database shares 30 % of its points). Under 24 points can't tell.
 */
export function sameLine(a: Curve, b: Curve): boolean {
  const at = nearest(a);
  const apart = within(b, 2000, 20000)
    .map(([f, v]) => Math.abs(v - at(f)))
    .filter((d) => Number.isFinite(d));
  return apart.length >= 24 && apart.filter((d) => d <= 0.25).length >= 0.9 * apart.length;
}

/** For each off-axis curve, the first other angle of its plane that is the same line; null when it has a line of its own. */
export function twinAngles(off: { deg: number; plane: "hor" | "ver"; c: Curve }[]): (number | null)[] {
  return off.map((o, i) => off.find((p, j) => j !== i && p.plane === o.plane && sameLine(p.c, o.c))?.deg ?? null);
}

/** What the gate says about an angle whose line is another angle's. */
export const twinMessage = (deg: number) => `the same line as ${deg}° above 2 kHz: the tracer followed one curve twice`;

export function checkOffAxis(on: Curve, off: Curve): string[] {
  const out: string[] = [];
  if (sameLine(on, off)) out.push("the same line as on-axis above 2 kHz: the tracer followed the on-axis curve");
  const at = nearest(on);
  // The off-axis points in a band, each with the on-axis level beside it (none near: left out).
  const beside = (lo: number, hi: number) =>
    within(off, lo, hi)
      .map(([f, v]) => [v, at(f)] as const)
      .filter(([, o]) => Number.isFinite(o));
  const top = beside(2000, 20000);
  const hi = top.filter(([v, o]) => v > o + 1);
  if (hi.length > Math.max(2, 0.15 * top.length)) out.push(`louder than on-axis above 2 kHz (${hi.length} of ${top.length} points)`);
  const bottom = beside(20, 300);
  const low = bottom.filter(([v, o]) => Math.abs(v - o) > 1);
  if (low.length > Math.max(2, 0.15 * bottom.length)) out.push(`differs from on-axis by more than 1 dB below 300 Hz (${low.length} of ${bottom.length} points)`);
  return out;
}

/** Every problem with a driver's traced curves (decoded from their packed form). */
export function checkTraced(d: Driver, t: Pick<TracedCurves, "frd" | "zma" | "off" | "ref" | "sensitivity_db">): TraceProblem[] {
  const out: TraceProblem[] = [];
  const unpack = (s: string) => unpackCurve(s).curve;
  let on: Curve | null = null;
  if (t.frd) {
    on = unpack(t.frd);
    // The stored curve doesn't say where its chart ended: a curve stopping short of 15 kHz is checked to its own end (the tracer checked it against the chart).
    for (const m of checkResponse(d, on, t.ref, t.sensitivity_db, on.f.length ? on.f[on.f.length - 1]! : 15000)) out.push({ curve: "frd", message: m });
  }
  if (t.zma) for (const m of checkImpedance(d, unpack(t.zma))) out.push({ curve: "zma", message: m });
  if (on) {
    const off = (t.off ?? []).map((o) => ({ deg: o.deg, plane: o.plane, c: unpack(o.frd) }));
    const twins = twinAngles(off);
    off.forEach((o, i) => {
      for (const m of [...checkOffAxis(on, o.c), ...(twins[i] !== null ? [twinMessage(twins[i]!)] : [])]) out.push({ curve: `off ${o.deg}° ${o.plane}`, message: m });
    });
  }
  return out;
}
