/**
 * Off-axis curves to the CTA-2034-A set ("spinorama"), polar-file names to angles, and a
 * maker's few off-axis angles filled out to the full grid.
 *
 * Input curves are SPL (dB) on one frequency grid, horizontal and vertical, 0…±180° in 10° steps
 * (horizontal + = the cabinet's right as seen from the front, vertical + = up). Averages are of
 * pressure squared.
 *
 *   Listening window: 0°, ±10° vertical, ±10°, ±20°, ±30° horizontal.
 *   Early reflections: the mean of five groups, each averaged first — floor (vertical −20, −30,
 *   −40°), ceiling (40, 50, 60°), front wall (horizontal 0, ±10, ±20, ±30°), side wall (±40…±80°),
 *   rear wall (the horizontal rear half, ±90…±170° and 180°: VituixCAD's, which the app is
 *   checked against; CTA-2034-A's text and some published spinoramas take 180° and ±90° only).
 *   Sound power: the 70 points plus on axis and 180° once more (72, each counted in its plane),
 *   weighted by CTA-2034-A's table of sound-power weights (`soundPowerWeight`), as VituixCAD and
 *   spinorama.org do.
 *   Predicted in-room: 0.12 · listening window + 0.44 · early reflections + 0.44 · sound power.
 *   Directivity index: listening window − sound power (and − early reflections).
 */
import { besselJ1 } from "./line.ts";

export type Plane = "hor" | "ver";
/** Key of one curve: `hor 30`, `ver -20` (0° and 180° are one curve each, under `hor`). */
export const polarKey = (plane: Plane, deg: number) => {
  const d = ((((Math.round(deg) + 180) % 360) + 360) % 360) - 180 || 0;
  return d === 0 || d === -180 ? `hor ${d === 0 ? 0 : 180}` : `${plane} ${d}`;
};

/** Every point of the CTA-2034 grid: 70 curves. */
export function polarGrid(): { plane: Plane; deg: number }[] {
  const out: { plane: Plane; deg: number }[] = [{ plane: "hor", deg: 0 }, { plane: "hor", deg: 180 }];
  for (const plane of ["hor", "ver"] as const) for (let d = 10; d <= 170; d += 10) out.push({ plane, deg: d }, { plane, deg: -d });
  return out;
}

/**
 * CTA-2034-A's sound-power weight for a point `deg` off the axis (0–180°, either plane), from the
 * standard's table. Each point counts in its plane, so on axis and 180° count twice (once in each
 * plane): 72 points, as VituixCAD and spinorama.org average them. Scaled so the 72 sum to 1.
 */
export function soundPowerWeight(deg: number): number {
  const a = Math.round(Math.min(180, Math.abs(deg)) / 10);
  return CTA_WEIGHTS[Math.min(a, 18 - a)]! / CTA_TOTAL;
}
const CTA_WEIGHTS = [0.000604486, 0.004730189, 0.008955027, 0.012387354, 0.014989611, 0.016868154, 0.018165696, 0.019007638, 0.019483021, 0.019571449];
/** The table's weights over the 72 points (on axis and 180° in both planes). */
const CTA_TOTAL = (() => {
  let s = 4 * CTA_WEIGHTS[0]!;
  for (let d = 10; d <= 170; d += 10) s += 4 * CTA_WEIGHTS[Math.min(d / 10, 18 - d / 10)]!;
  return s;
})();

export interface Spinorama {
  onAxis: number[];
  listeningWindow: number[];
  earlyReflections: number[];
  floor: number[];
  ceiling: number[];
  frontWall: number[];
  sideWall: number[];
  rearWall: number[];
  soundPower: number[];
  predictedInRoom: number[];
  /** Listening window − sound power, and − early reflections (dB). */
  soundPowerDI: number[];
  earlyReflectionsDI: number[];
}

/** The CTA-2034 set from curves keyed by polarKey (missing curves: an error naming them). */
export function spinorama(curves: Readonly<Record<string, readonly number[]>>): Spinorama {
  const get = (plane: Plane, deg: number) => {
    const c = curves[polarKey(plane, deg)];
    if (!c) throw new Error(`spinorama: no curve for ${polarKey(plane, deg)}`);
    return c;
  };
  const n = get("hor", 0).length;
  const p2 = (db: number) => 10 ** (db / 10);
  const avg = (pts: [Plane, number][], w?: (d: number) => number) => {
    const out = new Array<number>(n).fill(0);
    let sw = 0;
    for (const [pl, d] of pts) {
      const c = get(pl, d);
      const wt = w ? w(d) : 1;
      sw += wt;
      for (let k = 0; k < n; k++) out[k]! += wt * p2(c[k]!);
    }
    return out.map((x) => x / sw);
  };
  const dB = (x: number[]) => x.map((v) => 10 * Math.log10(v));
  const H = (...d: number[]) => d.map((x) => ["hor", x] as [Plane, number]);
  const V = (...d: number[]) => d.map((x) => ["ver", x] as [Plane, number]);
  const lw = avg([...H(0), ...V(10, -10), ...H(10, -10, 20, -20, 30, -30)]);
  const floor = avg(V(-20, -30, -40));
  const ceiling = avg(V(40, 50, 60));
  const front = avg(H(0, 10, -10, 20, -20, 30, -30));
  const side = avg(H(40, -40, 50, -50, 60, -60, 70, -70, 80, -80));
  // Rear: the horizontal rear half, ±90°…±170° and 180° (19 curves).
  const rear = avg(H(90, -90, 100, -100, 110, -110, 120, -120, 130, -130, 140, -140, 150, -150, 160, -160, 170, -170, 180));
  const er = floor.map((_, k) => (floor[k]! + ceiling[k]! + front[k]! + side[k]! + rear[k]!) / 5);
  // Sound power: the 70 curves, on axis and 180° once more (they belong to both planes).
  const sp = avg([...polarGrid().map((g) => [g.plane, g.deg] as [Plane, number]), ...V(0, 180)], soundPowerWeight);
  const pir = lw.map((_, k) => 0.12 * lw[k]! + 0.44 * er[k]! + 0.44 * sp[k]!);
  const LW = dB(lw);
  const ER = dB(er);
  const SP = dB(sp);
  return {
    onAxis: [...get("hor", 0)],
    listeningWindow: LW,
    earlyReflections: ER,
    floor: dB(floor),
    ceiling: dB(ceiling),
    frontWall: dB(front),
    sideWall: dB(side),
    rearWall: dB(rear),
    soundPower: SP,
    predictedInRoom: dB(pir),
    soundPowerDI: LW.map((v, k) => v - SP[k]!),
    earlyReflectionsDI: LW.map((v, k) => v - ER[k]!),
  };
}

/**
 * Plane and angle from a polar file's name. VituixCAD's naming (`woofer hor 30.frd`,
 * `woofer_ver_-20.txt`) gives both; otherwise any name ending in an angle (`_30`, ` -30deg`,
 * `30°`) gives the angle, and a word `horizontal`/`vertical` (or `hor`/`ver`, `h`/`v` before the
 * angle) the plane. Null where it can't tell — the import asks.
 */
export function polarFromName(fileName: string): { plane: Plane | null; deg: number | null } {
  const base = fileName.replace(/\.[a-z0-9]{2,4}$/i, "").trim();
  const vx = /(?:^|[\s_\-.])(hor|ver|h|v)[\s_]*(-?\d{1,3}(?:\.\d+)?)\s*(?:deg|°)?$/i.exec(base);
  if (vx) return { plane: vx[1]!.toLowerCase().startsWith("h") ? "hor" : "ver", deg: Number(vx[2]) };
  const tail = /(?:^|[\s_]|(?<=[a-z)]))(-?\d{1,3}(?:\.\d+)?)\s*(?:deg|°)?$/i.exec(base);
  const deg = tail ? Number(tail[1]) : null;
  const word = /(?:^|[^a-z])(horizontal|horiz|vertical|vert)(?![a-z])/i.exec(base);
  const plane: Plane | null = word ? (word[1]!.toLowerCase().startsWith("h") ? "hor" : "ver") : null;
  return { plane, deg: deg !== null && Math.abs(deg) <= 180 ? deg : null };
}

/** 2·J₁(x)/x. */
const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);
const pistonDb = (k: number, a: number, deg: number) => 20 * Math.log10(Math.abs(jinc(k * a * Math.sin((deg * Math.PI) / 180))) + 1e-12);

/**
 * The effective piston radius (m) per frequency that best fits a maker's off-axis curves
 * (`given`: angle and dB relative to on axis, |angle| < 90°), smoothed over neighbouring
 * frequencies. 0 where the curves show no beaming.
 */
export function fitPistonRadius(f: readonly number[], given: readonly { deg: number; db: readonly number[] }[], c = 343.2, maxRadius = 0.25): number[] {
  const raw = f.map((fq, k) => {
    const kk = (2 * Math.PI * fq) / c;
    const err = (a: number) => given.reduce((s, g) => s + (pistonDb(kk, a, g.deg) - g.db[k]!) ** 2, 0);
    // Scan, then refine around the best (the error has several minima past the first null).
    let best = 0;
    let bestE = err(0);
    const step = maxRadius / 200;
    for (let a = step; a <= maxRadius; a += step) {
      const e = err(a);
      if (e < bestE) {
        bestE = e;
        best = a;
      }
    }
    let lo = Math.max(0, best - step);
    let hi = best + step;
    for (let it = 0; it < 40; it++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (err(m1) < err(m2)) hi = m2;
      else lo = m1;
    }
    return (lo + hi) / 2;
  });
  return raw.map((_, k) => {
    const win = raw.slice(Math.max(0, k - 2), k + 3).sort((x, y) => x - y);
    return win[(win.length - 1) >> 1]!;
  });
}

/**
 * A maker's off-axis curves filled out to every angle in `want` (dB relative to on axis): given
 * angles exactly (either sign: a single-sided set is taken as symmetric), angles between two given
 * ones interpolated in sound pressure along the angle (VituixCAD's way: its exports match to 0.001 dB), the rest from the fitted piston.
 * Angles past 90° follow the piston at 90° (the cabinet model adds the rear).
 */
export function fillOffAxis(f: readonly number[], given: readonly { deg: number; db: readonly number[] }[], want: readonly number[], c = 343.2): Map<number, number[]> {
  const a = fitPistonRadius(f, given.filter((g) => Math.abs(g.deg) > 0 && Math.abs(g.deg) < 90), c);
  const out = new Map<number, number[]>();
  for (const d of want) {
    const exact = given.find((g) => g.deg === d) ?? given.find((g) => g.deg === -d);
    if (exact) {
      out.set(d, [...exact.db]);
      continue;
    }
    const nb = neighbours(given, d);
    if (nb) {
      const [lo, hi, w] = nb;
      out.set(d, lo.db.map((v, k) => 20 * Math.log10((1 - w) * 10 ** (v / 20) + w * 10 ** (hi.db[k]! / 20))));
      continue;
    }
    const t = Math.min(Math.abs(d), 90);
    out.set(d, f.map((fq, k) => pistonDb((2 * Math.PI * fq) / c, a[k]!, t)));
  }
  return out;
}

/**
 * The two given angles either side of d (on d's side; a one-sided set mirrored) and d's place
 * between them (0–1), or null when d is outside the given range.
 */
export function neighbours<T extends { deg: number }>(given: readonly T[], d: number): [T, T, number] | null {
  const sided = (g: T) => (given.some((x) => Math.sign(x.deg) === Math.sign(d) && x.deg !== 0) ? g.deg : Math.sign(d) * Math.abs(g.deg));
  const pts = given.map((g) => ({ g, at: sided(g) })).filter((p) => p.at === 0 || Math.sign(p.at) === Math.sign(d));
  let lo: { g: T; at: number } | null = null;
  let hi: { g: T; at: number } | null = null;
  for (const p of pts) {
    if (Math.abs(p.at) <= Math.abs(d) && (!lo || Math.abs(p.at) > Math.abs(lo.at))) lo = p;
    if (Math.abs(p.at) >= Math.abs(d) && (!hi || Math.abs(p.at) < Math.abs(hi.at))) hi = p;
  }
  if (!lo || !hi || lo.at === hi.at) return null;
  return [lo.g, hi.g, (Math.abs(d) - Math.abs(lo.at)) / (Math.abs(hi.at) - Math.abs(lo.at))];
}
