/**
 * Datasheet curve tracer: turns a chart image (a maker's frequency response or impedance plot)
 * into a curve and an .frd / .zma file. Pure functions on an RGBA pixel buffer: the app supplies
 * the pixels (an image, a PDF page) and the user's axis handles; nothing here touches the DOM.
 *
 * Traced curves carry no phase: the files get minimum phase (FRD from the magnitude, ZMA from
 * ln|Z|, since a driver's impedance is minimum phase), and their header says they're approximate.
 */
import { writeFrd, writeZma } from "./frd.ts";
import { thinCurve, type Curve, type CurveKind } from "./measured.ts";
import { minimumPhase } from "./minphase.ts";
import { abs, arg } from "./complex.ts";
import { driverImpedance, fitImpedance } from "./impedance.ts";

/** One chart axis: two pixel positions and the values the user gave them (any order). */
export interface Axis {
  p1: number;
  v1: number;
  p2: number;
  v2: number;
  /** Log scale (frequency, often impedance); values must then be positive. */
  log: boolean;
}

/** An RGBA pixel buffer, row by row (ImageData's layout). */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** The plot area in pixels (inclusive); tracing stays inside it. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type Rgb = readonly [number, number, number];

/** A traced point in pixels (x column, y sub-pixel). */
export type Point = readonly [number, number];

const lin = (a: Axis, v: number) => (a.log ? Math.log10(v) : v);
const unlin = (a: Axis, u: number) => (a.log ? 10 ** u : u);

/** The axis value at a pixel position. */
export function toValue(a: Axis, px: number): number {
  const u1 = lin(a, a.v1);
  const u2 = lin(a, a.v2);
  return unlin(a, u1 + ((px - a.p1) / (a.p2 - a.p1)) * (u2 - u1));
}

/** The pixel position of an axis value. */
export function toPixel(a: Axis, v: number): number {
  const u1 = lin(a, a.v1);
  const u2 = lin(a, a.v2);
  return a.p1 + ((lin(a, v) - u1) / (u2 - u1)) * (a.p2 - a.p1);
}

/** Why an axis can't be used, or null. */
export function axisProblem(a: Axis): string | null {
  if (![a.p1, a.p2, a.v1, a.v2].every(Number.isFinite)) return "Set both handles and their values";
  if (Math.abs(a.p2 - a.p1) < 10) return "Put the two handles further apart";
  if (a.v1 === a.v2) return "The two values must differ";
  if (a.log && !(a.v1 > 0 && a.v2 > 0)) return "A log axis needs values above zero";
  return null;
}

/** The colour of one pixel. */
export function colorAt(img: Pixels, x: number, y: number): Rgb {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!];
}

const MAX_DIST = Math.sqrt(3 * 255 * 255);

/** Colour distance, 0 (same) to 1 (black vs white). */
export function colorDistance(a: Rgb, b: Rgb): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / MAX_DIST;
}

/**
 * The curve's colour from a tap: of the pixels within `r` px, the one that stands out most from the
 * plot's background (a tap rarely lands exactly on a 1–2 px line). Null when nothing near stands out.
 */
export function pickColour(img: Pixels, x: number, y: number, background: Rgb, r = 5, min = 0.15): { rgb: Rgb; at: Point } | null {
  let best: { rgb: Rgb; at: Point; d: number } | null = null;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= img.width || py >= img.height || dx * dx + dy * dy > r * r) continue;
      const c = colorAt(img, px, py);
      // Further from the background wins; nearer the tap breaks a tie.
      const d = colorDistance(c, background) - 0.001 * Math.hypot(dx, dy);
      if (!best || d > best.d) best = { rgb: c, at: [px, py], d };
    }
  return best && best.d >= min ? { rgb: best.rgb, at: best.at } : null;
}

export interface TraceOptions {
  /** Colour match, 0–1 of the largest colour distance (default 0.12, the "12 %" field). */
  tol?: number;
  /** Where to start: a pixel on the curve (the user's tap). Default: the first column with one match. */
  seed?: Point;
  /** Largest jump between neighbouring columns, px (default 8 % of the box height). */
  maxJump?: number;
  /** Runs taller than this are lines crossing the plot (gridlines, axes, labels), px (default 25 % of the box height). */
  maxRun?: number;
  /** Empty columns in a row that end the trace, px (default 4 % of the box width). */
  maxGap?: number;
  /** The plot's background colour (default white): how much ink the curve's colour has. */
  background?: Rgb;
  /** Where two curves of the colour are both in reach, keep the heavier line (a datasheet's thick on-axis over its thin off-axis). */
  heavier?: boolean;
}

/**
 * Follows a curve of one colour across the plot, one point per pixel column: in each column the
 * runs of matching pixels are found and the one nearest the previous column's point is kept
 * (its middle, so anti-aliased lines land on their centre). Columns with no match nearby are
 * gaps, not guesses. Starts at the seed and works out both ways, so a tap on the curve picks it
 * out from others of the same colour.
 */
export function autoTrace(img: Pixels, rgb: Rgb, box: Box, opts: TraceOptions = {}): Point[] {
  const tol = opts.tol ?? 0.12;
  const x0 = Math.max(0, Math.ceil(Math.min(box.x0, box.x1)));
  const x1 = Math.min(img.width - 1, Math.floor(Math.max(box.x0, box.x1)));
  const y0 = Math.max(0, Math.ceil(Math.min(box.y0, box.y1)));
  const y1 = Math.min(img.height - 1, Math.floor(Math.max(box.y0, box.y1)));
  const h = y1 - y0 + 1;
  const maxJump = opts.maxJump ?? Math.max(3, 0.08 * h);
  const maxRun = opts.maxRun ?? Math.max(4, 0.25 * h);
  const maxGap = opts.maxGap ?? Math.max(8, 0.04 * (x1 - x0 + 1));
  const bg = opts.background ?? [255, 255, 255];
  const ink = colorDistance(rgb, bg);
  /** A pixel with clearly more ink than the curve's colour: the core of a darker or thicker line. */
  const darker = (x: number, y: number) => y >= 0 && y < img.height && colorDistance(colorAt(img, x, y), bg) > ink + tol;
  const runs = (x: number): number[] => {
    const out: number[] = [];
    let start = -1;
    for (let y = y0; y <= y1 + 1; y++) {
      const hit = y <= y1 && colorDistance(colorAt(img, x, y), rgb) <= tol;
      if (hit && start < 0) start = y;
      if (!hit && start >= 0) {
        // A run in the curve's colour that only edges a darker line (its anti-aliased fringe) isn't this curve.
        if (y - start <= maxRun && !darker(x, start - 1) && !darker(x, y)) out.push((start + y - 1) / 2);
        start = -1;
      }
    }
    return out;
  };
  const cols = new Map<number, number[]>();
  const runsAt = (x: number) => {
    let r = cols.get(x);
    if (!r) cols.set(x, (r = runs(x)));
    return r;
  };
  let sx: number;
  let sy: number | null = null;
  if (opts.seed) {
    sx = Math.min(x1, Math.max(x0, Math.round(opts.seed[0])));
    sy = opts.seed[1];
  } else {
    sx = x0;
    while (sx <= x1 && runsAt(sx).length !== 1) sx++;
    if (sx > x1) return [];
  }
  /** Ink round a point (5 × 3 px): how heavy the line there is. */
  const lineInk = (x: number, y: number) => {
    let n = 0;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const px = x + dx, py = Math.round(y) + dy;
        if (px >= 0 && px < img.width && py >= 0 && py < img.height) n += colorDistance(colorAt(img, px, py), bg);
      }
    return n;
  };
  const nearest = (r: number[], y: number) => r.reduce((b, v) => (Math.abs(v - y) < Math.abs(b - y) ? v : b), r[0]!);
  let first = NaN;
  if (sy === null) first = runsAt(sx)[0]!;
  else {
    // A tap can land between dashes or beside a thin line: look a few columns either side.
    for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6]) {
      const x = sx + d;
      if (x < x0 || x > x1) continue;
      const r = runsAt(x);
      const y = r.length ? nearest(r, sy) : NaN;
      if (Math.abs(y - sy) <= maxJump) {
        sx = x;
        first = y;
        break;
      }
    }
    if (!Number.isFinite(first)) return [];
  }
  const pts: Point[] = [[sx, first]];
  for (const dir of [-1, 1]) {
    // Predict from the last two points (the curve's slope), so a dashed curve or a crossing keeps its line.
    let last = first;
    let lastX = sx;
    let slope = 0;
    for (let x = sx + dir; x >= x0 && x <= x1; x += dir) {
      const missed = Math.abs(x - lastX) - 1;
      const want = last + slope * (x - lastX);
      const r = runsAt(x);
      let y = r.length ? nearest(r, want) : NaN;
      if (opts.heavier && r.length > 1) {
        const reach = r.filter((v) => Math.abs(v - want) <= maxJump);
        const best = reach.reduce((b, v) => (lineInk(x, v) > lineInk(x, b) ? v : b), y);
        if (Number.isFinite(y) && lineInk(x, best) > 1.4 * lineInk(x, y)) y = best;
      }
      // A run of empty columns longer than this ends the curve (its end, or a gap for Add points).
      if (missed > maxGap) break;
      // Each missed column widens the window a little (up to double), so a short gap (a label, a dash) can be jumped.
      if (Number.isFinite(y) && Math.abs(y - want) <= maxJump * (1 + 0.25 * Math.min(missed, 4))) {
        if (x !== sx + dir || missed === 0) slope = 0.5 * slope + 0.5 * ((y - last) / (x - lastX));
        pts.push([x, y]);
        last = y;
        lastX = x;
      }
    }
  }
  return pts.sort((a, b) => a[0] - b[0]);
}

/** Adds hand-placed points; a column that already has one takes the new one. */
export function addPoints(points: readonly Point[], added: readonly Point[]): Point[] {
  const byX = new Map<number, Point>();
  for (const p of points) byX.set(Math.round(p[0]), p);
  for (const p of added) byX.set(Math.round(p[0]), p);
  return [...byX.values()].sort((a, b) => a[0] - b[0]);
}

/** Removes the points within `r` px of (cx, cy): the Erase brush. */
export function erasePoints(points: readonly Point[], cx: number, cy: number, r: number): Point[] {
  return points.filter((p) => Math.hypot(p[0] - cx, p[1] - cy) > r);
}

/**
 * Traced pixels → a curve: mapped through the axes, sorted, averaged to `perOctave` bins over the
 * traced range only (nothing is drawn beyond the ends). Impedance points at or below 0 Ω are dropped.
 */
export function traceToCurve(points: readonly Point[], x: Axis, y: Axis, kind: CurveKind, perOctave = 48): Curve {
  const rows: [number, number][] = [];
  for (const [px, py] of points) {
    const f = toValue(x, px);
    const v = toValue(y, py);
    if (!(f > 0) || !Number.isFinite(v) || (kind === "impedance" && !(v > 0))) continue;
    rows.push([f, v]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  if (rows.length < 2) return { f: [], v: [] };
  const c: Curve = { f: rows.map((r) => r[0]), v: rows.map((r) => r[1]) };
  return thinCurve(c, perOctave, c.f[0]!, c.f[c.f.length - 1]!);
}

/** Holes wider than this in a traced curve are reported (octaves). */
const GAP_OCT = 1 / 6;

/** Frequency ranges with no traced points (wider than 1/6 octave), for the Check step. */
export function traceGaps(c: Curve): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < c.f.length; i++) if (Math.log2(c.f[i]! / c.f[i - 1]!) > GAP_OCT) out.push([c.f[i - 1]!, c.f[i]!]);
  return out;
}

/**
 * Phase (degrees) of a traced impedance. A driver's impedance is minimum phase, but a trace starts
 * and stops inside its interesting parts (the resonance at the bottom, the coil's rise at the
 * top), so a plain Hilbert transform guesses wrong past both ends. Instead the driver model
 * (Re, fs, Qms, Qes, Le + L2∥R2) is fitted to the magnitude: its own phase carries the ends, and
 * only what the model misses (the trace ÷ the model, nearly flat) goes through minimum phase.
 * Without a usable fit, minimum phase of |Z| alone.
 */
export function impedancePhase(c: Curve): number[] {
  const deg = (r: number) => (r * 180) / Math.PI;
  try {
    const fit = fitImpedance({ freq: c.f, mag: c.v, phase: null }, undefined, { inductance: "lr2" });
    const zf = c.f.map((f) => driverImpedance(fit, f));
    if (zf.every((z) => Number.isFinite(abs(z)) && abs(z) > 0)) {
      const resid = c.v.map((v, i) => 20 * Math.log10(v / abs(zf[i]!)));
      const mp = minimumPhase(c.f, resid, c.f);
      return c.f.map((_, i) => deg(arg(zf[i]!) + mp[i]!));
    }
  } catch {
    // fall through
  }
  return Array.from(minimumPhase(c.f, c.v.map((z) => 20 * Math.log10(z)), c.f), deg);
}

/** The .frd or .zma text of a traced curve, with minimum phase and a header saying where it came from. */
export function tracedFile(c: Curve, kind: CurveKind, source: string): string {
  if (c.f.length < 2) throw new Error("Nothing traced yet");
  const header = [
    `Traced from ${source} in Speaker Box Genius`,
    "Approximate: read off a chart image; phase is minimum phase",
    `${Math.round(c.f[0]!)} Hz to ${Math.round(c.f[c.f.length - 1]!)} Hz, nothing outside the traced range`,
  ];
  if (kind === "spl") {
    const ph = Array.from(minimumPhase(c.f, c.v, c.f), (r) => (r * 180) / Math.PI);
    return writeFrd({ f: c.f, v: c.v, phase: ph }, header);
  }
  return writeZma({ f: c.f, v: c.v, phase: impedancePhase(c) }, header);
}
