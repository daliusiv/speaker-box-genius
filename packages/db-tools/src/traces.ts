/**
 * Datasheet curves (#1085): trace each driver's response, impedance and off-axis charts from the
 * maker's datasheet and store them in the driver's `traced` field.
 *
 * A recipe per brand (packages/db-tools/traces/<brand>.json, written by a Claude session that looked
 * at the pages) says where each chart sits on the rendered page: the plot box, two axis handles
 * per axis and the curve's colour. Brands reuse one layout, so recipes name a template and override
 * only what differs. This script renders the page (pdftoppm), runs the app's own tracer on it, packs
 * the curves and keeps only those that pass the quality gate (tracedChecks.ts).
 *
 *   node … traces.ts --brand sb-acoustics --sheets <dir> [--only <id>] [--dry-run]
 *
 * Stored curves go through the same gate on every `pnpm validate:db` (load.ts), so CI catches a
 * hand edit or a stricter gate.
 *
 * <dir> holds the datasheets as <brand>__<id>.pdf (what the fetch workflow writes), or the chart
 * as the maker's picture (.jpg / .png) for makers that publish no PDF.
 * A retrace that changes a driver's curves moves the old ones to `traced.previous`, so saved designs
 * and links made with them still open with the same curves.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoTrace, colorDistance, traceToCurve, type Axis, type Box, type Pixels, type Point, type Rgb } from "../../engine/src/trace.ts";
import { packCurve, unpackCurve } from "../../engine/src/curveCodec.ts";
import type { Curve, CurveKind } from "../../engine/src/measured.ts";
import type { Driver, MeasuredOnKind, TraceRef, TracedCurves } from "../../schema/src/index.ts";
import { loadDatabase, REPO_ROOT } from "./load.ts";
import { openPdf, rasterPage, sheetPath } from "./traces-propose.ts";

export { rasterPage };
import { checkImpedance, checkOffAxis, checkResponse, checkTraced, holes, twinAngles, twinMessage } from "./tracedChecks.ts";
import { tracedHash } from "./tracedHash.ts";
import { pageStrokes, vectorCurve, type Stroke } from "./vectorPaths.ts";

/** One chart on the page, in pixels at the recipe's dpi. */
export interface ChartRecipe {
  box: [number, number, number, number];
  x: Axis;
  y: Axis;
  rgb: Rgb;
  /** Colour match (0–1), default the tracer's 0.12. */
  tol?: number;
  /** A pixel on the curve, when other curves share its colour. */
  seed?: [number, number];
  /** Where a thinner curve of the same colour is in reach, keep to the heavier line. */
  heavier?: boolean;
  /** This chart's own say on taking the gridlines out (over the driver's `eraseGrid`). */
  eraseGrid?: boolean;
  /**
   * The response is the upper of the curves drawn in its colour (Celestion draws the on-axis and an
   * off-axis response in one red): where the trace took the lower branch, it is lifted to the upper.
   */
  upper?: boolean;
}

export interface DriverRecipe {
  template?: string;
  url?: string;
  page?: number;
  dpi?: number;
  retrieved?: string;
  measured_on?: MeasuredOnKind;
  ref?: TraceRef;
  /** The sensitivity the datasheet states at `ref` (dB). */
  sensitivity_db?: number;
  /** The charts are pasted-in images: trace them at their own resolution with the gridlines taken out. */
  raster?: boolean;
  /** Take the gridlines out before tracing (default for raster charts; false keeps them when a long flat curve would read as one, B&C). */
  eraseGrid?: boolean;
  spl?: Partial<ChartRecipe> | null;
  impedance?: Partial<ChartRecipe> | null;
  /** Off-axis curves; each inherits the spl chart's box and axes. */
  off?: (Partial<ChartRecipe> & { deg: number; plane: "hor" | "ver" })[] | null;
  /** Why this driver isn't traced (no charts, a chart the tracer can't follow…). */
  skip?: string;
}

export interface RecipeFile {
  /** Where the datasheets came from and when they were read, for the report. */
  source: string;
  templates: Record<string, DriverRecipe>;
  drivers: Record<string, DriverRecipe>;
}

const merge = <T extends object>(a: Partial<T> | null | undefined, b: Partial<T> | null | undefined): Partial<T> | null =>
  b === null ? null : a || b ? { ...(a ?? {}), ...(b ?? {}) } : null;

/** A driver's recipe with its template filled in. */
export function resolveRecipe(file: RecipeFile, id: string): DriverRecipe {
  const own = file.drivers[id]!;
  const t = own.template ? file.templates[own.template] : undefined;
  if (own.template && !t) throw new Error(`${id}: no template "${own.template}"`);
  const base = t ?? {};
  const spl = merge<ChartRecipe>(base.spl, own.spl);
  return {
    ...base,
    ...own,
    spl,
    impedance: merge<ChartRecipe>(base.impedance, own.impedance),
    off: own.off === null ? null : (own.off ?? base.off ?? null)?.map((o) => ({ ...(spl ?? {}), ...o })) ?? null,
  };
}

/** A PPM (P6) image → RGBA pixels. */
export function parsePpm(buf: Buffer): Pixels {
  let pos = 0;
  const token = () => {
    while (pos < buf.length) {
      const c = buf[pos]!;
      if (c === 0x23) while (pos < buf.length && buf[pos] !== 0x0a) pos++;
      else if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) pos++;
      else break;
    }
    const start = pos;
    while (pos < buf.length && ![0x20, 0x0a, 0x0d, 0x09].includes(buf[pos]!)) pos++;
    return buf.toString("ascii", start, pos);
  };
  if (token() !== "P6") throw new Error("not a P6 PPM");
  const width = Number(token());
  const height = Number(token());
  const max = Number(token());
  pos++;
  if (max !== 255) throw new Error("PPM must be 8-bit");
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = pos; i < width * height; i++, j += 3) {
    data[i * 4] = buf[j]!;
    data[i * 4 + 1] = buf[j + 1]!;
    data[i * 4 + 2] = buf[j + 2]!;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

/** One PDF page rendered at `dpi`: pdf.js (npm only, so it runs on the CI runners), or pdftoppm when SBG_PDFTOPPM=1. */
export async function renderPage(pdf: string, page: number, dpi: number): Promise<Pixels> {
  if (process.env.SBG_PDFTOPPM !== "1") return (await openPdf(pdf)).render(page, dpi);
  const dir = mkdtempSync(join(tmpdir(), "sbg-trace-"));
  try {
    execFileSync("pdftoppm", ["-r", String(dpi), "-f", String(page), "-l", String(page), "-singlefile", pdf, join(dir, "p")]);
    return parsePpm(readFileSync(join(dir, "p.ppm")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The colour tolerance of the second try at a curve the tracer's default (0.12) found almost nothing of. */
const PALE_TOL = 0.3;
/** The same for a saturated colour, whose half-covered pixels are 0.41 from it. */
const HALF_ROW_TOL = 0.42;

const boxOf = (b: [number, number, number, number]): Box => ({ x0: b[0], y0: b[1], x1: b[2], y1: b[3] });

/** A copy with the chart's gridlines (rows and columns mostly darker than the paper) whited out, so a black curve can be followed. */
export function withoutGrid(img: Pixels, b: [number, number, number, number]): Pixels {
  const data = new Uint8ClampedArray(img.data);
  const [x0, y0, x1, y1] = b.map(Math.round) as [number, number, number, number];
  const dark = (x: number, y: number) => img.data[(y * img.width + x) * 4]! < 215;
  for (let y = y0; y <= y1; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) n += dark(x, y) ? 1 : 0;
    if (n / (x1 - x0 + 1) > 0.5) for (let x = x0; x <= x1; x++) data.fill(255, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
  }
  for (let x = x0; x <= x1; x++) {
    let n = 0;
    for (let y = y0; y <= y1; y++) n += dark(x, y) ? 1 : 0;
    if (n / (y1 - y0 + 1) > 0.5) for (let y = y0; y <= y1; y++) data.fill(255, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
  }
  return { width: img.width, height: img.height, data };
}

/**
 * One chart traced and packed, or why it couldn't be. A curve the PDF draws as a path is read from
 * the path itself (`strokes`, vectorPaths.ts): every point the maker drew, also up a steep
 * impedance peak or under a crossing curve. Pasted-in pictures, and charts with no such path, are
 * followed pixel by pixel as before.
 */
export function traceChart(
  img: Pixels,
  r: Partial<ChartRecipe>,
  kind: CurveKind,
  raster = false,
  strokes?: readonly Stroke[],
  /** `avoid`: the same-colour impedance curve's pixels, for an `upper` response. `cutX`: read no further right than this page x. */
  opts: { avoid?: readonly Point[]; cutX?: number } = {},
): { curve: Curve; exact?: boolean; cutX?: number } | { error: string } {
  if (!r.box || !r.x || !r.y || !r.rgb) return { error: "recipe needs box, x, y and rgb" };
  if (strokes && !raster) {
    const vp = vectorCurve(strokes, { box: r.box, rgb: r.rgb, seed: r.seed, heavier: r.heavier });
    if (vp) {
      const vc = traceToCurve(vp, r.x, r.y, kind);
      if (vc.f.length >= 10) return { curve: vc, exact: true };
    }
  }
  let pts = tracePixels(img, r as ChartRecipe, kind, raster);
  let cutX = opts.cutX;
  if (r.upper && kind === "spl") {
    // Where the response comes down onto the impedance curve drawn in its colour, the two can't be told
    // apart any more: both are read up to there and no further.
    cutX = meetsAt(pts, opts.avoid ?? [], r.seed?.[0] ?? (r.box[0] + r.box[2]) / 2);
    pts = liftToUpper(raster ? withoutGrid(img, r.box) : img, pts, r.rgb, r.box, r.tol ?? PALE_TOL, opts.avoid);
  }
  if (cutX !== undefined) pts = pts.filter((p) => p[0] < cutX!);
  if (pts.length < 20) return { error: `only ${pts.length} points traced` };
  const c = kind === "spl" ? trimGridEnds(traceToCurve(pts, r.x, r.y, kind)) : traceToCurve(pts, r.x, r.y, kind);
  if (c.f.length < 10) return { error: "too few points after mapping the axes" };
  return { curve: c, ...(cutX !== undefined ? { cutX } : {}) };
}

/**
 * The page x where a traced curve first runs onto another one (`other`'s pixels) right of `from`,
 * a few pixels before they meet; undefined when they stay apart. Past the end of `other`, a curve
 * that was within reach of its last point is taken to have met it there.
 */
export function meetsAt(pts: readonly Point[], other: readonly Point[], from: number): number | undefined {
  if (!other.length) return undefined;
  const at = new Map<number, number[]>();
  let last: Point = other[0]!;
  for (const [x, y] of other) {
    const k = Math.round(x);
    if (!at.has(k)) at.set(k, []);
    at.get(k)!.push(y);
    if (x > last[0]) last = [x, y];
  }
  const right = pts.filter((p) => p[0] > from).sort((a, b) => a[0] - b[0]);
  let run = 0;
  for (const [x, y] of right) {
    const near = (at.get(Math.round(x)) ?? []).some((oy) => Math.abs(oy - y) <= 3) || (x > last[0] && x - last[0] <= 12 && Math.abs(y - last[1]) <= 8);
    run = near ? run + 1 : 0;
    if (run >= 3) return x - 6;
  }
  return undefined;
}

/** A chart's curve followed pixel by pixel (page px). */
export function tracePixels(img: Pixels, r: ChartRecipe, kind: CurveKind, raster = false): Point[] {
  const from = raster ? withoutGrid(img, r.box) : img;
  let pts = autoTrace(from, r.rgb, boxOf(r.box), { tol: r.tol, seed: r.seed, heavier: r.heavier });
  // A curve pasted in as a picture is paler than its nominal colour (anti-aliased, compressed): when the
  // tracer's own tolerance finds next to nothing of it, one wider try. The gate still decides what is kept.
  const reach = (p: readonly (readonly [number, number])[]) => (p.length ? Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])) : 0);
  // Also when an impedance trace gave out part-way along the chart (a thin line fading beside a gridline; an
  // impedance curve spans its chart, a response needn't): the try that gets further stands.
  const short = () => kind === "impedance" && reach(pts) < 0.8 * (r.box[2] - r.box[0]);
  const wider = (tol: number) => {
    const wide = autoTrace(from, r.rgb, boxOf(r.box), { tol, seed: r.seed, heavier: r.heavier });
    if (wide.length >= 20 && reach(wide) > reach(pts) * 1.1) pts = wide;
  };
  if (r.tol === undefined && (pts.length < 20 || short())) {
    wider(PALE_TOL);
    // A coloured line lying between two pixel rows is half paper in each (blue comes out as 127, 127, 255):
    // an impedance still short of its chart gets that reach, but never as far as the nearest grey, or a
    // dark blue line's try runs along the gridlines.
    const mean = (r.rgb[0] + r.rgb[1] + r.rgb[2]) / 3;
    const tol = Math.min(HALF_ROW_TOL, 0.9 * colorDistance(r.rgb, [mean, mean, mean]));
    if (short() && tol > PALE_TOL) wider(tol);
  }
  return pts;
}

/**
 * A traced response moved up onto the upper curve of its colour wherever one runs above it: for
 * each column the trace covers, the topmost run of the colour in the plot box, when that lies above
 * the traced point. Only where the trace has a point, so a column the response doesn't reach isn't
 * filled from another curve below it.
 */
export function liftToUpper(img: Pixels, pts: readonly Point[], rgb: Rgb, box: [number, number, number, number], tol: number, avoid: readonly Point[] = []): Point[] {
  // The impedance curve shares the colour and, past the response's roll-off, runs above it: never lifted onto.
  const other = new Map<number, number[]>();
  for (const [ax, ay] of avoid) {
    const k = Math.round(ax);
    if (!other.has(k)) other.set(k, []);
    other.get(k)!.push(ay);
  }
  const onOther = (x: number, y0: number, y1: number) => [x - 1, x, x + 1].some((k) => (other.get(k) ?? []).some((ay) => ay >= y0 - 3 && ay <= y1 + 3));
  const is = (x: number, y: number) => {
    const i = (y * img.width + x) * 4;
    return colorDistance([img.data[i]!, img.data[i + 1]!, img.data[i + 2]!], rgb) <= tol;
  };
  const lifted = pts.map(([px, py]) => {
    const x = Math.round(px);
    if (x < 0 || x >= img.width) return { p: [px, py] as Point, up: 0 };
    for (let y = Math.max(0, Math.round(box[1])); y < py - 1.5 && y < img.height; y++) {
      if (!is(x, y)) continue;
      let e = y;
      while (e + 1 < img.height && is(x, e + 1)) e++;
      if (onOther(x, y, e)) {
        y = e;
        continue;
      }
      // The run's middle; a run reaching down to the traced point is the traced line itself (a steep stretch).
      return e >= py - 1.5 ? { p: [px, py] as Point, up: 0 } : { p: [px, (y + e) / 2] as Point, up: py - (y + e) / 2 };
    }
    return { p: [px, py] as Point, up: 0 };
  });
  // Where a gridline crosses, the upper curve's pixels take the gridline's shade and aren't found: a
  // point left below while its neighbours were lifted well clear of it is on the lower branch, not on the curve.
  const byX = [...lifted].sort((a, b) => a.p[0] - b.p[0]);
  return byX
    .filter((q, i) => {
      if (q.up > 0) return true;
      for (let j = i - 1; j >= 0 && q.p[0] - byX[j]!.p[0] <= 8; j--) if (byX[j]!.up > 3 && byX[j]!.p[1] < q.p[1] - 3) return false;
      for (let j = i + 1; j < byX.length && byX[j]!.p[0] - q.p[0] <= 8; j++) if (byX[j]!.up > 3 && byX[j]!.p[1] < q.p[1] - 3) return false;
      return true;
    })
    .map((q) => q.p)
    .filter((q, i, all) => {
      // What is still off the line its neighbours make (a blend of both curves beside a gridline): out.
      const near: number[] = [];
      for (let j = i - 1; j >= 0 && q[0] - all[j]![0] <= 7; j--) near.push(all[j]![1]);
      for (let j = i + 1; j < all.length && all[j]![0] - q[0] <= 7; j++) near.push(all[j]![1]);
      if (near.length < 6) return true;
      near.sort((a, b) => a - b);
      const mid = near[near.length >> 1]!, spread = near[Math.floor(near.length * 0.9)]! - near[Math.floor(near.length * 0.1)]!;
      return Math.abs(q[1] - mid) <= Math.max(5, 1.5 * spread);
    });
}

/**
 * A response traced from pixels, with a dead-flat stretch on a gridline's level cut off its ends:
 * where the curve starts or stops, the tracer can run on along the gridline it meets there (5 dB
 * steps, to within half a dB) for a sixth of an octave or more, a pixel up or down as a JPEG's
 * gridline wavers (0.15 dB). A response rolls off at its ends; it doesn't sit still on a round level.
 */
export function trimGridEnds(c: Curve): Curve {
  const onGrid = (v: number) => Math.abs(v - 5 * Math.round(v / 5)) <= 0.5;
  let a = 0, b = c.f.length - 1;
  const run = (from: number, step: 1 | -1) => {
    let i = from;
    while (i + step >= 0 && i + step < c.f.length && Math.abs(c.v[i + step]! - c.v[from]!) <= 0.15) i += step;
    return i;
  };
  if (c.f.length > 4 && onGrid(c.v[0]!)) {
    const e = run(0, 1);
    if (Math.log2(c.f[e]! / c.f[0]!) >= 1 / 6) a = e;
  }
  if (c.f.length > 4 && onGrid(c.v[b]!)) {
    const e = run(b, -1);
    if (Math.log2(c.f[b]! / c.f[e]!) >= 1 / 6) b = e;
  }
  return a === 0 && b === c.f.length - 1 ? c : { f: c.f.slice(a, b + 1), v: c.v.slice(a, b + 1) };
}

/** The highest frequency the chart's x axis shows (its box's right edge); 15 kHz when the recipe lacks it. */
function chartTop(c: Partial<ChartRecipe>): number {
  if (!c.x || !c.box) return 15000;
  const { p1, v1, p2, v2, log } = c.x;
  const p = c.box[2];
  return log ? 10 ** (Math.log10(v1) + ((p - p1) / (p2 - p1)) * (Math.log10(v2) - Math.log10(v1))) : v1 + ((p - p1) / (p2 - p1)) * (v2 - v1);
}

/** Where the response can be checked to: the chart's end, or where the curve drops out through the chart's floor (a woofer past its range). */
function curveTop(c: Curve, chart: Partial<ChartRecipe>): number {
  const top = chartTop(chart);
  if (!chart.y || !chart.box || !c.f.length) return top;
  const { p1, v1, p2, v2 } = chart.y;
  const floor = v1 + ((chart.box[3] - p1) / (p2 - p1)) * (v2 - v1);
  const last = c.v[c.v.length - 1]!;
  return last - floor < 3 ? Math.min(top, c.f[c.f.length - 1]!) : top;
}

/** Below this every angle plays the same (the cone is small against the wavelength). */
const SAME_BELOW_HZ = 500;

/**
 * Fills a curve's low-frequency holes from another angle's curve. Datasheets draw the angles over
 * each other, and where they coincide (low down) only the one drawn last shows: the others look
 * cut off. Below SAME_BELOW_HZ the angles are the same, so the visible one stands in.
 */
export function fillLow(c: Curve, from: Curve): Curve {
  const rows = c.f.map((f, i) => [f, c.v[i]!] as [number, number]);
  for (const [a, b] of holes(c, from.f[0] ?? 0, SAME_BELOW_HZ)) {
    from.f.forEach((f, i) => {
      if (f > a && f < b && f < SAME_BELOW_HZ) rows.push([f, from.v[i]!]);
    });
  }
  rows.sort((x, y) => x[0] - y[0]);
  return { f: rows.map((r) => r[0]), v: rows.map((r) => r[1]) };
}

export interface TraceOutcome {
  traced: TracedCurves | null;
  problems: string[];
  /** Curves read from the PDF's own paths (every point the maker drew), not followed pixel by pixel. */
  exact?: { frd?: boolean; zma?: boolean };
}

/** Trace one driver from its rendered page; every curve through the gate before it's kept. */
export function traceDriver(d: Driver, r: DriverRecipe, img: Pixels, strokes?: readonly Stroke[]): TraceOutcome {
  const problems: string[] = [];
  const kept: Pick<TracedCurves, "frd" | "zma" | "off"> = {};
  const exact: { frd?: boolean; zma?: boolean } = {};
  const pack = (c: Curve, kind: CurveKind) => packCurve(c, kind);
  // Checked as stored: packed and read back, so validate:db's re-check sees the same curve.
  const stored = (c: Curve, kind: CurveKind) => unpackCurve(pack(c, kind)).curve;
  // Trace every response first: angles drawn over each other fill each other's low end.
  // A response read as "the upper curve of its colour" must not be lifted onto the impedance curve drawn in that colour.
  const avoid = r.spl?.upper && r.impedance?.box && r.impedance.x && r.impedance.y && r.impedance.rgb ? tracePixels(img, r.impedance as ChartRecipe, "impedance", r.impedance.eraseGrid ?? r.eraseGrid ?? r.raster) : undefined;
  const onT = r.spl ? traceChart(img, r.spl, "spl", r.spl.eraseGrid ?? r.eraseGrid ?? r.raster, strokes, { avoid }) : null;
  const cutX = onT && "curve" in onT ? onT.cutX : undefined;
  const offT = (r.off ?? []).map((o) => ({ o, t: traceChart(img, o, "spl", r.spl?.eraseGrid ?? r.eraseGrid ?? r.raster, strokes) }));
  const offCurves = offT.flatMap(({ t }) => ("curve" in t ? [t.curve] : []));
  // A curve that can't be packed (e.g. a recipe whose axis spans almost nothing) is a problem
  // for that curve, as a failed gate is: it never stops the driver or the rest of the brand.
  const guard = (name: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      problems.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  let on = null as Curve | null;
  if (onT) {
    if ("error" in onT) problems.push(`frd: ${onT.error}`);
    else
      guard("frd", () => {
        const c = stored(offCurves.reduce((c, o) => fillLow(c, o), onT.curve), "spl");
        // A response read only up to where it met the impedance curve is checked to its own end.
        const bad = checkResponse(d, c, r.ref, r.sensitivity_db, cutX !== undefined && c.f.length ? Math.min(curveTop(c, r.spl!), c.f[c.f.length - 1]!) : curveTop(c, r.spl!));
        if (bad.length) problems.push(...bad.map((m) => `frd: ${m}`));
        else {
          kept.frd = pack(c, "spl");
          exact.frd = !!onT.exact;
          on = c;
        }
      });
  }
  if (r.impedance) {
    const t = traceChart(img, r.impedance, "impedance", r.impedance.eraseGrid ?? r.eraseGrid ?? r.raster, strokes, { cutX });
    if ("error" in t) problems.push(`zma: ${t.error}`);
    else
      guard("zma", () => {
        const bad = checkImpedance(d, stored(t.curve, "impedance"));
        if (bad.length) problems.push(...bad.map((m) => `zma: ${m}`));
        else (kept.zma = pack(t.curve, "impedance")), (exact.zma = !!t.exact);
      });
  }
  const onCurve: Curve | null = on;
  if (onCurve && offT.length) {
    const off: { deg: number; plane: "hor" | "ver"; c: Curve }[] = [];
    for (const { o, t } of offT) {
      const name = `off ${o.deg}° ${o.plane}`;
      if ("error" in t) problems.push(`${name}: ${t.error}`);
      else
        guard(name, () => {
          const c = stored(fillLow(t.curve, onCurve), "spl");
          const bad = checkOffAxis(onCurve, c);
          if (bad.length) problems.push(...bad.map((m) => `${name}: ${m}`));
          else off.push({ deg: o.deg, plane: o.plane, c });
        });
    }
    // Two angles that came out as one line: which is which can't be told, so neither is kept.
    const twins = twinAngles(off);
    const own = off.filter((o, i) => {
      if (twins[i] === null) return true;
      problems.push(`off ${o.deg}° ${o.plane}: ${twinMessage(twins[i]!)}`);
      return false;
    });
    if (own.length) kept.off = own.map((o) => ({ deg: o.deg, plane: o.plane, frd: pack(o.c, "spl") })).sort((a, b) => (a.plane === b.plane ? a.deg - b.deg : a.plane < b.plane ? -1 : 1));
  }
  if (!kept.frd && !kept.zma) return { traced: null, problems };
  return {
    traced: {
      url: r.url!,
      page: r.page ?? 1,
      retrieved: r.retrieved!,
      ...kept,
      ...(r.measured_on ? { measured_on: r.measured_on } : {}),
      ...(r.ref ? { ref: r.ref } : {}),
      ...(Number.isFinite(r.sensitivity_db) ? { sensitivity_db: r.sensitivity_db } : {}),
    },
    problems,
    exact,
  };
}

/** A curve's value at a frequency (log-interpolated); NaN outside it. */
function valueAt(c: Curve, f: number): number {
  if (!c.f.length || f < c.f[0]! || f > c.f[c.f.length - 1]!) return NaN;
  let i = 1;
  while (i < c.f.length - 1 && c.f[i]! < f) i++;
  const t = c.f[i] === c.f[i - 1] ? 0 : Math.log(f / c.f[i - 1]!) / Math.log(c.f[i]! / c.f[i - 1]!);
  return c.v[i - 1]! + t * (c.v[i]! - c.v[i - 1]!);
}

/**
 * True when a retraced curve is the stored one again, give or take what a render can move it: the
 * same range (ends within ⅙ octave) and the same line (half its points within 0.2 dB / 2 %, 95 %
 * within 0.75 dB / 6 %). Pasted-in charts decode a little differently from one machine to the next,
 * and a retrace that only moved by that must not replace the curve saved designs point to.
 */
export function sameCurve(a: string, b: string): boolean {
  if (a === b) return true;
  const ua = unpackCurve(a), ub = unpackCurve(b);
  if (ua.kind !== ub.kind || !ua.curve.f.length || !ub.curve.f.length) return false;
  const ca = ua.curve, cb = ub.curve;
  if (Math.abs(Math.log2(ca.f[0]! / cb.f[0]!)) > 1 / 6 || Math.abs(Math.log2(ca.f[ca.f.length - 1]! / cb.f[cb.f.length - 1]!)) > 1 / 6) return false;
  const d: number[] = [];
  for (let i = 0; i < ca.f.length; i++) {
    const v = valueAt(cb, ca.f[i]!);
    if (Number.isFinite(v)) d.push(ua.kind === "impedance" ? Math.abs(Math.log(v / ca.v[i]!)) * 100 : Math.abs(v - ca.v[i]!));
  }
  if (d.length < 0.8 * ca.f.length) return false;
  d.sort((x, y) => x - y);
  const [mid, most] = ua.kind === "impedance" ? [2, 6] : [0.2, 0.75];
  return d[d.length >> 1]! <= mid && d[Math.floor(d.length * 0.95)]! <= most;
}

/** True when `b` covers what `a` does and at least a third of an octave more at one end (a trace that got further along its curve). */
export function reachesFurther(a: string, b: string): boolean {
  const ca = unpackCurve(a).curve, cb = unpackCurve(b).curve;
  if (!ca.f.length || !cb.f.length) return false;
  const lo = Math.log2(ca.f[0]! / cb.f[0]!), hi = Math.log2(cb.f[cb.f.length - 1]! / ca.f[ca.f.length - 1]!);
  return (lo >= 1 / 3 && hi >= -1 / 6) || (hi >= 1 / 3 && lo >= -1 / 6);
}

/**
 * A retrace with the stored curves put back wherever the new one is no better known to be right:
 * one that only moved by render noise (sameCurve), and one followed pixel by pixel that differs
 * without reaching further (two pixel traces of a small pasted-in chart can disagree, and which is
 * right can't be told; 18 Sound's datasheets are made afresh on every download). A curve read from
 * the PDF's own path (`exact`) is the maker's line itself and replaces a stored one that differs, and
 * so does one read from another document than the stored curve's (the maker's larger chart pictures
 * in place of its PDF: `url` differs).
 */
export function keepStored(old: TracedCurves | undefined, next: TracedCurves, exact: { frd?: boolean; zma?: boolean } = {}): TracedCurves {
  if (!old) return next;
  const out: TracedCurves = { ...next };
  const moved = !!(old.url && next.url && old.url !== next.url);
  const stays = (was: string, now: string, sure: boolean | undefined) => sameCurve(was, now) || (!sure && !moved && !reachesFurther(was, now));
  const frdStays = !!(old.frd && next.frd && stays(old.frd, next.frd, exact.frd));
  if (frdStays) {
    out.frd = old.frd;
    // The stored response's own reference and angles go with it.
    if (old.ref) out.ref = old.ref;
    if (old.sensitivity_db !== undefined) out.sensitivity_db = old.sensitivity_db;
    if (old.measured_on) out.measured_on = old.measured_on;
  }
  if (old.zma && next.zma && stays(old.zma, next.zma, exact.zma)) out.zma = old.zma;
  if (next.off) {
    out.off = next.off.map((o) => {
      const was = old.off?.find((p) => p.deg === o.deg && p.plane === o.plane);
      return was && stays(was.frd, o.frd, exact.frd) ? { ...o, frd: was.frd } : o;
    });
  } else if (frdStays && old.off?.length) out.off = old.off;
  return out;
}

/**
 * What an entry's `traced` should hold after a retrace (`fresh`: what the retrace kept, null when
 * nothing passed the gate):
 * - a retraced curve replaces the stored one, unless it only moved by render noise (keepStored);
 * - a stored curve the retrace didn't get stays while it still passes the gate (a retrace that
 *   fails must not delete a good curve);
 * - a stored curve that no longer passes the gate (a stricter rule, a corrected T/S value) goes.
 * Null when no curve is left.
 */
export function settle(d: Driver, old: TracedCurves | undefined, fresh: TracedCurves | null, exact: { frd?: boolean; zma?: boolean } = {}): TracedCurves | null {
  if (!old) return fresh;
  const bad = new Set<string>(checkTraced(d, old).map((p) => p.curve));
  const goodOff = (old.off ?? []).filter((o) => !bad.has(`off ${o.deg}° ${o.plane}`));
  if (!fresh) {
    const { frd, zma, off: _off, previous, ...rest } = old;
    void _off;
    const keepFrd = frd && !bad.has("frd");
    const next: TracedCurves = { ...rest, ...(keepFrd ? { frd } : {}), ...(zma && !bad.has("zma") ? { zma } : {}), ...(keepFrd && goodOff.length ? { off: goodOff } : {}), ...(previous ? { previous } : {}) };
    if (!keepFrd) (delete next.measured_on, delete next.ref, delete next.sensitivity_db);
    return next.frd || next.zma ? next : null;
  }
  // A stored curve that fails the gate is not one to keep in a new curve's place.
  const sound: TracedCurves = { ...old };
  if (bad.has("frd")) (delete sound.frd, delete sound.off);
  else if (sound.off) sound.off = goodOff;
  if (bad.has("zma")) delete sound.zma;
  const next = keepStored(sound, fresh, exact);
  if (!next.frd && old.frd && !bad.has("frd")) {
    next.frd = old.frd;
    if (goodOff.length) next.off = goodOff;
    if (old.measured_on) next.measured_on = old.measured_on;
    if (old.ref) next.ref = old.ref;
    if (old.sensitivity_db !== undefined) next.sensitivity_db = old.sensitivity_db;
  }
  if (!next.zma && old.zma && !bad.has("zma")) next.zma = old.zma;
  return next;
}

/** The entry's `traced` after a retrace: the new curves, the old ones moved to `previous` when they changed. */
export function withHistory(old: TracedCurves | undefined, next: TracedCurves): TracedCurves {
  if (!old) return next;
  const prev = [...(old.previous ?? [])];
  const oldHash = tracedHash(old);
  if (oldHash !== tracedHash(next) && !prev.some((p) => p.hash === oldHash)) {
    prev.unshift({ hash: oldHash, ...(old.frd ? { frd: old.frd } : {}), ...(old.zma ? { zma: old.zma } : {}), ...(old.off?.length ? { off: old.off } : {}) });
  }
  return { ...next, ...(prev.length ? { previous: prev } : {}) };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const db = loadDatabase(REPO_ROOT);
  const brand = arg("--brand");
  const sheets = arg("--sheets");
  if (!brand || !sheets) throw new Error("usage: traces.ts --brand <slug> --sheets <dir> [--only <id>] [--dry-run]");
  const sheetDir: string = sheets;
  const recipePath = join(REPO_ROOT, "packages/db-tools/traces", `${brand}.json`);
  const file = JSON.parse(readFileSync(recipePath, "utf8")) as RecipeFile;
  const only = arg("--only");
  const dry = process.argv.includes("--dry-run");
  const byId = new Map(db.drivers.map((e) => [e.id, e]));
  let written = 0;
  let failed = 0;
  const report: string[] = [];
  for (const short of Object.keys(file.drivers)) {
    if (only && short !== only) continue;
    // One driver that can't be read or traced is reported; the rest of the brand still runs.
    try {
      written += await traceOne(short);
    } catch (e) {
      failed++;
      report.push(`${short}: failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log(`${brand}: ${written} driver(s) ${dry ? "would change" : "written"}${failed ? `, ${failed} failed` : ""}. ${file.source}`);
  for (const line of report) console.log(`  - ${line}`);
  if (failed) process.exitCode = 1;

  /** Traces one driver of the recipe file; 1 when its file changed (or would). */
  async function traceOne(short: string): Promise<number> {
    const id = `${brand}/${short}`;
    const entry = byId.get(id);
    if (!entry) {
      report.push(`${short}: not in the database`);
      return 0;
    }
    const r = resolveRecipe(file, short);
    if (r.skip) {
      report.push(`${short}: skipped (${r.skip})`);
      return 0;
    }
    const pdf = sheetPath(sheetDir, brand!, short);
    if (!pdf) {
      report.push(`${short}: no datasheet at ${join(sheetDir, `${brand}__${short}.pdf`)}`);
      return 0;
    }
    if (!r.url || !r.retrieved) {
      report.push(`${short}: recipe needs url and retrieved`);
      return 0;
    }
    const page = await renderPage(pdf, r.page ?? 1, r.dpi ?? 150);
    const img = r.raster ? rasterPage(page, await (await openPdf(pdf)).images(r.page ?? 1, r.dpi ?? 150)) : page;
    // Charts drawn as paths are read from the paths; a PDF pdf.js can't list them for is traced from its pixels.
    const strokes = r.raster ? undefined : await pageStrokes(pdf, r.page ?? 1, r.dpi ?? 150).catch(() => undefined);
    const { traced: fresh, problems, exact } = traceDriver(entry.data, r, img, strokes);
    for (const p of problems) report.push(`${short}: ${p}`);
    const path = join(REPO_ROOT, "drivers", `${id}.json`);
    const raw = JSON.parse(readFileSync(path, "utf8")) as Driver;
    const traced = settle(entry.data, raw.traced, fresh, exact);
    // --no-history: replace without keeping the old curves (only before they were ever published).
    const noHistory = process.argv.includes("--no-history");
    if (!traced) {
      if (!raw.traced) return 0;
      // Every stored curve fails the gate now and the retrace found none.
      if (!noHistory) {
        report.push(`${short}: its stored curves no longer pass the gate and the retrace found none (left as they are; --no-history removes them)`);
        return 0;
      }
      const { traced: _gone, ...rest } = raw;
      void _gone;
      report.push(`${short}: stored curves removed (they no longer pass the gate)`);
      if (!dry) writeFileSync(path, JSON.stringify(rest, null, 2) + "\n");
      return 1;
    }
    const next = noHistory ? (({ previous: _p, ...t }) => (void _p, t as TracedCurves))(traced) : withHistory(raw.traced, traced);
    if (JSON.stringify(next) === JSON.stringify(raw.traced)) return 0;
    if (!dry) writeFileSync(path, JSON.stringify({ ...raw, traced: next }, null, 2) + "\n");
    return 1;
  }
}

if (process.argv[1] && /traces\.ts$/.test(process.argv[1])) await main();
