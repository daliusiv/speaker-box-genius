/**
 * Draft trace recipes from datasheet PDFs (#1100): find each chart's grid, read its tick labels,
 * fit the axes, and pick the curves by the brand's colours (traces/brands.json). Runs on the CI
 * runners with npm packages only: pdf.js + @napi-rs/canvas render the page, tesseract.js reads
 * the labels (English data from @tesseract.js-data/eng, no download). A draft is only a start:
 * `pnpm db:traces` traces it, and its quality gate decides what's stored.
 *
 *   node … traces-propose.ts --brand <slug> --sheets <dir> [--redo] [--only <id>]
 *
 * Writes the drafts into packages/db-tools/traces/<brand>.json for drivers that have none (--redo:
 * every driver with a datasheet in <dir>). Recipes written by hand ("hand": true) are never touched.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Axis, Pixels } from "../../engine/src/trace.ts";
import { loadDatabase, REPO_ROOT } from "./load.ts";
import type { ChartRecipe, DriverRecipe, RecipeFile } from "./traces.ts";
import { expectedLevel } from "./tracedChecks.ts";
import { curvesIn, pageStrokes, vectorCharts, type Stroke } from "./vectorPaths.ts";

const require = createRequire(import.meta.url);
export const DPI = 150;

type Rgb = [number, number, number];

/** How a brand draws its datasheet charts (traces/brands.json). */
export interface BrandProfile {
  /** Pages to look on (default all, up to 3). */
  pages?: number[];
  /** "split": response and impedance on charts of their own (the y range tells which). "shared": one chart, impedance on the right axis. */
  layout: "split" | "shared";
  /** Seed the response trace at 1 kHz and the stated sensitivity (default: when another curve shares its colour, or two curves are drawn in it). */
  seed?: boolean;
  /** Charts are pasted-in images: read their labels and trace their curves from the images themselves. */
  raster?: boolean;
  /** The on-axis response is the upper of two curves drawn in one colour (Celestion's on-axis and off-axis). */
  upper?: boolean;
  /**
   * The curves are PDF paths in one colour (SEAS: every curve black), told apart by how they are
   * drawn, not by colour: the response is the heaviest line (`heavier`) or the one at the stated
   * level, the impedance the lighter line that passes just above Re past the resonance, the
   * off-axis curves the other lines, louder first (the brand's `off` angles, smallest first).
   * Dashed lines (a calculated response) are no curve. Each gets a seed on its own path.
   */
  vector?: boolean;
  /** The on-axis response is drawn heavier than an off-axis one in the same colour (18 Sound). */
  heavier?: boolean;
  /** Other colours a brand draws its curves in on some sheets (raster charts only). */
  altColours?: Rgb[];
  /** Colour match for raster curves (default 0.6: any dark grey, the gridlines being taken out first). */
  rasterTol?: number;
  /**
   * Every chart of the brand is one template (Markaudio's CLIO plots): its frame spans one of these
   * ranges (x log, y linear), so the axes come from the frame, not from tick labels too small to read.
   * The x range is the one whose 1-2-…-9 gridlines fall on the chart's (frameX). Only a grid with
   * `hLines` horizontal lines is a chart; on a page the response comes first, the impedance next.
   */
  frame?: { x: [number, number][]; y: [number, number]; hLines: number };
  /** Text every datasheet of the maker carries (its name, copyright); a PDF without it isn't traced. */
  maker?: string;
  /**
   * Where a chart picture's caption names the model it was measured on (group 1), for a maker whose
   * product pages sometimes show another model's chart (18 Sound: "… CURVE OF 10MB600 MADE ON …" on
   * the 10MB777's page). A picture whose caption names another model isn't traced.
   */
  caption?: string;
  /** The drive the maker's response charts are drawn at, for a sheet whose stated sensitivity isn't found. */
  ref?: "2.83V/1m" | "1W/1m";
  /** Gridlines drawn as faint dots. */
  dotted?: boolean;
  /** Take the gridlines out before tracing (black curves on a black grid). */
  eraseGrid?: boolean;
  /** Keep the gridlines for the response chart of a raster sheet: its long flat curve would be taken for one (B&C). */
  keepGridResponse?: boolean;
  /** Keep the gridlines for the impedance chart of a raster sheet: a coloured curve needs none taken out, and loses its pixels where it crosses the dense dotted ones (Dayton Audio). */
  keepGridImpedance?: boolean;
  /** A chart's rows start a few px apart and fall into separate pieces (SEAS): join them. */
  join?: boolean;
  /** Gridlines only a few px apart (Sica): closing gaps down a column would join them, and they are taken out before tracing. */
  dense?: boolean;
  /** Charts sit close above each other: split them where no vertical gridline crosses. */
  stacked?: boolean;
  /** On-axis response colour. */
  spl: Rgb;
  /** Impedance colour (shared layout: may equal spl; picked by a seed near Re). */
  impedance?: Rgb;
  /** Colour tolerance for a thin or light impedance line (tracer default 0.12). */
  impedanceTol?: number;
  /** Off-axis curves: colour, angle and plane, and a legend text that must be on the page for it to count. */
  off?: { rgb: Rgb; deg: number; plane: "hor" | "ver"; legend?: string }[];
  /** What the response chart was measured on, when the brand always says so. */
  measured_on?: DriverRecipe["measured_on"];
  /** Regex (one capture: dB) for the stated sensitivity at 2.83 V / 1 m in the page text. */
  sensitivity?: string;
  /** Regex (one capture: dB) for a sensitivity stated at 1 W / 1 m instead. */
  sensitivity1w?: string;
}

// ---------- rendering ----------

let pdfjs: typeof import("pdfjs-dist") | null = null;
async function pdf() {
  pdfjs ??= (await import("pdfjs-dist/legacy/build/pdf.mjs")) as typeof import("pdfjs-dist");
  return pdfjs;
}

export interface Doc {
  /** The file, for readers that open it themselves (vectorPaths.ts). */
  path: string;
  pages: number;
  render(page: number, dpi: number): Promise<Pixels>;
  text(page: number): Promise<string>;
  /** The page's own text pieces that read as numbers (tick labels), each at its centre in `dpi` page pixels. */
  labels(page: number, dpi: number): Promise<Token[]>;
  /** Raster images drawn on the page, at their own resolution, placed in `dpi` page pixels. */
  images(page: number, dpi: number): Promise<PlacedImage[]>;
  /** Frees the document (pdf.js keeps every page's objects until then). */
  close(): Promise<void>;
}

/** An embedded image (a chart pasted in as a JPEG/PNG) and where it sits on the page. */
export interface PlacedImage extends Pixels {
  /** Its box on the page, in page pixels at the dpi asked for. */
  box: [number, number, number, number];
}

/** A datasheet file's kinds: a PDF, or the chart as the maker's own picture (fetch-sheets.ts saves those for makers without a PDF). */
export const SHEET_EXTS = ["pdf", "jpg", "jpeg", "png"] as const;
const isPicture = (path: string) => /\.(jpe?g|png)$/i.test(path);

/** The datasheet fetched for a driver in `dir` (<brand>__<id>.pdf, or a picture), or null. */
export function sheetPath(dir: string, brand: string, short: string): string | null {
  for (const ext of SHEET_EXTS) {
    const p = join(dir, `${brand}__${short}.${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * Chart pictures as a one-page document: the page is the pictures one under another (a recipe names
 * one page for both of its charts), pixel for pixel at the base dpi, and each picture is a pasted-in
 * image of that page. More pictures of the same driver follow the first as <stem>.2.<ext>,
 * <stem>.3.<ext>; a datasheet kept beside them for its text alone (<stem>.text.pdf, fetch-sheets.ts)
 * answers `text`.
 */
async function openPicture(path: string): Promise<Doc> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const stem = path.replace(/\.[^.]+$/, "");
  const files = [path];
  for (let n = 2; n <= 9; n++) {
    const more = SHEET_EXTS.filter((e) => e !== "pdf").map((e) => `${stem}.${n}.${e}`).find((p) => existsSync(p));
    if (!more) break;
    files.push(more);
  }
  const ims = await Promise.all(files.map((f) => loadImage(readFileSync(f))));
  const GAP = 40;
  const tops: number[] = [];
  let H = 0;
  for (const im of ims) tops.push(H), (H += im.height + GAP);
  H -= GAP;
  const W = Math.max(...ims.map((im) => im.width));
  const draw = (list: typeof ims, w: number, h: number, at: (i: number) => number, k: number): Pixels => {
    const c = createCanvas(Math.round(w * k), Math.round(h * k));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, c.width, c.height);
    list.forEach((im, i) => ctx.drawImage(im, 0, Math.round(at(i) * k), Math.round(im.width * k), Math.round(im.height * k)));
    return { width: c.width, height: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
  };
  let words: Promise<Doc | null> | null = null;
  const wordsOf = () => (words ??= existsSync(`${stem}.text.pdf`) ? openPdf(`${stem}.text.pdf`).catch(() => null) : Promise.resolve(null));
  return {
    path,
    pages: 1,
    render: async (_n, dpi) => draw(ims, W, H, (i) => tops[i]!, dpi / DPI),
    text: async () => {
      const d = await wordsOf();
      let all = "";
      for (let p = 1; d && p <= d.pages; p++) all += " " + (await d.text(p));
      return all;
    },
    labels: async () => [],
    images: async (_n, dpi) => {
      const k = dpi / DPI;
      return ims.map((im, i) => ({ ...draw([im], im.width, im.height, () => 0, 1), box: [0, tops[i]! * k, im.width * k, (tops[i]! + im.height) * k] as [number, number, number, number] }));
    },
    close: async () => {
      await (await wordsOf())?.close();
    },
  };
}

export async function openPdf(path: string): Promise<Doc> {
  if (isPicture(path)) return openPicture(path);
  const lib = await pdf();
  const { createCanvas } = await import("@napi-rs/canvas");
  const task = lib.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 } as Parameters<typeof lib.getDocument>[0]);
  const doc = await task.promise;
  return {
    path,
    pages: doc.numPages,
    async render(n, dpi) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: dpi / 72 });
      const c = createCanvas(Math.round(vp.width), Math.round(vp.height));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vp, canvas: c as unknown as HTMLCanvasElement }).promise;
      const d = ctx.getImageData(0, 0, c.width, c.height);
      return { width: c.width, height: c.height, data: d.data };
    },
    async images(n, dpi) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: dpi / 72 });
      const ops = await page.getOperatorList();
      const { OPS } = lib;
      type M = [number, number, number, number, number, number];
      const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
      let ctm = vp.transform as M;
      const stack: M[] = [];
      const out: PlacedImage[] = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i], args = ops.argsArray[i] as unknown[];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = mul(ctm, args as M);
        else if (fn === OPS.paintImageXObject) {
          const id = args[0] as string;
          const obj = await new Promise<{ width: number; height: number; data?: Uint8ClampedArray; kind?: number } | null>((res) => {
            try {
              const store = id.startsWith("g_") ? page.commonObjs : page.objs;
              store.get(id, (o: unknown) => res(o as never));
            } catch {
              res(null);
            }
          });
          if (!obj?.data) continue;
          const { width: w, height: h } = obj;
          const rgba = new Uint8ClampedArray(w * h * 4);
          const ch = obj.kind === 3 ? 4 : obj.kind === 2 ? 3 : 0;
          if (!ch) continue; // 1-bit masks: not charts
          for (let p = 0; p < w * h; p++) {
            // With alpha (an image with a soft mask, Volt), lay it on white paper.
            const a = ch === 4 ? obj.data[p * 4 + 3]! / 255 : 1;
            for (let c = 0; c < 3; c++) rgba[p * 4 + c] = Math.round(obj.data[p * ch + c]! * a + 255 * (1 - a));
            rgba[p * 4 + 3] = 255;
          }
          // The image fills the unit square under the current transform (row 0 at the top of the square, y = 1).
          const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [ctm[0] * x! + ctm[2] * y! + ctm[4], ctm[1] * x! + ctm[3] * y! + ctm[5]]);
          const xs = pts.map((q) => q[0]!), ys = pts.map((q) => q[1]!);
          out.push({ width: w, height: h, data: rgba, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
        }
      }
      return out;
    },
    async close() {
      await task.destroy();
    },
    async labels(n, dpi) {
      const page = await doc.getPage(n);
      const m = page.getViewport({ scale: dpi / 72 }).transform as number[];
      const tc = await page.getTextContent();
      const out: Token[] = [];
      for (const it of tc.items as { str?: string; transform?: number[]; width?: number; height?: number }[]) {
        // "1 000" and "10 000" are one number (SEAS writes thousands apart).
        const str = (it.str ?? "").trim().replace(/^(\d{1,3})((?: \d{3})+)$/, (_, a: string, b: string) => a + b.replace(/ /g, ""));
        if (!str || !it.transform || !/^[+-]?[\d.,]+\s*[kK]?$/.test(str)) continue;
        const [, , , , e, f] = it.transform as [number, number, number, number, number, number];
        const k = dpi / 72;
        const w = (it.width ?? 0) * k, h = (it.height ?? 0) * k;
        const x = m[0]! * e + m[2]! * f + m[4]!, y = m[1]! * e + m[3]! * f + m[5]!;
        // The piece's origin is its baseline's left end: digits stand about 0.7 of the font's height above it.
        out.push({ text: str, x: x + w / 2, y: y - 0.35 * h, x0: x, x1: x + w });
      }
      return out;
    },
    async text(n) {
      const page = await doc.getPage(n);
      const t = await page.getTextContent();
      return t.items.map((i) => ("str" in i ? i.str : "")).join(" ");
    },
  };
}

// ---------- grid detection ----------

export interface Chart {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Horizontal and vertical gridline positions (px). */
  h: number[];
  v: number[];
}

const at = (img: Pixels, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!] as const;
};

/** Gridline-ish pixels: grey (or black) lines, plus curve pixels so curves don't cut rows short. */
function lineMask(img: Pixels, faint = false): Uint8Array {
  const m = new Uint8Array(img.width * img.height);
  for (let i = 0, p = 0; i < m.length; i++, p += 4) {
    const r = img.data[p]!, g = img.data[p + 1]!, b = img.data[p + 2]!;
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    const grey = Math.abs(r - g) < 14 && Math.abs(g - b) < 14 && r < (faint ? 250 : 225);
    m[i] = grey || hi - lo > 100 ? 1 : 0;
  }
  return m;
}

const group = (xs: number[]) => {
  const out: number[][] = [];
  for (const x of xs) {
    const last = out[out.length - 1];
    if (last && x - last[last.length - 1]! <= 1) last.push(x);
    else out.push([x]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
};

/** Close gaps of up to `gap` px along rows or columns, so dotted gridlines read as lines; `thick` also ORs in the next row (column), where an anti-aliased dot line is split over two. */
function closeGaps(m: Uint8Array, W: number, H: number, horizontal: boolean, gap = 3, thick = false): Uint8Array {
  const src = m.slice();
  if (thick)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const n = horizontal ? (y + 1 < H ? m[(y + 1) * W + x] : 0) : x + 1 < W ? m[y * W + x + 1] : 0;
        if (n) src[y * W + x] = 1;
      }
  m = src;
  const out = m.slice();
  const [outer, inner] = horizontal ? [H, W] : [W, H];
  const idx = horizontal ? (o: number, i: number) => o * W + i : (o: number, i: number) => i * W + o;
  for (let o = 0; o < outer; o++) {
    let last = -1;
    for (let i = 0; i < inner; i++) {
      if (!m[idx(o, i)]) continue;
      if (last >= 0 && i - last > 1 && i - last <= gap + 1) for (let k = last + 1; k < i; k++) out[idx(o, k)] = 1;
      last = i;
    }
  }
  return out;
}

/** `dotted`: the brand draws its gridlines as faint dots (PHL Audio). `stacked`: charts sit close above each other (Faital Pro). */
export function findCharts(img: Pixels, dotted = false, stacked = false, dense = false, join = false): Chart[] {
  const W = img.width, H = img.height;
  const raw = lineMask(img, dotted);
  // `dense`: horizontal lines a few px apart (Sica), which closing 3-px gaps down a column would join into one solid block.
  const m = closeGaps(raw, W, H, true, dotted ? 4 : 3, dotted), mv = closeGaps(raw, W, H, false, dotted ? 4 : dense ? 1 : 3, dotted);
  const segs: [number, number, number][] = [];
  for (let y = 0; y < H; y++) {
    let start = -1;
    for (let x = 0; x <= W; x++) {
      const on = x < W && m[y * W + x] === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= 220) segs.push([y, start, x - 1]);
        start = -1;
      }
    }
  }
  const buckets = new Map<number, [number, number][]>();
  for (const [y, a, b] of segs) {
    let key = a;
    for (const k of buckets.keys()) if (Math.abs(k - a) <= 6) key = k;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push([y, b]);
  }
  const cand: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const [a, rows] of buckets) {
    rows.sort((p, q) => p[0] - q[0]);
    let grp: [number, number][] = [rows[0]!];
    for (const r of [...rows.slice(1), [1e9, 0] as [number, number]]) {
      if (r[0] - grp[grp.length - 1]![0] > 260) {
        if (grp[grp.length - 1]![0] - grp[0]![0] >= 120) {
          const right = Math.max(...grp.map((g) => g[1]));
          const full = grp.filter((g) => g[1] >= right - 8).map((g) => g[0]);
          if (full.length >= 2) cand.push({ x0: a, x1: right, y0: Math.min(...full, grp[0]![0]), y1: Math.max(...full, grp[grp.length - 1]![0]) });
        }
        grp = [r];
      } else grp.push(r);
    }
  }
  // A chart whose rows start a few px apart (labels or curves touching the frame, SEAS) falls into
  // several left-edge buckets: join pieces of about the same width that touch or overlap.
  cand.sort((p, q) => p.y0 - q.y0);
  for (let i = 0; join && i < cand.length; i++)
    for (let j = i + 1; j < cand.length; j++) {
      const a = cand[i]!, b = cand[j]!;
      if (Math.abs(a.x0 - b.x0) <= 20 && Math.abs(a.x1 - b.x1) <= 20 && b.y0 - a.y1 <= 60 && b.y1 > a.y0) {
        cand[i] = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) };
        cand.splice(j, 1);
        j = i;
      }
    }
  const out: Chart[] = [];
  const lines = (c: { x0: number; x1: number; y0: number; y1: number }) => {
    const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1;
    const rows: number[] = [];
    for (let y = c.y0; y <= c.y1; y++) {
      let n = 0;
      for (let x = c.x0; x <= c.x1; x++) n += m[y * W + x]!;
      if (n / w > 0.45) rows.push(y);
    }
    const cols: number[] = [];
    for (let x = c.x0; x <= c.x1; x++) {
      let n = 0;
      for (let y = c.y0; y <= c.y1; y++) n += mv[y * W + x]!;
      if (n / h > 0.55) cols.push(x);
    }
    return { hl: group(rows), vl: group(cols), h };
  };
  const queue = [...cand];
  while (queue.length) {
    const c = queue.shift()!;
    const { hl, vl, h } = lines(c);
    // Two charts stacked closely make one candidate: split at a band between gridlines that no vertical gridline crosses.
    let split = -1;
    for (let i = 0; stacked && i + 1 < hl.length && split < 0; i++) {
      const y = Math.round((hl[i]! + hl[i + 1]!) / 2);
      if (hl[i + 1]! - hl[i]! < 12 || !vl.length) continue;
      const crossed = vl.filter((x) => mv[y * W + Math.round(x)] || mv[y * W + Math.round(x) + 1]).length;
      if (crossed / vl.length < 0.3) split = i;
    }
    if (split >= 0) {
      queue.push({ ...c, y1: Math.round(hl[split]!) }, { ...c, y0: Math.round(hl[split + 1]!) });
      continue;
    }
    // The frame is the outermost gridlines: a row that starts early (a label or curve) doesn't widen it.
    if (hl.length >= 4 && vl.length >= 3 && h >= 120) out.push({ x0: Math.round(vl[0]!), x1: Math.round(vl[vl.length - 1]!), y0: Math.round(hl[0]!), y1: Math.round(hl[hl.length - 1]!), h: hl, v: vl });
  }
  return out;
}

// ---------- OCR ----------

type Worker = Awaited<ReturnType<typeof import("tesseract.js").createWorker>>;
let worker: Promise<Worker> | null = null;
function ocrWorker(): Promise<Worker> {
  worker ??= (async () => {
    const { createWorker } = (await import("tesseract.js")) as typeof import("tesseract.js");
    const langPath = join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int");
    return createWorker("eng", 1, { langPath, gzip: true, cacheMethod: "none" });
  })();
  return worker;
}
export async function closeOcr() {
  if (worker) await (await worker).terminate();
  worker = null;
}

export interface Token {
  text: string;
  /** Centre in base-dpi pixels. */
  x: number;
  y: number;
  /** Left and right edges (base-dpi px). */
  x0?: number;
  x1?: number;
}

/** Words in a rectangle of the page (base-dpi px), read on the hi-res render, binarised. */
export async function ocrRect(hi: Pixels, k: number, x0: number, y0: number, x1: number, y1: number): Promise<Token[]> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const X0 = Math.max(0, Math.round(x0 * k)), Y0 = Math.max(0, Math.round(y0 * k));
  const X1 = Math.min(hi.width, Math.round(x1 * k)), Y1 = Math.min(hi.height, Math.round(y1 * k));
  if (X1 - X0 < 4 || Y1 - Y0 < 4) return [];
  const pad = 20;
  const c = createCanvas(X1 - X0 + 2 * pad, Y1 - Y0 + 2 * pad);
  const ctx = c.getContext("2d");
  const out = ctx.createImageData(c.width, c.height);
  out.data.fill(255);
  for (let y = Y0; y < Y1; y++)
    for (let x = X0; x < X1; x++) {
      const i = (y * hi.width + x) * 4;
      const g = 0.299 * hi.data[i]! + 0.587 * hi.data[i + 1]! + 0.114 * hi.data[i + 2]!;
      const o = ((y - Y0 + pad) * c.width + (x - X0 + pad)) * 4;
      const v = g < 170 ? 0 : 255;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
    }
  ctx.putImageData(out, 0, 0);
  const png = await c.encode("png");
  const w = await ocrWorker();
  const toks: Token[] = [];
  for (const psm of ["6", "11"]) {
    await w.setParameters({ tessedit_pageseg_mode: psm as never });
    const { data } = await w.recognize(png, {}, { blocks: true });
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const word of l.words) {
            const t = word.text.trim().replace(/kHz$/i, "k").replace(/[Oo]/g, "0");
            if (!t) continue;
            toks.push({ text: t, x: (X0 + (word.bbox.x0 + word.bbox.x1) / 2 - pad) / k, y: (Y0 + (word.bbox.y0 + word.bbox.y1) / 2 - pad) / k, x0: (X0 + word.bbox.x0 - pad) / k, x1: (X0 + word.bbox.x1 - pad) / k });
          }
  }
  // "10 000" with a thousands space (SEAS): join a lone 000 to the number just left of it.
  for (const z of toks.filter((t) => t.text === "000")) {
    const n = toks.find((t) => /^\d{1,3}$/.test(t.text) && Math.abs(t.y - z.y) < 4 && z.x - t.x > 0 && z.x - t.x < 22);
    if (n) toks.push({ text: `${n.text}000`, x: ((n.x0 ?? n.x) + (z.x1 ?? z.x)) / 2, y: n.y });
  }
  // "10 k" read as two words (Beyma's spaced labels): join a lone k to the number just left of it.
  for (const k of toks.filter((t) => /^k$/i.test(t.text))) {
    const n = toks.find((t) => /^\d+$/.test(t.text) && Math.abs(t.y - k.y) < 4 && k.x - t.x > 0 && k.x - t.x < 18);
    if (n) toks.push({ text: `${n.text}k`, x: ((n.x0 ?? n.x) + (k.x1 ?? k.x)) / 2, y: n.y });
  }
  return toks;
}

/**
 * The page with each embedded image drawn back in from its own pixels. pdf.js smooths a raster chart
 * when it renders the page, and its 1-px curves and gridlines fade to pale grey; here each page pixel
 * takes the darkest source pixel it covers, so thin lines keep their ink at any scale.
 */
export function rasterPage(img: Pixels, imgs: PlacedImage[]): Pixels {
  const data = new Uint8ClampedArray(img.data);
  const lum = (d: ArrayLike<number>, i: number) => 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
  for (const im of imgs) {
    const [bx0, by0, bx1, by1] = im.box;
    const kx = im.width / (bx1 - bx0), ky = im.height / (by1 - by0);
    for (let y = Math.max(0, Math.ceil(by0)); y < Math.min(img.height, Math.floor(by1)); y++)
      for (let x = Math.max(0, Math.ceil(bx0)); x < Math.min(img.width, Math.floor(bx1)); x++) {
        const sx0 = Math.floor((x - bx0) * kx), sx1 = Math.max(sx0 + 1, Math.min(im.width, Math.floor((x + 1 - bx0) * kx)));
        const sy0 = Math.floor((y - by0) * ky), sy1 = Math.max(sy0 + 1, Math.min(im.height, Math.floor((y + 1 - by0) * ky)));
        let best = -1, bl = Infinity;
        for (let sy = sy0; sy < Math.min(sy1, im.height); sy++)
          for (let sx = sx0; sx < Math.min(sx1, im.width); sx++) {
            const s = (sy * im.width + sx) * 4, l = lum(im.data, s);
            if (l < bl) (bl = l), (best = s);
          }
        if (best < 0) continue;
        const o = (y * img.width + x) * 4;
        data[o] = im.data[best]!, (data[o + 1] = im.data[best + 1]!), (data[o + 2] = im.data[best + 2]!);
      }
  }
  return { width: img.width, height: img.height, data };
}

/** The raster image under a page rectangle (the smallest that holds its centre) and the rectangle in that image's own pixels. */
function under(imgs: PlacedImage[], x0: number, y0: number, x1: number, y1: number, inside = true) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // A label column can lie just outside its chart's box but inside the picture: `inside` asks for the centre, else any overlap.
  const holds = (i: PlacedImage) => (inside ? cx >= i.box[0] && cx <= i.box[2] && cy >= i.box[1] && cy <= i.box[3] : x1 > i.box[0] && x0 < i.box[2] && y1 > i.box[1] && y0 < i.box[3]);
  const im = imgs.filter(holds).sort((a, b) => a.width * a.height - b.width * b.height)[0];
  if (!im) return null;
  const sx = im.width / (im.box[2] - im.box[0]), sy = im.height / (im.box[3] - im.box[1]);
  const X0 = Math.max(0, Math.floor((x0 - im.box[0]) * sx)), Y0 = Math.max(0, Math.floor((y0 - im.box[1]) * sy));
  const X1 = Math.min(im.width, Math.ceil((x1 - im.box[0]) * sx)), Y1 = Math.min(im.height, Math.ceil((y1 - im.box[1]) * sy));
  return X1 - X0 < 4 || Y1 - Y0 < 4 ? null : { im, sx, sy, X0, Y0, X1, Y1 };
}

/** A crop of a raster image enlarged smoothly `z` times on white, contrast stretched; black and white unless `grey`. */
async function enlarged(im: PlacedImage, X0: number, Y0: number, X1: number, Y1: number, z: number, pad: number, grey = false): Promise<Buffer> {
  const W = X1 - X0, H = Y1 - Y0;
  const { createCanvas } = await import("@napi-rs/canvas");
  const src = createCanvas(W, H);
  const sctx = src.getContext("2d");
  const sd = sctx.createImageData(W, H);
  for (let y = 0; y < H; y++) sd.data.set((im.data as Uint8ClampedArray).subarray(((y + Y0) * im.width + X0) * 4, ((y + Y0) * im.width + X1) * 4), y * W * 4);
  sctx.putImageData(sd, 0, 0);
  const BW = Math.round(W * z), BH = Math.round(H * z);
  const big = createCanvas(BW + 2 * pad, BH + 2 * pad);
  const bctx = big.getContext("2d");
  bctx.fillStyle = "white";
  bctx.fillRect(0, 0, big.width, big.height);
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(src as never, 0, 0, W, H, pad, pad, BW, BH);
  const d = bctx.getImageData(0, 0, big.width, big.height);
  let lo = 255, hi = 0;
  const g = new Float32Array(big.width * big.height);
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * d.data[i * 4]! + 0.587 * d.data[i * 4 + 1]! + 0.114 * d.data[i * 4 + 2]!;
    lo = Math.min(lo, g[i]!), (hi = Math.max(hi, g[i]!));
  }
  for (let i = 0; i < g.length; i++) {
    const stretched = ((g[i]! - lo) / Math.max(1, hi - lo)) * 255;
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = grey ? stretched : stretched < 160 ? 0 : 255;
  }
  bctx.putImageData(d, 0, 0);
  return big.encode("png");
}

/**
 * Words in a rectangle of the page (base-dpi px) read from the raster chart image under it, at the
 * image's own resolution: cropped, enlarged smoothly, contrast stretched, then read with only digits,
 * k, + and the decimal point allowed. Page renders blur small raster labels past reading (18 Sound).
 */
export async function ocrRaster(imgs: PlacedImage[], x0: number, y0: number, x1: number, y1: number): Promise<Token[]> {
  const u = under(imgs, x0, y0, x1, y1);
  if (!u) return [];
  const { im, sx, sy, X0, Y0, X1, Y1 } = u;
  // Enlarge so a label is ~35 px tall: about 650 px per inch of the printed chart.
  const z = Math.min(6, Math.max(2, 650 / (sx * 150)));
  const pad = 30;
  const png = await enlarged(im, X0, Y0, X1, Y1, z, pad);
  const w = await ocrWorker();
  const toks: Token[] = [];
  const back = (bx: number, by: number) => [(bx - pad) / z / sx + X0 / sx + im.box[0], (by - pad) / z / sy + Y0 / sy + im.box[1]] as const;
  for (const psm of ["6", "11"]) {
    await w.setParameters({ tessedit_pageseg_mode: psm as never, tessedit_char_whitelist: "0123456789.k+" });
    const { data } = await w.recognize(png, {}, { blocks: true });
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const word of l.words) {
            const t = word.text.trim().replace(/^\+/, "");
            if (!t) continue;
            const [ax, ay] = back(word.bbox.x0, word.bbox.y0), [bx, by] = back(word.bbox.x1, word.bbox.y1);
            toks.push({ text: t, x: (ax + bx) / 2, y: (ay + by) / 2, x0: ax, x1: bx });
          }
  }
  await w.setParameters({ tessedit_char_whitelist: "" });
  return toks;
}

/**
 * One tick label read on its own from the raster image under a small page rectangle: as a single
 * line, once in black and white and once in greys at a larger size. Labels a few pixels tall, blurred
 * by JPEG (B&C's pasted-in charts), run together when their whole column is read at once; alone, two
 * or three in a column come out right, which is what voteY needs. A token per reading, at the rectangle's centre.
 */
export async function ocrLabel(imgs: PlacedImage[], x0: number, y0: number, x1: number, y1: number): Promise<Token[]> {
  const u = under(imgs, x0, y0, x1, y1, false);
  if (!u) return [];
  const { im, sx, X0, Y0, X1, Y1 } = u;
  const z = Math.min(8, Math.max(2, 650 / (sx * 150)));
  const w = await ocrWorker();
  const toks: Token[] = [];
  await w.setParameters({ tessedit_pageseg_mode: "7" as never, tessedit_char_whitelist: "0123456789.k+" });
  for (const [zoom, grey] of [[z, false], [Math.max(z, 6), true]] as const) {
    const { data } = await w.recognize(await enlarged(im, X0, Y0, X1, Y1, zoom, 20, grey));
    const t = data.text.trim().replace(/^\+/, "").replace(/\s+/g, "");
    if (t) toks.push({ text: t, x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  }
  await w.setParameters({ tessedit_char_whitelist: "" });
  return toks;
}

export function num(t: string): number | null {
  // Common misreads of small chart labels: S/s → 5, l/I/| → 1, h → k (10h = 10k), trailing ,.;
  const c = t
    .trim()
    .replace(/^\+(?=\d)/, "")
    // A tick mark read with its label (SEAS: "100-", "-50" beside the right axis).
    .replace(/(?<=\d)[-–—]+$/, "")
    .replace(/[,;:]+$/, "")
    .replace(/^([0-9SsIl|]+)[hH]$/, "$1k")
    .replace(/[Ss](?=[0-9k]|$)/g, "5")
    .replace(/[Il|](?=[0-9k]|$)/g, "1");
  const m = /^(-?\d+(?:\.\d+)?)(k?)\.?$/i.exec(c);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : null;
}

/** A 1-2-5 value (frequency ticks). */
const nice = (v: number) => {
  if (!(v > 0)) return false;
  const m = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
  return [1, 2, 5].some((t) => Math.abs(m - t) < 1e-6);
};

export function snap(pairs: [number, number][], lines: number[], tol: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [v, c] of pairs) {
    let best: number | null = null;
    for (const L of lines) if (best === null || Math.abs(L - c) < Math.abs(best - c)) best = L;
    if (best !== null && Math.abs(best - c) <= tol) out.push([best, v]);
  }
  return out;
}

/** The axis through the most label/gridline pairs (pixel, value), refined by least squares; null below 3 agreeing pairs. */
export function fitAxis(pairs: [number, number][], log: boolean): (Axis & { rel: number; n: number }) | null {
  const tv = (v: number) => (log ? Math.log10(v) : v);
  const uniq = [...new Map(pairs.filter(([, v]) => !log || v > 0).map((p) => [`${p[0]}|${p[1]}`, p])).values()];
  let best: [number, number][] = [];
  for (let i = 0; i < uniq.length; i++)
    for (let j = i + 1; j < uniq.length; j++) {
      const [pa, va] = uniq[i]!, [pb, vb] = uniq[j]!;
      if (pa === pb || va === vb) continue;
      const k = (tv(vb) - tv(va)) / (pb - pa);
      const b = tv(va) - k * pa;
      const tol = 1.5 * Math.abs(k); // 1.5 px worth of value
      const inl = new Map<number, [number, number]>();
      for (const [p, v] of uniq) if (Math.abs(k * p + b - tv(v)) < tol) inl.set(p, [p, v]);
      if (inl.size > best.length) best = [...inl.values()];
    }
  if (best.length < 3) return null;
  const P = best.map((p) => p[0]), V = best.map((p) => tv(p[1]));
  const n = P.length, mp = P.reduce((a, b) => a + b) / n, mv = V.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) (sxy += (P[i]! - mp) * (V[i]! - mv)), (sxx += (P[i]! - mp) ** 2);
  const k = sxy / sxx, b = mv - k * mp;
  if (!Number.isFinite(k) || k === 0) return null;
  const span = Math.max(...V) - Math.min(...V);
  const rel = Math.max(...P.map((p, i) => Math.abs(k * p + b - V[i]!))) / Math.max(span, 1e-9);
  const f = (p: number) => (log ? 10 ** (k * p + b) : k * p + b);
  const p1 = Math.min(...P), p2 = Math.max(...P);
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return { p1, v1: r4(f(p1)), p2, v2: r4(f(p2)), log, rel, n };
}

/**
 * Whether a chart can span this band (Hz at its left and right edge). Every driver's chart reaches
 * 5 kHz at least, from 1 Hz or above; only a subwoofer's may stop lower, and then it starts at 5 Hz
 * or above. Labels that lost a digit ("200" read as 20, three of them still on one line) give a band
 * a decade low: 2 Hz – 2 kHz for the usual 20 Hz – 20 kHz, which is none of these.
 */
export const plausibleBand = (lo: number, hi: number, sub = false) => lo >= 1 && hi <= 200000 && (hi >= 5000 || (sub && hi >= 200 && lo >= 5));

/**
 * A log frequency axis from the gridlines alone: the decade width and phase whose 1…9 × 10^k lines
 * are the chart's vertical lines (six in seven, both ways), then the decade itself from the labels read
 * exactly under their lines, among the decades the chart can show (plausibleBand; `sub`: a subwoofer's).
 * With no label read, the one decade that makes the chart an audio band (ending between 15 and 50 kHz)
 * stands; with none or two such, null. Labels too small or too blurred
 * to read three of (pasted-in JPEG charts) leave the grid as the better witness.
 */
export function gridX(ch: Chart, toks: readonly Token[], sub = false): (Axis & { rel: number; n: number }) | null {
  const v = ch.v;
  if (v.length < 8) return null;
  let best: { p0: number; D: number; hit: number; at: [number, number][] } | null = null;
  for (let i = 0; i < v.length; i++)
    for (let j = i + 1; j < v.length; j++) {
      const D = v[j]! - v[i]!;
      if (D < 60) continue;
      const tol = Math.max(2, 0.01 * D);
      let want = 0, hit = 0;
      const used = new Set<number>();
      const at: [number, number][] = [];
      for (let n = Math.floor((ch.x0 - v[i]!) / D) - 1, done = false; !done; n++)
        for (let m = 1; m <= 9; m++) {
          const p = v[i]! + D * (n + Math.log10(m));
          if (p < ch.x0 - tol) continue;
          if (p > ch.x1 + tol) {
            done = true;
            break;
          }
          want++;
          let k = -1;
          for (let q = 0; q < v.length; q++) if (Math.abs(v[q]! - p) <= tol && (k < 0 || Math.abs(v[q]! - p) < Math.abs(v[k]! - p))) k = q;
          if (k >= 0) hit++, used.add(k), at.push([n + Math.log10(m), v[k]!]);
        }
      if (want < 8 || hit / want < 0.85 || used.size / v.length < 0.85) continue;
      if (!best || hit > best.hit) best = { p0: v[i]!, D, hit, at };
    }
  if (!best) return null;
  // The decade width and phase through every matched line, not only the pair that found them.
  const { hit, at } = best;
  const mq = at.reduce((a, p) => a + p[0], 0) / at.length, mp = at.reduce((a, p) => a + p[1], 0) / at.length;
  const D = at.reduce((a, p) => a + (p[0] - mq) * (p[1] - mp), 0) / at.reduce((a, p) => a + (p[0] - mq) ** 2, 0);
  const p0 = mp - D * mq;
  const frac = (x: number) => (x - p0) / D;
  const votes = new Map<number, number>();
  const seen = new Set<string>();
  for (const t of toks) {
    const val = num(t.text);
    if (val === null || !nice(val)) continue;
    const key = `${val}|${Math.round(t.x / 4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = Math.log10(val) - frac(t.x);
    if (Math.abs(k - Math.round(k)) < Math.max(0.03, 8 / D)) votes.set(Math.round(k), (votes.get(Math.round(k)) ?? 0) + 1);
  }
  const f = (k: number, x: number) => 10 ** (k + frac(x));
  // Decades the chart can show at all: a label that lost its "k" or a zero votes for one that it can't.
  const possible = [-1, 0, 1, 2, 3, 4].filter((q) => plausibleBand(f(q, ch.x0), f(q, ch.x1), sub));
  const voted = possible.filter((q) => (votes.get(q) ?? 0) > 0);
  const audio = possible.filter((q) => f(q, ch.x1) >= 15000 && f(q, ch.x1) <= 50000 && f(q, ch.x0) <= 250);
  let k: number | null = null;
  if (voted.length) {
    // A misread loses digits, it doesn't gain them: the highest decade a label names is the one.
    k = Math.max(...voted);
    // … unless every label names a band below the one audio band these lines can be (a subwoofer's chart, or lost digits: not told apart).
    if (audio.length === 1 && audio[0]! > k) return null;
  } else if (audio.length === 1) k = audio[0]!;
  if (k === null) return null;
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return { p1: ch.x0, v1: r4(f(k, ch.x0)), p2: ch.x1, v2: r4(f(k, ch.x1)), log: true, rel: 0, n: hit };
}

/** Steps a linear chart axis is drawn in, per gridline. */
const AXIS_STEPS = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100];

/**
 * A linear axis from evenly spaced gridlines and as few as two labels: the step per gridline is one
 * a chart is drawn in, every gridline's value a multiple of it, falling down the chart to zero or
 * above. A label counts when it has two digits or more and reads exactly the value its gridline
 * would carry (a lone "0" is what is left of a misread "90"). The scale with the most such labels
 * stands, with at least two and more than any other scale has; null otherwise. For label columns of
 * which only two or three can be read: three that fit a line (fitAxis) need no such help.
 */
export function voteY(lines: readonly number[], toks: readonly Token[]): (Axis & { rel: number; n: number }) | null {
  const h = [...lines].sort((a, b) => a - b);
  if (h.length < 4) return null;
  const gaps = h.slice(1).map((y, i) => y - h[i]!).sort((a, b) => a - b);
  const g = gaps[gaps.length >> 1]!;
  if (gaps.some((d) => Math.abs(d - g) > 0.15 * g)) return null;
  // What was read beside each gridline (two digits or more).
  const read = new Map<number, Set<number>>();
  for (const t of toks) {
    const val = num(t.text);
    if (val === null || val < 0 || t.text.replace(/\D/g, "").length < 2) continue;
    let j = 0;
    for (let q = 1; q < h.length; q++) if (Math.abs(h[q]! - t.y) < Math.abs(h[j]! - t.y)) j = q;
    if (Math.abs(h[j]! - t.y) > 0.3 * g) continue;
    (read.get(j) ?? read.set(j, new Set()).get(j)!).add(val);
  }
  if (read.size < 2) return null;
  let best: { top: number; step: number; n: number } | null = null, second = 0;
  for (const step of AXIS_STEPS)
    for (let top = (h.length - 1) * step; top <= 400; top += step) {
      let n = 0;
      for (const [j, vals] of read) if ([...vals].some((val) => Math.abs(val - (top - j * step)) < 1e-6)) n++;
      if (!best || n > best.n) (second = best?.n ?? 0), (best = { top, step, n });
      else if (n > second) second = n;
    }
  if (!best || best.n < 2 || best.n === second) return null;
  return { p1: h[0]!, v1: best.top, p2: h[h.length - 1]!, v2: best.top - (h.length - 1) * best.step, log: false, rel: 0, n: best.n };
}

/** Reads the words in a page rectangle (base-dpi px). */
export type Reader = (x0: number, y0: number, x1: number, y1: number) => Promise<Token[]>;

/**
 * The chart's axes from its tick labels. `label`: a closer reader for one label at a time (a raster
 * chart's own pixels, enlarged), tried beside each gridline when the column read as a whole gives no
 * scale. `room`: how far the chart's own picture runs on beside and below the plot (px); an axis not
 * read in the usual strips (48 px beside, 26 below: a datasheet page at 150 dpi) is read again in
 * strips a tenth of the plot's size, as far as the picture goes: a chart published as a large picture
 * has labels to match (18 Sound).
 */
export async function readAxes(ch: Chart, read: Reader, side: "left" | "right" = "left", label?: Reader, room?: { beside: number; below: number }, sub = false) {
  const first = await axesIn(ch, read, side, label, 48, 26, sub);
  if ((first.x && first.y) || !room) return first;
  const beside = Math.min(room.beside, Math.max(48, 0.1 * (ch.x1 - ch.x0))), below = Math.min(room.below, Math.max(26, 0.1 * (ch.y1 - ch.y0)));
  if (beside <= 48 && below <= 26) return first;
  const wide = await axesIn(ch, read, side, label, beside, below, sub);
  return { x: first.x ?? wide.x, y: first.y ?? wide.y };
}

/** readAxes with the label strips `beside` px wide and `below` px tall; an axis whose labels fit no scale comes back null. */
async function axesIn(ch: Chart, read: Reader, side: "left" | "right", label: Reader | undefined, beside: number, below: number, sub: boolean) {
  const xt = await read(ch.x0 - 25, ch.y1 + 1, ch.x1 + 25, ch.y1 + below);
  const xs = snap(xt.map((t) => [num(t.text), t.x] as [number | null, number]).filter((p): p is [number, number] => p[0] !== null && nice(p[0])), ch.v, 9);
  const fitted = fitAxis(xs, true);
  const hz = (a: Axis, px: number) => 10 ** (Math.log10(a.v1) + ((px - a.p1) / (a.p2 - a.p1)) * (Math.log10(a.v2) - Math.log10(a.v1)));
  // Three labels on a line can still all have lost a digit: the band they give has to be one a chart shows.
  const sound = fitted && fitted.rel <= 0.01 && plausibleBand(hz(fitted, ch.x0), hz(fitted, ch.x1), sub) ? fitted : null;
  // Fewer than three labels read under their lines: the gridlines say where the decades are, a label or the audio band which.
  const x = sound ?? gridX(ch, xt, sub);
  const [c0, c1] = side === "left" ? [ch.x0 - beside, ch.x0 - 1] : [ch.x1 + 1, ch.x1 + beside];
  const yt = await read(c0, ch.y0 - 10, c1, ch.y1 + 10);
  // Beside a right axis a leading dash is the tick mark (an impedance axis has no negative values).
  const clean = (t: Token) => (side === "right" ? t.text.replace(/^[-–—“"']+(?=\d)/, "") : t.text);
  const raw = yt.map((t) => [num(clean(t)), t.y] as [number | null, number]).filter((p): p is [number, number] => p[0] !== null);
  const fit = (ys: [number, number][]) => {
    const lin = fitAxis(ys, false), lg = fitAxis(ys.filter(([, v]) => v > 0), true);
    // The scale more labels agree on wins (three misread labels can lie on a log scale to the pixel); the closer fit only between equals.
    return [lin, lg].filter((a): a is NonNullable<typeof a> => !!a).sort((a, b) => b.n - a.n || a.rel - b.rel)[0] ?? null;
  };
  // A second axis's ticks needn't sit on the gridlines (Eminence's log ohms beside linear dB): fit its labels where they are, with all of them.
  const free = side === "right" ? fit(raw.map(([v, p]) => [p, v] as [number, number])) : null;
  const snapped = fit(snap(raw, ch.h, 7));
  let y = free && free.rel <= 0.02 && (!snapped || free.n >= snapped.n) ? free : snapped;
  if (!y || y.rel > 0.02) {
    // Two labels read exactly beside evenly spaced gridlines are a scale too; each label read on its own when there is a closer reader.
    const cleaned = yt.map((t) => ({ ...t, text: clean(t) }));
    let voted = voteY(ch.h, cleaned);
    if (!voted && label) {
      const gap = Math.min(...ch.h.slice(1).map((py, i) => py - ch.h[i]!));
      const half = Math.min(11, gap / 2 - 0.5);
      const each: Token[] = [];
      if (half >= 4) for (const py of ch.h) for (const t of await label(c0, py - half, c1, py + half)) each.push({ ...t, text: clean(t), y: py });
      voted = voteY(ch.h, [...cleaned, ...each]);
    }
    y = voted ?? null;
  }
  return { x, y };
}

/**
 * The x range among the candidates whose log gridlines (n × 10^k, n = 1…9) best match the chart's
 * vertical lines; null when none is within 2 px on average.
 */
export function frameX(ch: Chart, ranges: readonly [number, number][]): [number, number] | null {
  let best: [number, number] | null = null, bestErr = 2;
  for (const [a, b] of ranges) {
    const px = (f: number) => ch.x0 + ((Math.log10(f) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * (ch.x1 - ch.x0);
    const want: number[] = [];
    for (let k = Math.floor(Math.log10(a)); k <= Math.ceil(Math.log10(b)); k++) for (let n = 1; n <= 9; n++) if (n * 10 ** k > a * 1.01 && n * 10 ** k < b * 0.99) want.push(px(n * 10 ** k));
    if (!want.length) continue;
    const err = want.reduce((s, w) => s + Math.min(...ch.v.map((v) => Math.abs(v - w))), 0) / want.length;
    if (err < bestErr) (best = [a, b]), (bestErr = err);
  }
  return best;
}

// ---------- colours and the proposal ----------

/** The chart's most common saturated (or black) colours. */
export function colours(img: Pixels, box: [number, number, number, number]): { rgb: Rgb; n: number }[] {
  const count = new Map<string, number>();
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      const [r, g, b] = at(img, x, y);
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
      if (hi - lo > 120 || hi < 40) count.set(`${r},${g},${b}`, (count.get(`${r},${g},${b}`) ?? 0) + 1);
    }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => ({ rgb: k.split(",").map(Number) as Rgb, n }));
}

const colourDist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function nearest(cols: { rgb: Rgb; n: number }[], target: Rgb, maxd = 90): Rgb | null {
  let best: { rgb: Rgb; n: number } | null = null;
  for (const c of cols) {
    const d = Math.hypot(c.rgb[0] - target[0], c.rgb[1] - target[1], c.rgb[2] - target[2]);
    if (d <= maxd && (!best || c.n > best.n)) best = c;
  }
  return best?.rgb ?? null;
}

const toPx = (a: Axis, v: number) => {
  const l = (x: number) => (a.log ? Math.log10(x) : x);
  return a.p1 + ((l(v) - l(a.v1)) / (l(a.v2) - l(a.v1))) * (a.p2 - a.p1);
};

const axisOf = (a: Axis & { rel?: number; n?: number }): Axis => ({ p1: a.p1, v1: a.v1, p2: a.p2, v2: a.v2, log: a.log });

/** Charts found inside each large embedded image on its own, then on the page with those images blanked. */
export function chartsByImage(img: Pixels, imgs: PlacedImage[], find: (im: Pixels) => Chart[]): Chart[] {
  const big = imgs.filter((i) => i.box[2] - i.box[0] > 250 && i.box[3] - i.box[1] > 150);
  const only = (keep: (x: number, y: number) => boolean): Pixels => {
    const data = new Uint8ClampedArray(img.data);
    for (let y = 0; y < img.height; y++)
      for (let x = 0; x < img.width; x++) if (!keep(x, y)) data.fill(255, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
    return { width: img.width, height: img.height, data };
  };
  const inside = (i: PlacedImage) => (x: number, y: number) => x >= i.box[0] && x < i.box[2] && y >= i.box[1] && y < i.box[3];
  const out = big.flatMap((i) => find(only(inside(i))));
  return [...out, ...find(only((x, y) => !big.some((i) => inside(i)(x, y))))];
}

/** A draft recipe for one driver's datasheet, or why there's none. */
/** A point on a curve's own path, where the chart's other curves are farthest from it (so a seed there can't be taken for another). */
export function seedOn(curve: Stroke, others: readonly Stroke[], box: [number, number, number, number]): [number, number] {
  const yAt = (s: Stroke, x: number) => {
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, ay] = s.pts[i - 1]!, [bx, by] = s.pts[i]!;
      if ((ax <= x && x <= bx) || (bx <= x && x <= ax)) return bx === ax ? ay : ay + ((x - ax) / (bx - ax)) * (by - ay);
    }
    return NaN;
  };
  const xs = curve.pts.map((p) => p[0]).filter((x) => x >= box[0] && x <= box[2]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let best: [number, number] = [Math.round((x0 + x1) / 2), Math.round(yAt(curve, Math.round((x0 + x1) / 2)))];
  let bd = -1;
  for (let x = Math.ceil(x0 + 2); x <= x1 - 2; x += 2) {
    const y = yAt(curve, x);
    if (!Number.isFinite(y) || y < box[1] || y > box[3]) continue;
    let d = Infinity;
    for (const o of others) {
      const oy = yAt(o, x);
      if (Number.isFinite(oy)) d = Math.min(d, Math.abs(oy - y));
    }
    if (d > bd) (bd = d), (best = [x, Math.round(y)]);
  }
  return best;
}

/** How loud a response path runs over the top third of its span (page px: smaller is louder). */
const topLevel = (s: Stroke) => {
  const xs = s.pts.map((p) => p[0]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const from = x0 + (2 / 3) * (x1 - x0);
  const ys = s.pts.filter((p) => p[0] >= from).map((p) => p[1]);
  return ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length);
};

/** A model name as a caption would print it: capitals and digits only, O read as 0 (what OCR makes of it), without the impedance in brackets. */
const modelKey = (m: string) => m.replace(/\s*\(.*$/, "").toUpperCase().replace(/O/g, "0").replace(/[^A-Z0-9]/g, "");

/**
 * The models a picture's captions name (`pattern`'s group 1) that aren't `model`: empty when every
 * caption names this driver, or none names any. A caption may shorten the name ("18NLW9601" for the
 * 18NLW9601C) or the entry may; one beginning with the other is the same driver.
 */
export function otherModels(words: string, pattern: string, model: string): string[] {
  const own = modelKey(model);
  const named = [...words.matchAll(new RegExp(pattern, "gi"))].map((m) => modelKey(m[1] ?? "")).filter((n) => n.length >= 4);
  return [...new Set(named.filter((n) => !(own.startsWith(n) || n.startsWith(own))))];
}

export async function propose(path: string, profile: BrandProfile, driver: { re: number; fs: number; level?: number | null; model?: string; type?: string }): Promise<{ recipe: Omit<DriverRecipe, "url" | "retrieved"> | null; notes: string[] }> {
  const doc = await openPdf(path);
  try {
    return await proposeIn(doc, profile, driver);
  } finally {
    await doc.close();
  }
}

async function proposeIn(doc: Doc, profile: BrandProfile, driver: { re: number; fs: number; level?: number | null; model?: string; type?: string }): Promise<{ recipe: Omit<DriverRecipe, "url" | "retrieved"> | null; notes: string[] }> {
  const notes: string[] = [];
  const pages = (profile.pages ?? [1, 2, 3]).filter((p) => p <= doc.pages);
  let text = "";
  // Stated values can sit on another page than the charts (PHL Audio: values on 1, charts on 2).
  for (let p = 1; p <= Math.min(doc.pages, 3); p++) text += " " + (await doc.text(p));
  // A datasheet fetched from a shop's copy must be the maker's own sheet (decisions.md, 6 Dec).
  if (profile.maker && !new RegExp(profile.maker, "i").test(text)) return { recipe: null, notes: ["not the maker's own datasheet (no maker mark)"] };
  // A chart picture that says it is another model's (its caption, read by eye: a picture has no text of its own).
  if (profile.caption && driver.model && isPicture(doc.path)) {
    let words = "";
    for (let p = 1; p <= doc.pages; p++) {
      const pic = await doc.render(p, DPI);
      words += " " + (await ocrRect(pic, 1, 0, 0, pic.width, pic.height)).map((t) => t.text).join(" ");
    }
    const others = otherModels(words, profile.caption, driver.model);
    if (others.length) return { recipe: null, notes: [`the chart's caption names the ${others.join(", ")}, not this driver`] };
  }
  const rec: Omit<DriverRecipe, "url" | "retrieved"> = { dpi: DPI, ...(profile.dense || profile.eraseGrid ? { eraseGrid: true } : {}) };
  const sens = profile.sensitivity && new RegExp(profile.sensitivity, "i").exec(text);
  const sens1 = !sens && profile.sensitivity1w && new RegExp(profile.sensitivity1w, "i").exec(text);
  if (sens) (rec.sensitivity_db = Number(sens[1]!.replace(",", "."))), (rec.ref = "2.83V/1m");
  else if (sens1) (rec.sensitivity_db = Number(sens1[1]!.replace(",", "."))), (rec.ref = "1W/1m");
  // No stated level found (a chart picture with no datasheet text, a sheet worded another way): the maker's charts are still drawn at its usual drive.
  else if (profile.ref) rec.ref = profile.ref;
  if (profile.measured_on) rec.measured_on = profile.measured_on;
  for (const page of pages) {
    if (rec.spl && rec.impedance) break;
    let img = await doc.render(page, DPI);
    // Raster charts are read from the embedded images at their own resolution; vector ones from a 4× render.
    const imgs = profile.raster ? await doc.images(page, DPI) : [];
    if (profile.raster) img = rasterPage(img, imgs);
    // The 4× render is only needed for a chart drawn as vectors; rendered once, on first use.
    let hiP: Promise<Pixels> | null = null;
    const hiOf = () => (hiP ??= doc.render(page, DPI * 4));
    let labelsP: Promise<Token[]> | null = null;
    const labelsOf = () => (labelsP ??= doc.labels(page, DPI).catch(() => [] as Token[]));
    // Pasted-in charts stacked close together (B&C) run into one another on the page: find each
    // chart inside its own image, and the drawn ones on the rest of the page.
    // Charts drawn as paths (`vector`): the plot areas come from the grid's own lines; the pixel finder is the fallback.
    let pageStrokesP: Promise<Stroke[]> | null = null;
    const strokesOf = () => (pageStrokesP ??= pageStrokes(doc.path, page, DPI).catch(() => [] as Stroke[]));
    const drawn = profile.vector ? vectorCharts(await strokesOf()) : [];
    const charts = profile.raster
      ? chartsByImage(img, imgs, (im) => findCharts(im, profile.dotted, profile.stacked, profile.dense, profile.join))
      : drawn.length
        ? drawn
        : findCharts(img, profile.dotted, profile.stacked, profile.dense, profile.join);
    for (const ch of charts) {
      // A brand can mix pasted-in and drawn charts (Eminence): a chart is raster when an image lies under it.
      const cx = (ch.x0 + ch.x1) / 2, cy = (ch.y0 + ch.y1) / 2;
      const onImage = imgs.some((i) => cx >= i.box[0] && cx <= i.box[2] && cy >= i.box[1] && cy <= i.box[3]);
      // A drawn chart's tick labels are text in the PDF: read them as written, and by eye (OCR) only where the page has none there.
      const read: Reader = onImage
        ? (a, b, c, d) => ocrRaster(imgs, a, b, c, d)
        : async (a, b, c, d) => {
            const own = (await labelsOf()).filter((t) => t.x >= a && t.x <= c && t.y >= b && t.y <= d);
            return own.length >= 2 ? own : ocrRect(await hiOf(), 4, a, b, c, d);
          };
      if (profile.frame && ch.h.length !== profile.frame.hLines) continue;
      const fr = profile.frame;
      const fx = fr ? frameX(ch, fr.x) : null;
      if (fr && !fx) {
        notes.push(`page ${page} chart at ${Math.round(ch.x0)},${Math.round(ch.y0)}: gridlines fit no frame`);
        continue;
      }
      type Fitted = Axis & { rel: number };
      const framed = (): { x: Fitted; y: Fitted } => ({ x: { p1: ch.x0, v1: fx![0], p2: ch.x1, v2: fx![1], log: true, rel: 0 }, y: { p1: ch.y1, v1: fr!.y[0], p2: ch.y0, v2: fr!.y[1], log: false, rel: 0 } });
      // The picture the chart is in (the smallest that holds it): its labels lie inside it, however large it is.
      const pic = onImage ? imgs.filter((i) => cx >= i.box[0] && cx <= i.box[2] && cy >= i.box[1] && cy <= i.box[3]).sort((a, b) => a.width * a.height - b.width * b.height)[0] : undefined;
      const room = pic ? { beside: ch.x0 - pic.box[0], below: pic.box[3] - ch.y1 } : undefined;
      const { x, y } = fr && fx ? framed() : await readAxes(ch, read, "left", onImage ? (a, b, c, d) => ocrLabel(imgs, a, b, c, d) : undefined, room, driver.type === "subwoofer");
      if (!x || !y || x.rel > 0.01 || y.rel > 0.02) {
        notes.push(`page ${page} chart at ${Math.round(ch.x0)},${Math.round(ch.y0)}: axes not read`);
        continue;
      }
      // A top row the chart finder left out (B&C: the analyser's logo sits in it and breaks its gridlines): when a dark
      // line runs across the chart one gridline step above the found top, the plot starts there, and a peak in that row is the curve's.
      const step = ch.h.length > 2 ? (ch.h[ch.h.length - 1]! - ch.h[0]!) / (ch.h.length - 1) : 0;
      let top = Math.round(ch.y0 + 3);
      if (onImage && step > 12 && !y.log) {
        const darkRow = (yy: number) => {
          let n = 0;
          for (let xx = Math.round(ch.x0); xx <= Math.round(ch.x1); xx++) {
            const i = (yy * img.width + xx) * 4;
            if (0.299 * img.data[i]! + 0.587 * img.data[i + 1]! + 0.114 * img.data[i + 2]! < 180) n++;
          }
          return n / (ch.x1 - ch.x0 + 1);
        };
        for (let yy = Math.round(ch.y0 - step) - 4; yy <= Math.round(ch.y0 - step) + 4; yy++)
          if (yy > 0 && darkRow(yy) >= 0.9) {
            top = yy + 3;
            break;
          }
      }
      const box: [number, number, number, number] = [Math.round(ch.x0 + 3), top, Math.round(ch.x1 - 3), Math.round(ch.y1 - 3)];
      // Raster charts: their curves are traced from the image's own pixels, in the brand's colours as given.
      // A brand that draws some sheets in another colour (B&C: black or red): the alternative wins
      // where the chart holds at least a curve's worth of it.
      const inked = (rgb: Rgb) => {
        let n = 0;
        for (let yy = box[1]; yy < box[3]; yy++)
          for (let xx = box[0]; xx < box[2]; xx++) {
            const i = (yy * img.width + xx) * 4;
            if (colourDist([img.data[i]!, img.data[i + 1]!, img.data[i + 2]!], rgb) < 70) n++;
          }
        return n;
      };
      const enough = (c: Rgb) => inked(c) >= 0.5 * (box[2] - box[0]);
      const pasted = onImage ? (profile.altColours ?? []).find(enough) : undefined;
      const cols = onImage ? (pasted ? [pasted] : [profile.spl, profile.impedance, ...(profile.off ?? []).map((o) => o.rgb)].filter((c): c is Rgb => !!c)).map((rgb) => ({ rgb, n: 1 })) : colours(img, box);
      // A drawn chart in the brand's other colour (SB Acoustics' newer sheets: dark navy, too dull to count as a colour): only when its usual one isn't there.
      const alt = pasted ?? (!onImage && !nearest(cols, profile.spl, profile.spl.every((v) => v < 40) ? 60 : 90) ? (profile.altColours ?? []).find(enough) : undefined);
      // The impedance colour must be nearer it than the response's (Eminence: orange beside red); a pale thin line may not be counted at all, then the brand's colour stands with its tolerance.
      const impColour = (cs: { rgb: Rgb; n: number }[]) => {
        if (!profile.impedance) return null;
        const apart = colourDist(profile.impedance, profile.spl);
        // A brand whose impedance needs its own tolerance has its colour given exactly (a pale line next to a strong one).
        if (alt) return alt;
        if (profile.impedanceTol && profile.raster) return profile.impedance;
        return nearest(cs, profile.impedance, Math.min(90, apart / 2)) ?? (profile.impedanceTol ? profile.impedance : null);
      };
      const rtol = onImage ? { tol: alt ? 0.25 : (profile.rasterTol ?? 0.6) } : {};
      if (onImage) rec.raster = true;
      // The axis's range over the whole chart, not only between the labels it was fitted from.
      const at = (py: number) => (y.log ? 10 ** (Math.log10(y.v1) + ((py - y.p1) / (y.p2 - y.p1)) * (Math.log10(y.v2) - Math.log10(y.v1))) : y.v1 + ((py - y.p1) / (y.p2 - y.p1)) * (y.v2 - y.v1));
      const lo = Math.min(at(ch.y0), at(ch.y1)), hiV = Math.max(at(ch.y0), at(ch.y1));
      // Shared charts carry the response on the left axis by definition; else impedance axes start at 0 or a few ohms.
      const isSpl = fr ? !rec.spl : profile.layout === "shared" ? hiV <= 140 && hiV - lo >= 25 : lo >= 15 && hiV <= 130 && hiV - lo >= 25;
      if (isSpl && !rec.spl) {
        const c = alt ?? nearest(cols, profile.spl, profile.spl.every((v) => v < 40) ? 60 : 90);
        if (!c) {
          notes.push(`page ${page}: no on-axis curve in its colour`);
          continue;
        }
        // Where the response should run: the stated sensitivity, else what T/S gives (when the chart shows that level), else mid-chart.
        const fromTs = driver.level != null && driver.level > lo + 3 && driver.level < hiV - 3 ? driver.level : null;
        const seedDb = rec.sensitivity_db ?? fromTs ?? (lo + hiV) / 2;
        rec.page = page;
        // A seed picks the response out of curves of its own colour (SB Acoustics draws response and impedance alike).
        const needSeed = profile.seed ?? (profile.layout === "shared" && (!profile.impedance || colourDist(profile.impedance, profile.spl) < 60 || (profile.off ?? []).some((o) => colourDist(o.rgb, profile.spl) < 60)));
        rec.spl = { box, x: axisOf(x), y: axisOf(y), rgb: c, ...rtol, ...(profile.heavier ? { heavier: true } : {}), ...(profile.upper ? { upper: true } : {}), ...(profile.keepGridResponse ? { eraseGrid: false } : {}), ...(needSeed ? { seed: [Math.round(toPx(x, 1000)), Math.round(toPx(y, seedDb))] } : {}) };
        const off = (profile.off ?? []).filter((o) => !o.legend || new RegExp(o.legend, "i").test(text));
        const offRecs = off.flatMap((o) => {
          const oc = nearest(cols, o.rgb);
          return oc ? [{ deg: o.deg, plane: o.plane, rgb: oc, ...(needSeed ? { seed: [Math.round(toPx(x, 300)), Math.round(toPx(y, seedDb))] as [number, number] } : {}) }] : [];
        });
        if (offRecs.length) rec.off = offRecs;
        if (profile.layout === "shared" && profile.impedance) {
          const z = await readAxes(ch, read, "right", undefined, undefined, driver.type === "subwoofer");
          const zc = impColour(cols);
          if (z.y && z.y.rel < 0.02 && zc) rec.impedance = { box, x: axisOf(x), y: axisOf(z.y), rgb: zc, ...(profile.impedanceTol ? { tol: profile.impedanceTol } : {}), seed: [Math.round(toPx(x, Math.max(400, driver.fs * 4))), Math.round(toPx(z.y, driver.re * 1.15))] };
          else notes.push(`page ${page}: impedance axis not read`);
        }
        if (profile.vector && !onImage) {
          // Same-colour curves drawn as paths: tell them apart by weight and place, and seed each on its own path.
          const all = curvesIn(await strokesOf(), { box, rgb: c });
          const span = (s: Stroke) => Math.max(...s.pts.map((p) => p[0])) - Math.min(...s.pts.map((p) => p[0]));
          const heavy = all.length ? Math.max(...all.map((s) => s.width)) : 0;
          const onPool = profile.heavier ? all.filter((s) => s.width >= 0.8 * heavy) : all;
          const on = onPool.length ? onPool.reduce((a, b) => (span(b) > span(a) ? b : a)) : null;
          if (!on || (profile.heavier && all.every((s) => s.width >= 0.8 * heavy) && all.length > 1)) notes.push(`page ${page}: the response's own path wasn't found`);
          else {
            const rest = all.filter((s) => s !== on);
            rec.spl.seed = seedOn(on, rest, box);
            let zPath: Stroke | null = null;
            if (rec.impedance?.seed) {
              const [sx, sy] = rec.impedance.seed;
              let bd = 0.2 * (box[3] - box[1]);
              for (const s of rest) {
                const i = s.pts.findIndex((p, k) => k > 0 && ((s.pts[k - 1]![0] <= sx && sx <= p[0]) || (p[0] <= sx && sx <= s.pts[k - 1]![0])));
                if (i < 0) continue;
                const [ax, ay] = s.pts[i - 1]!, [bx, by] = s.pts[i]!;
                const y = bx === ax ? ay : ay + ((sx - ax) / (bx - ax)) * (by - ay);
                if (Math.abs(y - sy) < bd) (bd = Math.abs(y - sy)), (zPath = s);
              }
              if (zPath) rec.impedance.seed = seedOn(zPath, all.filter((s) => s !== zPath), box);
              else {
                delete rec.impedance;
                notes.push(`page ${page}: the impedance's own path wasn't found`);
              }
            }
            const offPaths = rest.filter((s) => s !== zPath && span(s) >= 0.15 * (box[2] - box[0])).sort((a, b) => topLevel(a) - topLevel(b));
            const angles = [...off].sort((a, b) => a.deg - b.deg);
            if (offPaths.length === angles.length && angles.length) rec.off = angles.map((o, i) => ({ deg: o.deg, plane: o.plane, rgb: c, heavier: false, seed: seedOn(offPaths[i]!, all.filter((s) => s !== offPaths[i]), box) }));
            else {
              delete rec.off;
              if (angles.length) notes.push(`page ${page}: ${offPaths.length} off-axis path(s) for ${angles.length} angle(s): off-axis not traced`);
            }
          }
        }
      } else if (!isSpl && hiV <= 600 && lo >= -0.5 && !rec.impedance && profile.impedance) {
        const zc = impColour(cols);
        if (zc) {
          rec.impedance = { box, x: axisOf(x), y: axisOf(y), rgb: zc, ...(profile.impedanceTol && !alt ? { tol: profile.impedanceTol } : rtol), ...(profile.keepGridImpedance && onImage ? { eraseGrid: false } : {}) };
          // Impedance on another page than the response: the recipe holds one page, so prefer the response's.
          if (rec.page && rec.page !== page) {
            delete rec.impedance;
            notes.push(`impedance on page ${page}, response on ${rec.page}: not traced`);
          } else rec.page ??= page;
        } else notes.push(`page ${page}: no impedance curve in its colour`);
      }
    }
  }
  if (!rec.spl && !rec.impedance) return { recipe: null, notes: notes.length ? notes : ["no charts found"] };
  return { recipe: rec, notes };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  const brand = arg("--brand");
  const sheets = arg("--sheets");
  if (!brand || !sheets) throw new Error("usage: traces-propose.ts --brand <slug> --sheets <dir> [--redo] [--only <id>]");
  const profiles = JSON.parse(readFileSync(join(REPO_ROOT, "packages/db-tools/traces/brands.json"), "utf8")) as Record<string, BrandProfile>;
  const profile = profiles[brand];
  if (!profile) {
    console.log(`${brand}: no profile in traces/brands.json; nothing proposed.`);
    return;
  }
  const path = join(REPO_ROOT, "packages/db-tools/traces", `${brand}.json`);
  const file: RecipeFile = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { source: `${brand} datasheets, recipes proposed by traces-propose.ts and checked by the quality gate.`, templates: {}, drivers: {} };
  const db = loadDatabase(REPO_ROOT);
  const byId = new Map(db.drivers.map((e) => [e.id, e.data]));
  const today = new Date().toISOString().slice(0, 10);
  const redo = args.includes("--redo");
  // fetch-sheets.ts's index: the PDF each driver's datasheet came from (the entry may link a product page).
  const fetched = new Map<string, string>();
  const idx = join(sheets, "index.json");
  if (existsSync(idx)) for (const r of JSON.parse(readFileSync(idx, "utf8")) as { id: string; pdf?: string; status: string }[]) if (r.pdf && r.status === "ok") fetched.set(r.id, r.pdf);
  const only = arg("--only");
  let n = 0;
  const report: string[] = [];
  for (const f of readdirSync(sheets).filter((f) => f.startsWith(`${brand}__`) && /\.(pdf|jpe?g|png)$/i.test(f)).sort()) {
    const short = f.slice(brand.length + 2).replace(/\.[^.]+$/, "");
    if (only && short !== only) continue;
    const d = byId.get(`${brand}/${short}`);
    if (!d) continue;
    const have = file.drivers[short] as (DriverRecipe & { hand?: boolean }) | undefined;
    // Already traced in full, or written by hand: leave it. A partly traced one gets another try at the missing curve.
    const t = (d as { traced?: { frd?: string; zma?: string } }).traced;
    if (have?.hand || (have && !redo && t?.frd && t?.zma)) continue;
    const url = fetched.get(`${brand}/${short}`) ?? d.sources.find((s) => s.kind === "datasheet" && s.url)?.url ?? d.sources.find((s) => s.url)?.url;
    try {
      const { recipe, notes } = await propose(join(sheets, f), profile, { re: d.ts.re, fs: d.ts.fs, level: expectedLevel(d, "2.83V/1m"), model: d.model, type: d.type });
      for (const note of notes) report.push(`${short}: ${note}`);
      if (!recipe || !url) continue;
      // Keep what already traced: the old response (and its angles) or impedance chart stays when the entry has that curve.
      const next = { url, retrieved: today, ...recipe } as DriverRecipe;
      // A recipe read another way than the old one (the page's pasted-in images now, the page render then) can't share its charts: it stands whole.
      const sameWay = !!have?.raster === !!next.raster;
      if (have && !redo && sameWay && (have.page ?? 1) === (next.page ?? 1)) {
        if (t?.frd && have.spl) (next.spl = have.spl), (next.off = have.off), (next.ref = have.ref ?? next.ref), (next.sensitivity_db = have.sensitivity_db ?? next.sensitivity_db);
        if (t?.zma && have.impedance) next.impedance = have.impedance;
      } else if (have && !redo && sameWay) continue;
      file.drivers[short] = next;
      n++;
    } catch (e) {
      report.push(`${short}: ${String(e).slice(0, 120)}`);
    }
  }
  await closeOcr();
  writeFileSync(path, JSON.stringify(file, null, 1) + "\n");
  console.log(`${brand}: ${n} recipe(s) proposed.`);
  for (const line of report) console.log(`  - ${line}`);
}

if (process.argv[1] && /traces-propose\.ts$/.test(process.argv[1])) await main();

export type { ChartRecipe };
