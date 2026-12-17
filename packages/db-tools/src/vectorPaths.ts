/**
 * Vector charts (#1099): most makers draw their datasheet charts as PDF paths, not as pictures.
 * Reading a curve's own path gives every point the maker drew, where following its pixels loses it
 * at a steep impedance peak, under a crossing curve or beside a curve of the same colour.
 *
 * `pageStrokes` lists the stroked polylines of a page in page pixels (pdf.js's operator list, so
 * it needs nothing the renderer doesn't); `vectorCurve` picks the polyline a chart recipe means.
 * A chart with no usable path (a pasted-in picture, a curve drawn as a filled shape) returns null
 * and the caller follows the pixels as before.
 */
import { readFileSync } from "node:fs";
import type { Point, Rgb } from "../../engine/src/trace.ts";

/** A stroked polyline on the page, in page pixels at the dpi asked for. */
export interface Stroke {
  pts: [number, number][];
  /** Line width in page pixels. */
  width: number;
  rgb: [number, number, number];
  dashed: boolean;
}

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** "#rrggbb", [r, g, b] (0–255) or anything else → rgb; null when it isn't a colour. */
function colourOf(args: unknown[]): [number, number, number] | null {
  const a = args[0];
  if (typeof a === "string" && /^#[0-9a-f]{6}$/i.test(a)) return [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  if (args.length >= 3 && args.slice(0, 3).every((v) => typeof v === "number")) return [args[0] as number, args[1] as number, args[2] as number];
  return null;
}

/** Points along a cubic Bézier, its start left out. */
function cubic(p0: [number, number], c1: [number, number], c2: [number, number], p1: [number, number], n = 12): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0], u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1]]);
  }
  return out;
}

interface PdfLib {
  OPS: Record<string, number>;
  getDocument(src: unknown): { promise: Promise<PdfDoc>; destroy(): Promise<void> };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}
interface PdfPage {
  getViewport(o: { scale: number }): { transform: number[] };
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
}

/** The stroked paths of one page as polylines. Paths that are only filled or clipped are left out. */
export async function pageStrokes(pdfPath: string, pageNo: number, dpi: number): Promise<Stroke[]> {
  const lib = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfLib;
  const task = lib.getDocument({ data: new Uint8Array(readFileSync(pdfPath)), verbosity: 0 });
  const doc = await task.promise;
  try {
    if (pageNo > doc.numPages) return [];
    const page = await doc.getPage(pageNo);
    const ops = await page.getOperatorList();
    return strokesOf(ops, page.getViewport({ scale: dpi / 72 }).transform as M, lib.OPS);
  } finally {
    await task.destroy();
  }
}

/** The strokes in an operator list (apart from `pageStrokes` so tests can feed it one). */
export function strokesOf(ops: { fnArray: number[]; argsArray: unknown[][] }, viewport: M, OPS: Record<string, number>): Stroke[] {
  interface State {
    ctm: M;
    width: number;
    rgb: [number, number, number];
    dashed: boolean;
  }
  let s: State = { ctm: viewport, width: 1, rgb: [0, 0, 0], dashed: false };
  const stack: State[] = [];
  const out: Stroke[] = [];
  const strokeOps = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]!, args = (ops.argsArray[i] ?? []) as unknown[];
    if (fn === OPS.save) stack.push({ ...s });
    else if (fn === OPS.restore) s = stack.pop() ?? s;
    else if (fn === OPS.transform) s.ctm = mul(s.ctm, args as unknown as M);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push({ ...s });
      if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) s.ctm = mul(s.ctm, Array.from(args[0] as ArrayLike<number>) as M);
    } else if (fn === OPS.paintFormXObjectEnd) s = stack.pop() ?? s;
    else if (fn === OPS.setLineWidth) s.width = Number(args[0]) || 0;
    else if (fn === OPS.setDash) s.dashed = Array.isArray(args[0]) ? args[0].length > 0 : ArrayBuffer.isView(args[0]) && (args[0] as unknown as ArrayLike<number>).length > 0;
    else if (fn === OPS.setStrokeRGBColor || fn === OPS.setStrokeColor) s.rgb = colourOf(args) ?? s.rgb;
    else if (fn === OPS.setGState) {
      for (const pair of (args[0] as [string, unknown][] | undefined) ?? []) {
        if (pair[0] === "LW") s.width = Number(pair[1]) || 0;
        else if (pair[0] === "D") s.dashed = Array.isArray(pair[1]) && Array.isArray(pair[1][0]) && pair[1][0].length > 0;
      }
    } else if (fn === OPS.constructPath && strokeOps.has(args[0] as number)) {
      const data = (args[1] as (ArrayLike<number> | null)[] | undefined)?.[0];
      if (!data) continue;
      const scale = Math.sqrt(Math.abs(s.ctm[0] * s.ctm[3] - s.ctm[1] * s.ctm[2]));
      // A zero width is the thinnest line a device draws (PDF 8.4.3.2).
      const width = Math.max(s.width * scale, 0.1);
      let cur: [number, number][] = [];
      let start: [number, number] | null = null;
      let at: [number, number] = [0, 0];
      const flush = () => {
        if (cur.length >= 2) out.push({ pts: cur, width, rgb: s.rgb, dashed: s.dashed });
        cur = [];
      };
      for (let k = 0; k < data.length; ) {
        const op = data[k++]!;
        if (op === 0) {
          flush();
          at = [data[k]!, data[k + 1]!];
          k += 2;
          start = at;
          cur = [apply(s.ctm, at[0], at[1])];
        } else if (op === 1) {
          at = [data[k]!, data[k + 1]!];
          k += 2;
          cur.push(apply(s.ctm, at[0], at[1]));
        } else if (op === 2) {
          const c1: [number, number] = [data[k]!, data[k + 1]!], c2: [number, number] = [data[k + 2]!, data[k + 3]!], p1: [number, number] = [data[k + 4]!, data[k + 5]!];
          k += 6;
          for (const p of cubic(at, c1, c2, p1)) cur.push(apply(s.ctm, p[0], p[1]));
          at = p1;
        } else if (op === 3) {
          const c: [number, number] = [data[k]!, data[k + 1]!], p1: [number, number] = [data[k + 2]!, data[k + 3]!];
          k += 4;
          // A quadratic as the cubic with the same shape.
          const c1: [number, number] = [at[0] + (2 / 3) * (c[0] - at[0]), at[1] + (2 / 3) * (c[1] - at[1])];
          const c2: [number, number] = [p1[0] + (2 / 3) * (c[0] - p1[0]), p1[1] + (2 / 3) * (c[1] - p1[1])];
          for (const p of cubic(at, c1, c2, p1)) cur.push(apply(s.ctm, p[0], p[1]));
          at = p1;
        } else if (op === 4) {
          if (start) cur.push(apply(s.ctm, start[0], start[1]));
        } else break;
      }
      if ((args[0] === OPS.closeStroke || args[0] === OPS.closeFillStroke || args[0] === OPS.closeEOFillStroke) && start) cur.push(apply(s.ctm, start[0], start[1]));
      flush();
    }
  }
  return out;
}

const sameStyle = (a: Stroke, b: Stroke) => a.dashed === b.dashed && Math.abs(a.width - b.width) <= 0.15 * Math.max(a.width, b.width) && Math.hypot(a.rgb[0] - b.rgb[0], a.rgb[1] - b.rgb[1], a.rgb[2] - b.rgb[2]) < 12;

/**
 * Joins strokes that continue each other (same style, an end of one on an end of the other): a
 * curve drawn as hundreds of two-point paths becomes one polyline again. Exact joins first, then
 * ends up to `tol` px apart (some PDF writers leave a hair between a curve's pieces); of several
 * ends in reach the nearest wins, so a curve crossing another keeps to itself.
 */
export function chain(strokes: readonly Stroke[], tol = 1.2): Stroke[] {
  return join(join(strokes, 0.05), tol);
}

/**
 * Which way along x a polyline is going where it ends (`atEnd`) or, read backwards, where it starts:
 * +1 rightwards, −1 leftwards, 0 straight up or down.
 */
function heading(pts: readonly [number, number][], atEnd: boolean): number {
  const n = pts.length;
  for (let k = 1; k < Math.min(n, 6); k++) {
    const dx = atEnd ? pts[n - 1]![0] - pts[n - 1 - k]![0] : pts[0]![0] - pts[k]![0];
    if (Math.abs(dx) > 0.2) return Math.sign(dx);
  }
  return 0;
}

function join(strokes: readonly Stroke[], tol: number): Stroke[] {
  const cell = Math.max(tol, 0.05);
  const key = (p: [number, number]) => `${Math.round(p[0] / cell)},${Math.round(p[1] / cell)}`;
  const near = (p: [number, number]) => {
    const kx = Math.round(p[0] / cell), ky = Math.round(p[1] / cell);
    const out: string[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(`${kx + dx},${ky + dy}`);
    return out;
  };
  const live = strokes.map((s) => ({ ...s, pts: [...s.pts] }) as Stroke | null);
  const ends = new Map<string, Set<number>>();
  const add = (i: number) => {
    const s = live[i]!;
    for (const p of [s.pts[0]!, s.pts[s.pts.length - 1]!]) {
      const k = key(p);
      if (!ends.has(k)) ends.set(k, new Set());
      ends.get(k)!.add(i);
    }
  };
  const drop = (i: number) => {
    const s = live[i]!;
    for (const p of [s.pts[0]!, s.pts[s.pts.length - 1]!]) ends.get(key(p))?.delete(i);
  };
  live.forEach((_, i) => add(i));
  for (let i = 0; i < live.length; i++) {
    let grown = true;
    while (grown && live[i]) {
      grown = false;
      const a = live[i]!;
      for (const atEnd of [true, false]) {
        const p = atEnd ? a.pts[a.pts.length - 1]! : a.pts[0]!;
        let hit = -1;
        let rev = false;
        let bd = tol;
        for (const k of near(p)) {
          for (const j of ends.get(k) ?? []) {
            if (j === i || !live[j] || !sameStyle(a, live[j]!)) continue;
            const b = live[j]!;
            const d0 = Math.hypot(b.pts[0]![0] - p[0], b.pts[0]![1] - p[1]), d1 = Math.hypot(b.pts[b.pts.length - 1]![0] - p[0], b.pts[b.pts.length - 1]![1] - p[1]);
            if (Math.min(d0, d1) > bd) continue;
            // Joining at a's end wants b to start there; at a's start, b to end there.
            const r = atEnd ? d1 < d0 : d0 < d1;
            // A chart's curve runs one way along the frequency axis: two curves that start on the same
            // point (off-axis curves leaving the on-axis one) are not one curve doubling back.
            const bp = r ? [...b.pts].reverse() : b.pts;
            const da = atEnd ? heading(a.pts, true) : -heading(a.pts, false);
            const db = atEnd ? -heading(bp, false) : heading(bp, true);
            if (da * db < 0) continue;
            bd = Math.min(d0, d1);
            hit = j;
            rev = r;
          }
        }
        if (hit < 0) continue;
        const b = live[hit]!;
        drop(i);
        drop(hit);
        const bp = rev ? [...b.pts].reverse() : b.pts;
        a.pts = atEnd ? [...a.pts, ...bp] : [...bp, ...a.pts];
        live[hit] = null;
        add(i);
        grown = true;
        break;
      }
    }
  }
  return live.filter((s): s is Stroke => !!s);
}

export interface VectorPick {
  box: [number, number, number, number];
  rgb: Rgb;
  /** A pixel on (or near) the curve, when others share its colour. */
  seed?: [number, number];
  /** Keep to the heaviest line of the colour. */
  heavier?: boolean;
  /** Colour distance allowed (0–255 per channel, Euclidean); default 60. */
  maxColour?: number;
}

const extent = (s: Stroke) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of s.pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, x1, y0, y1 };
};

/** The curve's height (page px) at a page x, by its nearest segment; NaN outside its span. */
function yAt(s: Stroke, x: number): number {
  let best = NaN;
  for (let i = 1; i < s.pts.length; i++) {
    const [ax, ay] = s.pts[i - 1]!, [bx, by] = s.pts[i]!;
    if ((ax <= x && x <= bx) || (bx <= x && x <= ax)) {
      const t = bx === ax ? 0 : (x - ax) / (bx - ax);
      const y = ay + t * (by - ay);
      if (!Number.isFinite(best)) best = y;
    }
  }
  return best;
}

/** A polyline with the points that don't bend it (within `eps` px) left out (Douglas–Peucker). */
function simplify(pts: readonly [number, number][], eps = 0.75): [number, number][] {
  if (pts.length <= 2) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: [number, number][] = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = pts[a]!, [bx, by] = pts[b]!;
    const len = Math.hypot(bx - ax, by - ay);
    let far = -1, fd = eps;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i]!;
      const d = len < 1e-9 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len;
      if (d > fd) (fd = d), (far = i);
    }
    if (far > 0) (keep[far] = 1), todo.push([a, far], [far, b]);
  }
  return pts.filter((_, i) => keep[i]);
}

/** Gridlines, ticks, the frame and legend boxes: every stretch runs straight along an axis. */
function alongAxes(pts: readonly [number, number][]): boolean {
  const s = simplify(pts);
  return s.every(([x, y], i) => i === 0 || Math.abs(x - s[i - 1]![0]) < 0.75 || Math.abs(y - s[i - 1]![1]) < 0.75);
}

/**
 * The chart's curves among a page's strokes: chained polylines of the colour that lie in the plot
 * box, are not gridlines or the frame (straight along an axis) and span a real part of the chart.
 */
export function curvesIn(strokes: readonly Stroke[], pick: Pick<VectorPick, "box" | "rgb" | "maxColour">): Stroke[] {
  const [bx0, by0, bx1, by1] = pick.box;
  const w = bx1 - bx0;
  const pad = 4;
  const inBox = ([x, y]: [number, number]) => x >= bx0 - pad && x <= bx1 + pad && y >= by0 - pad && y <= by1 + pad;
  // A curve can run on outside the plot (the PDF clips it there): pieces that touch the box count, and the part inside is what's read.
  const touching = strokes.filter((s) => {
    if (s.dashed) return false;
    if (Math.hypot(s.rgb[0] - pick.rgb[0], s.rgb[1] - pick.rgb[1], s.rgb[2] - pick.rgb[2]) > (pick.maxColour ?? 60)) return false;
    return s.pts.some(inBox);
  });
  return chain(touching).filter((s) => {
    if (alongAxes(s.pts)) return false;
    const inside = s.pts.filter(inBox);
    if (inside.length < 8 || inside.length < 0.5 * s.pts.length) return false;
    let x0 = Infinity, x1 = -Infinity;
    for (const [x] of inside) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x));
    return x1 - x0 >= 0.12 * w;
  });
}

/**
 * The polyline a chart recipe means, as traced points (page px, about two a pixel along x), or
 * null when the chart has no such path. With a seed: the curve nearest to it at the seed's x.
 * Without: the widest curve of the colour (`heavier`: among the heaviest lines only). Pieces of the
 * same style that carry on where the chosen one stops (a curve clipped at the chart's edge and
 * drawn in parts) are added.
 */
export function vectorCurve(strokes: readonly Stroke[], pick: VectorPick): Point[] | null {
  let cands = curvesIn(strokes, pick);
  if (!cands.length) return null;
  if (pick.heavier) {
    const top = Math.max(...cands.map((s) => s.width));
    cands = cands.filter((s) => s.width >= 0.8 * top);
  }
  let best: Stroke | null = null;
  if (pick.seed) {
    const [sx, sy] = pick.seed;
    let bd = Infinity;
    for (const s of cands) {
      const y = yAt(s, sx);
      if (!Number.isFinite(y)) continue;
      const d = Math.abs(y - sy);
      if (d < bd) (bd = d), (best = s);
    }
    // A seed is a guess at the level (the stated sensitivity, a little above Re): the curve must pass within reach of it.
    if (best && bd > 0.2 * (pick.box[3] - pick.box[1])) best = null;
  } else {
    best = cands.reduce((a, b) => (extent(b).x1 - extent(b).x0 > extent(a).x1 - extent(a).x0 ? b : a));
  }
  if (!best) return null;
  const chosen = [best];
  const e = extent(best);
  let lo = e.x0, hi = e.x1;
  for (const s of cands) {
    if (s === best || !sameStyle(s, best)) continue;
    const se = extent(s);
    // Carries on past an end, with no overlap to speak of.
    if (se.x0 >= hi - 1 && se.x0 - hi < 6) (chosen.push(s), (hi = se.x1));
    else if (se.x1 <= lo + 1 && lo - se.x1 < 6) (chosen.push(s), (lo = se.x0));
  }
  const out: Point[] = [];
  for (const s of chosen) {
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, ay] = s.pts[i - 1]!, [bx, by] = s.pts[i]!;
      const n = Math.max(1, Math.ceil(Math.abs(bx - ax) * 2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const t = k / n;
        const x = ax + t * (bx - ax), y = ay + t * (by - ay);
        if (x >= pick.box[0] - 1 && x <= pick.box[2] + 1 && y >= pick.box[1] - 1 && y <= pick.box[3] + 1) out.push([x, y]);
      }
    }
  }
  return out.length >= 20 ? out : null;
}

/** A chart's plot area found from its drawn grid: the frame and where its gridlines sit (page px). */
export interface VectorChart {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  h: number[];
  v: number[];
}

/**
 * The charts on a page, from the straight lines of their grids: horizontal lines that share their
 * two ends (the plot's width) with vertical lines that span the same height make a plot area. Exact
 * where the pixel finder guesses (heavier decade lines no longer split a chart in two).
 */
export function vectorCharts(strokes: readonly Stroke[], minSize = 120): VectorChart[] {
  const hs: { y: number; a: number; b: number }[] = [];
  const vs: { x: number; a: number; b: number }[] = [];
  for (const s of strokes) {
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, ay] = s.pts[i - 1]!, [bx, by] = s.pts[i]!;
      if (Math.abs(ay - by) < 0.5 && Math.abs(ax - bx) >= minSize) hs.push({ y: (ay + by) / 2, a: Math.min(ax, bx), b: Math.max(ax, bx) });
      else if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) >= minSize) vs.push({ x: (ax + bx) / 2, a: Math.min(ay, by), b: Math.max(ay, by) });
    }
  }
  const out: VectorChart[] = [];
  const used = new Set<number>();
  hs.sort((p, q) => p.a - q.a || p.y - q.y);
  for (let i = 0; i < hs.length; i++) {
    if (used.has(i)) continue;
    const g = hs.map((h, j) => ({ h, j })).filter(({ h, j }) => !used.has(j) && Math.abs(h.a - hs[i]!.a) < 2.5 && Math.abs(h.b - hs[i]!.b) < 2.5);
    if (g.length < 3) continue;
    const x0 = hs[i]!.a, x1 = hs[i]!.b;
    // Lines of the same width stacked on the page can be two charts: split where no vertical line bridges the gap.
    const ys = [...new Set(g.map(({ h }) => Math.round(h.y * 2) / 2))].sort((p, q) => p - q);
    const cols = vs.filter((v) => v.x >= x0 - 2.5 && v.x <= x1 + 2.5);
    let start = 0;
    for (let k = 1; k <= ys.length; k++) {
      const bridged = k < ys.length && cols.some((v) => v.a <= ys[k - 1]! + 2.5 && v.b >= ys[k]! - 2.5);
      if (bridged) continue;
      const part = ys.slice(start, k);
      start = k;
      if (part.length < 3) continue;
      const y0 = part[0]!, y1 = part[part.length - 1]!;
      if (y1 - y0 < minSize * 0.6) continue;
      const v = [...new Set(cols.filter((c) => c.a <= y0 + 2.5 && c.b >= y1 - 2.5).map((c) => Math.round(c.x * 2) / 2))].sort((p, q) => p - q);
      if (v.length < 3) continue;
      out.push({ x0, x1, y0, y1, h: part, v });
    }
    for (const { j } of g) used.add(j);
  }
  return out.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
}
