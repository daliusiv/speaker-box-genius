/**
 * The tracer's picture: a chart image (a file or a pasted screenshot) drawn into a canvas, as the pixels
 * the engine traces and a URL to show it. Everything stays in this browser.
 */
import type { Pixels } from "@sbg/engine";

export interface TraceImage {
  name: string;
  pixels: Pixels;
  /** An object URL of the drawn picture (revoke with `dropImage`). */
  url: string;
  /** The same source cut to a part of this picture (fractions 0–1), drawn afresh: a PDF re-renders it sharper. */
  crop?: (r: Rect) => Promise<TraceImage>;
}

/** A part of a picture, as fractions of its width and height. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Wider pictures are scaled down to this: plenty for a chart, and tracing stays fast. */
export const MAX_WIDTH = 2000;
/** The most pixels a traced picture or PDF page is read at. */
export const MAX_PIXELS = 16_000_000;

/** Image types the tracer takes. */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif";

/** Everything the tracer opens: pictures and PDF datasheets. */
export const TRACE_ACCEPT = `${IMAGE_ACCEPT},application/pdf,.pdf`;

export const isPdf = (f: Blob & { name?: string }) => f.type === "application/pdf" || /\.pdf$/i.test(f.name ?? "");

/** A file made by the tracer: its name says so ("<driver> traced.frd"). */
export const isTraced = (name: string | null | undefined) => !!name && /traced\.(frd|zma)$/i.test(name);

export const isImage = (f: Blob & { name?: string }) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif)$/i.test(f.name ?? "");

/** Draws a picture source into a canvas no wider than MAX_WIDTH and reads its pixels. */
export async function fromCanvasSource(name: string, src: CanvasImageSource & { width: number; height: number }): Promise<TraceImage> {
  // Width and area both: a narrow, very tall picture would pass the width alone and take hundreds of MB.
  const k = Math.min(1, MAX_WIDTH / src.width, Math.sqrt(MAX_PIXELS / (src.width * src.height)));
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't read pictures");
  // A transparent picture (a PNG chart) is read as on white, as the chart's page would be.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't draw the picture");
  return { name, pixels: { width: w, height: h, data: data.data }, url: URL.createObjectURL(blob) };
}

/** A picture file or a pasted image; `area` cuts it first. */
export async function imageFromFile(f: Blob & { name?: string }, area?: Rect): Promise<TraceImage> {
  let bmp: ImageBitmap;
  try {
    const whole = await createImageBitmap(f);
    if (!area) bmp = whole;
    else {
      const sx = Math.round(area.x * whole.width);
      const sy = Math.round(area.y * whole.height);
      bmp = await createImageBitmap(whole, sx, sy, Math.max(1, Math.round(area.w * whole.width)), Math.max(1, Math.round(area.h * whole.height)));
      whole.close();
    }
  } catch {
    throw new Error("Couldn't open this picture: try a PNG or JPG");
  }
  try {
    const img = await fromCanvasSource(f.name || "pasted image", bmp);
    // Crops of a crop: map the new rectangle back onto the original.
    return { ...img, crop: (r) => imageFromFile(f, area ? inside(area, r) : r) };
  } finally {
    bmp.close();
  }
}

/** Rectangle `r` (fractions of `outer`) as fractions of what `outer` is part of. */
export function inside(outer: Rect, r: Rect): Rect {
  return { x: outer.x + r.x * outer.w, y: outer.y + r.y * outer.h, w: r.w * outer.w, h: r.h * outer.h };
}

/** An open PDF datasheet: its pages as thumbnails, and any page (or part of one) as a picture to trace. */
export interface PdfDoc {
  name: string;
  pages: number;
  thumb: (page: number) => Promise<string>;
  render: (page: number, area?: Rect) => Promise<TraceImage>;
  close: () => void;
}

/** The most pages offered: a datasheet is a few pages; a catalogue isn't what the tracer is for. */
export const MAX_PAGES = 24;

/**
 * Opens a PDF with pdf.js, loaded only now (its own chunk and worker). Pages render on white; a crop
 * re-renders that part of the page at up to MAX_WIDTH px wide, so a small chart on a big page stays sharp.
 */
export async function openPdf(f: Blob & { name?: string }): Promise<PdfDoc> {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  let task: ReturnType<typeof pdfjs.getDocument> | undefined;
  try {
    task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
    doc = await task.promise;
  } catch (e) {
    const pw = (e as { name?: string }).name === "PasswordException";
    throw new Error(pw ? "This PDF has a password: save the chart's page as a picture instead" : "Couldn't open this PDF: save the chart as a picture instead");
  }
  const name = f.name || "datasheet.pdf";
  const draw = async (n: number, width: number, area: Rect = { x: 0, y: 0, w: 1, h: 1 }) => {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(8, width / (base.width * area.w), Math.sqrt(MAX_PIXELS / (base.width * area.w * base.height * area.h)));
    const viewport = page.getViewport({ scale, offsetX: -area.x * base.width * scale, offsetY: -area.y * base.height * scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(base.width * area.w * scale));
    canvas.height = Math.max(1, Math.round(base.height * area.h * scale));
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    return canvas;
  };
  const render = async (n: number, area?: Rect): Promise<TraceImage> => {
    const img = await fromCanvasSource(`${name} p. ${n}`, await draw(n, MAX_WIDTH, area));
    return { ...img, crop: (r) => render(n, area ? inside(area, r) : r) };
  };
  return {
    name,
    pages: Math.min(doc.numPages, MAX_PAGES),
    thumb: async (n) => (await draw(n, 160)).toDataURL("image/png"),
    render,
    close: () => void task?.destroy(),
  };
}

/**
 * Jobs of which only the newest counts (opening a file, a page, a crop): each `start()` gives a
 * check that stays true until a newer job starts, so a slow one can't land over a newer one.
 */
export function newestOnly(): { start: () => () => boolean; drop: () => void } {
  let n = 0;
  return {
    start: () => {
      const mine = ++n;
      return () => mine === n;
    },
    /** No job counts any more (the sheet closed). */
    drop: () => void ++n,
  };
}

export function dropImage(img: TraceImage | null): void {
  if (img) URL.revokeObjectURL(img.url);
}
