/**
 * Starting points for a passive crossover: textbook ladders (Butterworth, Linkwitz-Riley, Bessel;
 * 1st–4th order) for each way at the crossover points, sized for the way's impedance there, and
 * E-series rounding. Values are a starting point: the drivers' own roll-offs and impedance
 * curves move the result, which is why the System chart shows the real sum.
 */
import type { Part } from "@sbg/engine";

export type PresetId = "BW1" | "BW2" | "LR2" | "BES2" | "BW3" | "BES3" | "LR4" | "BW4" | "BES4";

export const PRESETS: { id: PresetId; label: string; order: number }[] = [
  { id: "BW1", label: "1st order", order: 1 },
  { id: "LR2", label: "LR2", order: 2 },
  { id: "BW2", label: "Butterworth 2", order: 2 },
  { id: "BES2", label: "Bessel 2", order: 2 },
  { id: "BW3", label: "Butterworth 3", order: 3 },
  { id: "BES3", label: "Bessel 3", order: 3 },
  { id: "LR4", label: "LR4", order: 4 },
  { id: "BW4", label: "Butterworth 4", order: 4 },
  { id: "BES4", label: "Bessel 4", order: 4 },
];

/**
 * Low-pass ladder values at R = 1 Ω, ω = 1 rad/s from a voltage source: series L, shunt C,
 * series L, shunt C (Bessel phase-normalised). Solved from each response's polynomial.
 */
const NORMALISED: Record<PresetId, number[]> = {
  BW1: [1],
  BW2: [1.414214, 0.707107],
  LR2: [2, 0.5],
  BES2: [1.3617, 0.4539],
  BW3: [1.5, 1.333333, 0.5],
  BES3: [1.463083, 0.842736, 0.292617],
  LR4: [1.885618, 1.59099, 0.942809, 0.353553],
  BW4: [1.530734, 1.577161, 1.082392, 0.382683],
  BES4: [1.501176, 0.978063, 0.612724, 0.21139],
};

/** Even 2nd-order sections need the higher way inverted to sum flat (LR2, BW2, BES2; BW3 is ±90°, either way). */
export const INVERT_HIGHER: Record<PresetId, boolean> = { BW1: false, BW2: true, LR2: true, BES2: true, BW3: false, BES3: false, LR4: false, BW4: false, BES4: false };

/** A typical air-core coil's DC resistance (Ω) for its inductance (mH): about 18 AWG. */
export const estimatedDcr = (mH: number) => Number((0.45 * mH ** 0.6).toFixed(2));

const r3 = (x: number) => Number(x.toPrecision(3));

/** A low-pass at `hz` into `ohms` (from the amplifier: series L first). */
export function lowPass(id: PresetId, hz: number, ohms: number): Part[] {
  const w = 2 * Math.PI * hz;
  return NORMALISED[id].map((v, k): Part => {
    if (k % 2 === 0) {
      const L = r3(((v * ohms) / w) * 1000);
      return { pos: "series", kind: "L", L, rL: estimatedDcr(L) };
    }
    return { pos: "shunt", kind: "C", C: r3((v / (ohms * w)) * 1e6) };
  });
}

/** A high-pass at `hz` into `ohms` (series C first): the low-pass turned over, element by element. */
export function highPass(id: PresetId, hz: number, ohms: number): Part[] {
  const w = 2 * Math.PI * hz;
  return NORMALISED[id].map((v, k): Part => {
    if (k % 2 === 0) return { pos: "series", kind: "C", C: r3((1 / (v * ohms * w)) * 1e6) };
    const L = r3((ohms / (v * w)) * 1000);
    return { pos: "shunt", kind: "L", L, rL: estimatedDcr(L) };
  });
}

/**
 * Each way's network for crossover points `points` (one between each pair of neighbouring ways,
 * lowest first): the lowest way a low-pass, the highest a high-pass, those between a band-pass
 * (`bandPass`: the textbook high-pass × low-pass as one network, with an L-pad for its extra gain).
 * `ohmsAt(i, hz)`: way i's impedance there.
 */
export function startingNetworks(id: PresetId, points: readonly number[], ohmsAt: (way: number, hz: number) => number, half: readonly boolean[] = []): Part[][] {
  return wayEdges(points, half).map(([f1, f2], i) => {
    if (f1 !== null && f2 !== null) {
      // A band-pass is sized for one impedance: the geometric mean of the way's at its two points.
      const z = Math.sqrt(ohmsAt(i, f1) * ohmsAt(i, f2));
      const bp = bandPass(id, f1, f2, z);
      if (bp) return bp.gainDb >= -PAD_FROM_DB ? withLevel(bp.network, -bp.gainDb, z).network : bp.network;
    }
    const hp = f1 !== null ? highPass(id, f1, ohmsAt(i, f1)) : [];
    const lp = f2 !== null ? lowPass(id, f2, ohmsAt(i, f2)) : [];
    return [...hp, ...lp];
  });
}

/**
 * 2.5-way (#1301 item 2): which ways are a second woofer right above the first ("Woofer 2"). Such a
 * way plays the bass with the woofer below it and stops lower.
 */
export function halfWays(roles: readonly string[]): boolean[] {
  return roles.map((r, i) => i > 0 && r === "woofer" && roles[i - 1] === "woofer");
}

/**
 * Each way's high-pass and low-pass (Hz; null: none) at the crossover points, one point between each
 * pair of neighbouring ways, lowest first. A 2.5-way's second woofer (`half`) is low-passed at the
 * point below it and high-passed as the woofer under it is; that woofer plays on to the point above.
 */
export function wayEdges(points: readonly number[], half: readonly boolean[] = []): [number | null, number | null][] {
  const n = points.length + 1;
  const edges = Array.from({ length: n }, (_, i): [number | null, number | null] => [i > 0 ? points[i - 1]! : null, i < n - 1 ? points[i]! : null]);
  for (let i = 1; i < n; i++) {
    if (!half[i]) continue;
    const below = edges[i - 1]!;
    edges[i] = [below[0], points[i - 1]!];
    edges[i - 1] = [below[0], i < n - 1 ? points[i]! : null];
  }
  return edges;
}

/**
 * Which ways the starting point inverts (even-order presets invert every other way up the chain): a
 * 2.5-way's second woofer keeps the first woofer's polarity, as both play the bass together.
 */
export function invertedWays(id: PresetId, half: readonly boolean[], n: number): boolean[] {
  let k = -1;
  return Array.from({ length: n }, (_, i) => {
    if (!half[i]) k++;
    return INVERT_HIGHER[id] && k % 2 === 1;
  });
}

/* ---- Band-pass synthesis ---- */

/** Polynomials in s, lowest power first. */
type Poly = number[];
const pAdd = (a: Poly, b: Poly): Poly => Array.from({ length: Math.max(a.length, b.length) }, (_, k) => (a[k] ?? 0) + (b[k] ?? 0));
const pMul = (a: Poly, b: Poly): Poly => {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j]! += x * y)));
  return out;
};
const pScale = (a: Poly, c: number): Poly => a.map((x) => x * c);
const pTrim = (a: Poly): Poly => {
  const big = Math.max(1, ...a.map(Math.abs));
  const out = a.slice();
  while (out.length > 1 && Math.abs(out[out.length - 1]!) < 1e-12 * big) out.pop();
  return out;
};

/** The textbook low-pass's denominator at ω = 1, R = 1 (H = 1 / D), from its ladder values. */
function lowPassDenominator(id: PresetId): Poly {
  // ABCD of the ladder, entries as polynomials: series sL = [[1, sL], [0, 1]], shunt sC = [[1, 0], [sC, 1]].
  let A: Poly = [1];
  let B: Poly = [0];
  NORMALISED[id].forEach((v, k) => {
    if (k % 2 === 0) B = pAdd(pMul(A, [0, v]), B);
    else A = pAdd(A, pMul(B, [0, v]));
  });
  return pAdd(A, B);
}

/**
 * The textbook band-pass (the preset's high-pass at `f1` × its low-pass at `f2`) as one ladder into
 * `ohms`: the same parts as the two sections in a row (high-pass first), sized together so the
 * shape is exact. Two sections sized on their own load each other: an LR4 at 350 Hz and 1.6 kHz
 * peaks 7 dB and dips to 1.3 Ω into 8 Ω. Synthesis: H = N / D with D = D_hp·D_lp; the admittance
 * at the driver with the amplifier shorted is (even part of D) / (odd part), or its inverse for an
 * odd order, and the parts come off it from the driver end as poles at ∞ (series L, shunt C) and
 * at 0 (series C, shunt L). The ladder's passband gain is then above 0 dB (`gainDb`): a lossless
 * network can't lose it, so an L-pad takes it off. Null when the points aren't in order.
 */
export function bandPass(id: PresetId, f1: number, f2: number, ohms: number): { network: Part[]; gainDb: number } | null {
  if (!(f1 > 0) || !(f2 > f1) || !(ohms > 0)) return null;
  const f0 = Math.sqrt(f1 * f2);
  const wh = f1 / f0;
  const wl = f2 / f0;
  const a = lowPassDenominator(id);
  const n = a.length - 1;
  // At ω0 = 1: D_lp(p) = a(p / wl); D_hp(p) = (p / wh)^n · a(wh / p), with the numerator (p / wh)^n.
  const dl = a.map((x, k) => x / wl ** k);
  const dh = new Array<number>(n + 1).fill(0);
  a.forEach((x, k) => (dh[n - k]! += x * wh ** (k - n)));
  const d = pMul(dh, dl);
  const even = d.map((x, k) => (k % 2 === 0 ? x : 0));
  const odd = d.map((x, k) => (k % 2 === 1 ? x : 0));
  // The parts from the driver end back to the amplifier.
  const seq = [...highPass(id, f1, 1), ...lowPass(id, f2, 1)].map((p) => ({ pos: p.pos, kind: p.kind })).reverse();
  let num = pTrim(n % 2 === 0 ? even : odd);
  let den = pTrim(n % 2 === 0 ? odd : even);
  let mode: "Y" | "Z" = "Y";
  const vals: number[] = [];
  for (const { pos, kind } of seq) {
    const want = pos === "shunt" ? "Y" : "Z";
    if (mode !== want) {
      [num, den] = [den, num];
      mode = want;
    }
    const atInf = (pos === "shunt" && kind === "C") || (pos === "series" && kind === "L");
    if (atInf) {
      if (num.length !== den.length + 1) return null;
      const c = num[num.length - 1]! / den[den.length - 1]!;
      num = pTrim(pAdd(num, pScale(pMul([0, c], den), -1)));
      vals.push(c);
    } else {
      if (Math.abs(den[0]!) > 1e-9 * Math.max(...den.map(Math.abs))) return null;
      const d1 = den.slice(1);
      const c = num[0]! / d1[0]!;
      const rest = pAdd(num, pScale(d1, -c));
      num = pTrim(rest.length > 1 ? rest.slice(1) : [0]);
      den = d1;
      vals.push(1 / c);
    }
    if (!(vals[vals.length - 1]! > 0) || !Number.isFinite(vals[vals.length - 1]!)) return null;
  }
  vals.reverse();
  const w0 = 2 * Math.PI * f0;
  const parts = [...highPass(id, f1, 1), ...lowPass(id, f2, 1)];
  const network: Part[] = parts.map((p, k) => {
    if (p.kind === "L") {
      const L = r3(((vals[k]! * ohms) / w0) * 1000);
      return { pos: p.pos, kind: "L", L, rL: estimatedDcr(L) };
    }
    return { pos: p.pos, kind: "C", C: r3((vals[k]! / (ohms * w0)) * 1e6) };
  });
  // The gain at the centre against the textbook product's there (DCR set aside).
  // Parts as { pos, kind, v } in henries and farads; into R = 1 from a voltage source.
  type El = { pos: Part["pos"]; kind: Part["kind"]; v: number };
  const gain = (els: El[], w: number) => {
    let v = { re: 1, im: 0 };
    let z = { re: 0, im: 0 };
    for (const p of els) {
      const zp = p.kind === "L" ? { re: 0, im: w * p.v } : { re: 0, im: -1 / (w * p.v) };
      if (p.pos === "series") z = { re: z.re + zp.re, im: z.im + zp.im };
      else {
        // Thevenin: v·zp / (z + zp), z·zp / (z + zp).
        const s = { re: z.re + zp.re, im: z.im + zp.im };
        const m = s.re * s.re + s.im * s.im;
        const div = (x: { re: number; im: number }) => ({ re: (x.re * s.re + x.im * s.im) / m, im: (x.im * s.re - x.re * s.im) / m });
        const mul = (x: { re: number; im: number }, y: { re: number; im: number }) => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
        v = div(mul(v, zp));
        z = div(mul(z, zp));
      }
    }
    // Into the load R = 1 (normalised).
    const s = { re: z.re + 1, im: z.im };
    return Math.hypot(v.re, v.im) / Math.hypot(s.re, s.im);
  };
  const synth = gain(vals.map((v, k) => ({ pos: parts[k]!.pos, kind: parts[k]!.kind, v })), 1);
  // The textbook sections at ω0 = 1 (unrounded): each alone into R = 1.
  const section = (hp: boolean) =>
    NORMALISED[id].map((x, k): El => (hp ? (k % 2 === 0 ? { pos: "series", kind: "C", v: 1 / (x * wh) } : { pos: "shunt", kind: "L", v: 1 / (x * wh) }) : k % 2 === 0 ? { pos: "series", kind: "L", v: x / wl } : { pos: "shunt", kind: "C", v: x / wl }));
  const textbook = gain(section(true), 1) * gain(section(false), 1);
  return { network, gainDb: 20 * Math.log10(synth / textbook) };
}

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];

/** The nearest value in an E series (by ratio). */
export function roundE(v: number, series: "E12" | "E24"): number {
  if (!(v > 0)) return v;
  const list = series === "E12" ? E12 : E24;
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

/**
 * A part with its R, L and C rounded to an E series. A coil's DCR follows its new inductance (#1301
 * item 7: a 7.22 mH coil snapped to 6.8 mH kept its 1.47 Ω): the same wire, as `estimatedDcr`
 * scales it (DCR ∝ L^0.6).
 */
export function roundPartE(p: Part, series: "E12" | "E24"): Part {
  const L = p.L ? roundE(p.L, series) : undefined;
  const rL = L !== undefined && p.L && p.rL !== undefined && p.rL > 0 ? Number((p.rL * (L / p.L) ** 0.6).toFixed(2)) : p.rL;
  return { ...p, ...(p.R ? { R: roundE(p.R, series) } : {}), ...(L !== undefined ? { L } : {}), ...(rL !== undefined ? { rL } : {}), ...(p.C ? { C: roundE(p.C, series) } : {}) };
}

/** A network with its parts rounded to an E series (roundPartE). */
export const roundNetwork = (parts: readonly Part[], series: "E12" | "E24"): Part[] => parts.map((p) => roundPartE(p, series));

/** A Zobel: a resistor and a capacitor in series, across the way. */
export const isZobel = (p: Part) => p.pos === "shunt" && p.kind === "RC";
/** A baffle step part (bscPart): a coil with a resistor across it, in line, with no capacitor. */
export const isBsc = (p: Part) => p.pos === "series" && p.kind === "RLCp" && !(p.C! > 0.001);

/** Parts' reference names as on a parts list: L1, C1, R1… (a Zobel or trap takes one number for its group). */
export function partRefs(parts: readonly Part[]): string[] {
  const n: Record<string, number> = {};
  return parts.map((p) => {
    // A baffle step is B1, B2…; other networks (Zobel, notch, trap, shelf) Z1, Z2….
    const key = p.kind === "R" || p.kind === "L" || p.kind === "C" ? p.kind : isBsc(p) ? "B" : "Z";
    n[key] = (n[key] ?? 0) + 1;
    return `${key}${n[key]}`;
  });
}

/** What a part list does, in a few words ("High-pass, 2nd order · low-pass, 2nd order"). */
export function filterLine(parts: readonly Part[]): string {
  // The L-pad, Zobels and a baffle step are named as such, not counted as filter parts.
  const pad = padAt(parts);
  const named: string[] = [];
  if (pad >= 0) named.push("L-pad");
  if (parts.some((p) => !p.off && isZobel(p))) named.push("Zobel");
  if (parts.some((p) => !p.off && isBsc(p))) named.push("baffle step");
  const on = parts.filter((p, k) => !p.off && !(pad >= 0 && (k === pad || k === pad + 1)) && !isZobel(p) && !isBsc(p));
  if (!on.length) return named.length ? cap(named.join(" · ")) : parts.some((p) => p.off) ? "Parts switched off: the driver straight from the amplifier" : "No parts: the driver straight from the amplifier";
  const hp = on.filter((p) => (p.kind === "C" && p.pos === "series") || (p.kind === "L" && p.pos === "shunt")).length;
  const lp = on.filter((p) => (p.kind === "L" && p.pos === "series") || (p.kind === "C" && p.pos === "shunt")).length;
  const bits = [];
  const ord = (n: number) => ["", "1st", "2nd", "3rd", "4th"][n] ?? `${n}th`;
  if (hp) bits.push(`high-pass, ${ord(hp)} order`);
  if (lp) bits.push(`low-pass, ${ord(lp)} order`);
  const other = on.length - hp - lp;
  if (other) bits.push(`${other} other part${other > 1 ? "s" : ""}`);
  return cap([...bits, ...named].join(" · "));
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/* ---- Level as real parts: L-pad, Zobel, baffle step ---- */

/** An L-pad's loss (dB, ≤ 0) into a resistive load z: Rs in line, then Rp across the driver. */
export function lPadDb(rs: number, rp: number, z: number): number {
  const zl = rp > 0 ? (rp * z) / (rp + z) : z;
  return 20 * Math.log10(zl / (rs + zl));
}

/**
 * Where a way's L-pad starts (its in-line R), or −1: the last in-line R followed by an R across,
 * with no filter coil or capacitor after it (Zobels, notches, traps or shelves after it still let
 * it count: projects saved before #1047 put added parts after the pad).
 */
export function padAt(network: readonly Part[]): number {
  const filter = (p: Part) => (p.kind === "L" || p.kind === "C") && !p.off;
  for (let k = network.length - 2; k >= 0; k--) {
    const p = network[k]!;
    const rp = network[k + 1]!;
    if (filter(p) || filter(rp)) return -1;
    if (!p.off && !rp.off && p.pos === "series" && p.kind === "R" && rp.pos === "shunt" && rp.kind === "R") return k;
  }
  return -1;
}

/**
 * `network` with `part` added where a builder would put it: a Zobel (R + C across) last, next to the
 * driver; anything else before the L-pad and the Zobels, so the pad stays the last thing before the
 * driver and the Level field keeps finding it.
 */
export function withPart(network: readonly Part[], part: Part): Part[] {
  const out = network.slice();
  if (part.pos === "shunt" && part.kind === "RC") return [...out, part];
  let at = padAt(out);
  if (at < 0) {
    at = out.length;
    while (at > 0 && out[at - 1]!.pos === "shunt" && out[at - 1]!.kind === "RC" && !out[at - 1]!.off) at--;
  }
  out.splice(at, 0, part);
  return out;
}

/** The level an existing L-pad gives (dB, ≤ 0; 0 without one), into z. */
export function padLevel(network: readonly Part[], z: number): number {
  const k = padAt(network);
  return k < 0 ? 0 : lPadDb(network[k]!.R ?? 0, network[k + 1]!.R ?? 0, z);
}

/** Below this cut (dB) no L-pad is built: the level stays a trim. */
export const PAD_FROM_DB = -0.5;

/**
 * A way's network and trim for a total level (dB): a cut becomes an L-pad of E24 resistors before
 * the driver (and its Zobels), sized for the way's impedance z in its passband; what the rounding
 * leaves, or a boost (a resistor can't add level), stays as the way's trim.
 */
export function withLevel(network: readonly Part[], levelDb: number, z: number): { network: Part[]; level_db: number } {
  const k = padAt(network);
  // Without a pad, a new one goes before the trailing Zobels (next to the driver, as `withPart`).
  let cut = network.length;
  if (k < 0) while (cut > 0 && network[cut - 1]!.pos === "shunt" && network[cut - 1]!.kind === "RC" && !network[cut - 1]!.off) cut--;
  const head = k < 0 ? network.slice(0, cut) : network.slice(0, k);
  const zobels = k < 0 ? network.slice(cut) : network.slice(k + 2);
  if (!(levelDb <= PAD_FROM_DB) || !(z > 0)) return { network: [...head, ...zobels], level_db: Math.round(levelDb * 10) / 10 };
  const a = 10 ** (levelDb / 20);
  const rs = roundE(z * (1 - a), "E24");
  const rp = roundE((z * a) / (1 - a), "E24");
  const got = lPadDb(rs, rp, z);
  return {
    network: [...head, { pos: "series", kind: "R", R: rs }, { pos: "shunt", kind: "R", R: rp }, ...zobels],
    level_db: Math.round((levelDb - got) * 10) / 10,
  };
}

/**
 * A way's level through a new starting point (#1081): the level it had (its L-pad and trim, as the
 * Level field shows it) carried onto the new network, unless that is within 0.5 dB of what the new
 * network gives by itself (a band-pass's own gain fix, or nothing set): then the new network as it is.
 */
export function keptLevel(prev: { network: readonly Part[]; level_db: number }, next: readonly Part[], z: number): { network: Part[]; level_db: number } {
  // A way with no parts and no trim has no level set: it takes the new network as it is (#1571: a
  // band-pass's own gain fix was taken off on a speaker's first Apply).
  if (prev.network.length === 0 && prev.level_db === 0) return { network: next.slice(), level_db: 0 };
  const was = padLevel(prev.network, z) + prev.level_db;
  const own = padLevel(next, z);
  if (Math.abs(was - own) < 0.5) return { network: next.slice(), level_db: 0 };
  return withLevel(next, was, z);
}

/** A network without its L-pad (the level's two resistors): what a starting point is compared by (#1124). */
export function withoutPad(network: readonly Part[]): Part[] {
  const k = padAt(network);
  return k < 0 ? network.slice() : [...network.slice(0, k), ...network.slice(k + 2)];
}

const sameValue = (a: number | undefined, b: number | undefined) => (a ?? 0) === (b ?? 0) || Math.abs((a ?? 0) - (b ?? 0)) <= 1e-6 * Math.max(Math.abs(a ?? 0), Math.abs(b ?? 0));
const samePart = (a: Part, b: Part) => a.pos === b.pos && a.kind === b.kind && !a.off === !b.off && sameValue(a.R, b.R) && sameValue(a.L, b.L) && sameValue(a.C, b.C) && sameValue(a.rL, b.rL);

/**
 * Whether every way's network is still the starting point `made` (#1124): the same parts with the
 * same values, level pads aside (Match levels and a kept level change those, not the filter).
 */
export function isStartingPoint(now: readonly (readonly Part[])[], made: readonly (readonly Part[])[]): boolean {
  if (now.length !== made.length) return false;
  return now.every((net, i) => {
    const a = withoutPad(net);
    const b = withoutPad(made[i]!);
    return a.length === b.length && a.every((p, k) => samePart(p, b[k]!));
  });
}

/** A Zobel across a driver (R = 1.25 Re, C = Le / R²), or null without an inductance. */
export function zobel(re_ohm: number, le_mH: number): Part | null {
  if (!(re_ohm > 0) || !(le_mH > 0)) return null;
  const r = roundE(1.25 * re_ohm, "E24");
  const c = roundE(((le_mH / 1000) / (r * r)) * 1e6, "E12");
  return { pos: "shunt", kind: "RC", R: r, C: c };
}

/**
 * Baffle step compensation in line with a way: a coil with a resistor across it. Full level below
 * the step `stepHz` (the baffle's own, as Listening shows it: `baffleStepFrequency`), `stepDb` down
 * above it, for a driver of z ohms.
 */
export function bscPart(stepHz: number, stepDb: number, z: number): Part | null {
  if (!(stepHz > 0) || !(stepDb > 0) || !(z > 0)) return null;
  const f = stepHz;
  const r = roundE(z * (10 ** (stepDb / 20) - 1), "E24");
  const l = roundE((r / (2 * Math.PI * f)) * 1000, "E12");
  return { pos: "series", kind: "RLCp", R: r, L: l, rL: 0.3, C: 0 };
}

/**
 * The step (dB) a baffle step part was made for, into z ohms: `hint` when it gives this very part, else
 * the roundest value that does (the part's resistor is an E24 one, so several steps share it).
 */
export function bscDbOf(part: Part, z: number, hint: number): number {
  const same = (db: number) => bscPart(1000, db, z)?.R === part.R;
  if (same(hint)) return hint;
  const exact = Math.min(6, 20 * Math.log10(1 + (part.R ?? 0) / z));
  for (const step of [1, 0.5]) {
    const db = Math.round(exact / step) * step;
    if (same(db)) return db;
  }
  return Math.max(0.1, Math.round(exact * 10) / 10);
}

/**
 * The way a baffle step coil goes on: the one whose band holds the step (the lowest way below the
 * first crossover point; in a 3-way with the step above it, the mid). `points` lowest first.
 */
export function bscWay(stepHz: number, points: readonly number[]): number {
  let i = 0;
  while (i < points.length && stepHz >= points[i]!) i++;
  return i;
}

/** Lowest crossover point the user can type (Hz); below it the suggested point is used. */
export const MIN_POINT_HZ = 20;

/** Highest crossover point the user can type (Hz): the top of the audio band. */
export const MAX_POINT_HZ = 20000;

/** The crossover points the user typed, one per gap between `n + 1` ways; undefined = use the suggested point. */
export function typedPoints(raw: unknown, n: number): (number | undefined)[] {
  const a = Array.isArray(raw) ? (raw as unknown[]) : [];
  return Array.from({ length: n }, (_, i) => {
    const v = a[i];
    return typeof v === "number" && v >= MIN_POINT_HZ && v <= MAX_POINT_HZ ? v : undefined;
  });
}

/** `raw` with point `i` set to `v`, or cleared (back to the suggested point) when `v` is undefined. */
export function withTypedPoint(raw: unknown, n: number, i: number, v: number | undefined): (number | null)[] {
  return typedPoints(raw, n).map((p, j) => (j === i ? v : p) ?? null);
}
