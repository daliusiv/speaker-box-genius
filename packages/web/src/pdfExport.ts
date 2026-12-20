/**
 * Save the print view (the cut list, or the workshop pack and the cut list) as a .pdf file (#1252,
 * decided A, 7 Dec): the same pages the print dialog showed, now a download like the other exports.
 * Loaded only when a PDF is exported (jsPDF, svg2pdf.js and the font stay out of the main bundle).
 *
 * The copy is laid out in a hidden frame with the app's styles and its print rules, at the A4
 * column width; its text, cell borders and drawings are then copied onto the pages by position, so
 * the drawings stay vector and the text stays text.
 */
import { jsPDF } from "jspdf";
import { svg2pdf } from "svg2pdf.js";
import regularUrl from "inter-font/ttf/Inter-Regular.ttf?url";
import boldUrl from "inter-font/ttf/Inter-Bold.ttf?url";
import { downloadBlob } from "./formats/download.ts";
import { safeName } from "./formats/types.ts";
import { COLUMN_PX, drawPdf, type PdfFlow, type PdfItem, type Rgb } from "./pdfLayout.ts";

/** The app's print rules (`@media print`), to apply in the frame where print isn't the medium. */
function printRules(): string {
  const out: string[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSMediaRule && /\bprint\b/.test(r.conditionText)) for (const x of Array.from(r.cssRules)) out.push(x.cssText);
      else if (r instanceof CSSMediaRule || r instanceof CSSSupportsRule) walk(r.cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // A sheet from another origin: nothing of ours in it.
    }
  }
  return out.join("\n");
}

const rgb = (c: string): Rgb | null => {
  const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/.exec(c);
  if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

/**
 * Light text on the white page, darkened as the browser's print does (its economy colours), so
 * grey lines read as they did on paper.
 */
const ink = (c: Rgb): Rgb => {
  const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  return lum > 0.2 ? [Math.round(c[0] * 0.55), Math.round(c[1] * 0.55), Math.round(c[2] * 0.55)] : c;
};

/** Lay the copy out in a hidden frame; resolves once its fonts are in. */
async function frameFor(root: HTMLElement): Promise<{ frame: HTMLIFrameElement; doc: Document; root: HTMLElement }> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${COLUMN_PX}px;height:2000px;border:0;visibility:hidden`;
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((e) => e.outerHTML)
    .join("");
  doc.open();
  doc.write(`<!doctype html><html><head><base href="${location.href}">${styles}<style>${printRules()}</style></head><body class="print-build" style="margin:0;background:#fff"></body></html>`);
  doc.close();
  const copy = doc.importNode(root, true) as HTMLElement;
  doc.body.appendChild(copy);
  await Promise.all(Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map((l) => (l.sheet ? null : new Promise((ok) => ((l.onload = ok), (l.onerror = ok))))));
  await doc.fonts?.ready;
  return { frame, doc, root: copy };
}

const SVG_STYLE = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "font-size", "font-weight", "text-anchor", "dominant-baseline", "visibility", "display"] as const;

/** A drawing with its CSS (classes, CSS variables) written onto each element, as svg2pdf.js reads attributes. */
function inlineSvg(el: SVGSVGElement, win: Window): SVGSVGElement {
  const copy = el.cloneNode(true) as SVGSVGElement;
  const from = [el, ...Array.from(el.querySelectorAll("*"))];
  const to = [copy, ...Array.from(copy.querySelectorAll("*"))];
  from.forEach((src, k) => {
    const cs = win.getComputedStyle(src);
    const dst = to[k]!;
    for (const p of SVG_STYLE) {
      const v = cs.getPropertyValue(p);
      // Only Inter's normal and bold are in the file: 600 and up is bold, as for the page's text below
      // (a weight the PDF doesn't have falls back to Times, which has no Ω).
      if (v) dst.setAttribute(p, p === "font-weight" ? (Number(v) >= 600 ? "700" : "400") : v);
    }
    // color-mix() computes to color(srgb r g b / a), which svg2pdf.js doesn't read: rgb() and an opacity.
    for (const p of ["fill", "stroke"] as const) {
      const c = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(cs.getPropertyValue(p));
      if (!c) continue;
      dst.setAttribute(p, `rgb(${[c[1], c[2], c[3]].map((x) => Math.round(Number(x) * 255)).join(",")})`);
      const a = c[4] === undefined ? 1 : Number(c[4]);
      dst.setAttribute(`${p}-opacity`, String(a * Number(cs.getPropertyValue(`${p}-opacity`) || 1)));
    }
    if (src.tagName === "text" || src.tagName === "tspan") dst.setAttribute("font-family", "Inter");
  });
  // Labels with a halo (paint-order: stroke): svg2pdf.js would stroke over the letters, so the halo
  // becomes a copy drawn first and the label keeps only its fill.
  from.forEach((src, k) => {
    const dst = to[k]!;
    if (src.tagName !== "text" || !/^stroke/.test(win.getComputedStyle(src).paintOrder)) return;
    const stroke = dst.getAttribute("stroke");
    if (!stroke || stroke === "none") return;
    const halo = dst.cloneNode(true) as Element;
    halo.setAttribute("fill", stroke);
    dst.parentNode?.insertBefore(halo, dst);
    dst.setAttribute("stroke", "none");
  });
  const r = el.getBoundingClientRect();
  copy.setAttribute("width", String(r.width));
  copy.setAttribute("height", String(r.height));
  return copy;
}

/** Everything on the laid-out copy, by position on one long column. */
function collect(doc: Document, root: HTMLElement): { items: PdfItem[]; flow: PdfFlow; total: number } {
  const win = doc.defaultView!;
  const o = root.getBoundingClientRect();
  const X = (x: number) => x - o.left;
  const Y = (y: number) => y - o.top;
  const items: PdfItem[] = [];
  const flow: PdfFlow = { keep: [], breaks: [] };
  const shown = (e: Element) => {
    const cs = win.getComputedStyle(e);
    return cs.display !== "none" && cs.visibility !== "hidden";
  };
  // Boxes: backgrounds, borders, rows kept whole, page breaks.
  for (const e of [root, ...Array.from(root.querySelectorAll("*"))]) {
    if (e.closest("svg") || !shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const cs = win.getComputedStyle(e);
    const x = X(r.left);
    const y = Y(r.top);
    if (cs.breakBefore === "page" || cs.pageBreakBefore === "always") flow.breaks.push(y);
    if (e.tagName === "TR" || cs.breakInside === "avoid" || e.tagName === "IMG" || e.tagName === "CANVAS") flow.keep.push({ top: y, bottom: y + r.height });
    // No backgrounds, as the print dialog's default (dark card heads would come out as black bars).
    const side = (w: string, style: string, color: string, x1: number, y1: number, x2: number, y2: number, end = false) => {
      const width = parseFloat(w);
      const c = rgb(color);
      if (width > 0 && style !== "none" && style !== "hidden" && c) items.push({ kind: "line", x1, y1, x2, y2, width, color: c, ...(end ? { end } : {}) });
    };
    side(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, x, y, x + r.width, y);
    side(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor, x, y + r.height, x + r.width, y + r.height, true);
    side(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor, x, y, x, y + r.height);
    side(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor, x + r.width, y, x + r.width, y + r.height);
    if (e.tagName === "CANVAS") {
      try {
        items.push({ kind: "image", x, y, w: r.width, h: r.height, data: (e as HTMLCanvasElement).toDataURL("image/png") });
      } catch {
        // A canvas that can't be read: left out.
      }
    }
  }
  // Drawings (outermost SVGs only), vector.
  for (const s of Array.from(root.querySelectorAll("svg"))) {
    if (s.parentElement?.closest("svg") || !shown(s)) continue;
    const r = s.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    items.push({ kind: "svg", x: X(r.left), y: Y(r.top), w: r.width, h: r.height, el: inlineSvg(s as SVGSVGElement, win) });
    flow.keep.push({ top: Y(r.top), bottom: Y(r.bottom) });
  }
  // Text, line by line as the browser wrapped it.
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest("svg, script, style") || !n.textContent?.trim()) continue;
    const cs = win.getComputedStyle(parent);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const size = parseFloat(cs.fontSize);
    const bold = Number(cs.fontWeight) >= 600;
    const color = ink(rgb(cs.color) ?? [0, 0, 0]);
    const tf = cs.textTransform;
    const text = n.textContent;
    let seg: { x: number; right: number; top: number; bottom: number; text: string } | null = null;
    const flush = () => {
      if (seg && seg.text.trim()) {
        const t = tf === "uppercase" ? seg.text.toUpperCase() : tf === "lowercase" ? seg.text.toLowerCase() : seg.text;
        // Baseline: the line box's bottom less Inter's descent (0.242 em).
        items.push({ kind: "text", x: seg.x, y: seg.bottom - 0.242 * size, top: seg.top, bottom: seg.bottom, text: t.replace(/\s+/g, " "), size, bold, color, w: seg.right - seg.x });
        flow.keep.push({ top: seg.top, bottom: seg.bottom });
      }
      seg = null;
    };
    for (let i = 0; i < text.length; i++) {
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const r = range.getClientRects()[0];
      const ch = text[i]!;
      if (!r || (r.width === 0 && /\s/.test(ch))) continue;
      const top = Y(r.top);
      if (!seg || Math.abs(top - seg.top) > size * 0.5) {
        flush();
        // A space that starts a run has its own width when the text goes on from the run before ("1.15 m²" + " of panels"); at a line's start it has none.
        seg = { x: X(r.left), top, right: X(r.right), bottom: Y(r.bottom), text: "" };
      }
      seg.text += ch;
      seg.right = X(r.right);
    }
    flush();
  }
  return { items, flow, total: Math.max(o.height, ...items.map((i) => ("h" in i ? i.y + i.h : i.kind === "text" ? i.bottom : Math.max(i.y1, i.y2)))) };
}

const base64 = async (url: string) => {
  const bytes = new Uint8Array(await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The print view's copy (`#print-root`, built by BuildSheet) as a PDF file. */
export async function printViewPdf(root: HTMLElement): Promise<Blob> {
  const [regular, bold, laid] = await Promise.all([base64(regularUrl), base64(boldUrl), frameFor(root)]);
  try {
    const { items, flow, total } = collect(laid.doc, laid.root);
    const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
    // svg2pdf.js reads styles from the element's document: lay each drawing out in the frame while it draws.
    await drawPdf(pdf, items, flow, total, { regular, bold }, async (el, x, y, w, h) => {
      laid.doc.body.appendChild(el);
      try {
        await svg2pdf(el, pdf, { x, y, width: w, height: h });
      } finally {
        el.remove();
      }
    });
    return pdf.output("blob");
  } finally {
    laid.frame.remove();
  }
}

/** Save the print view as `<project>.pdf` (the workshop pack: `<project> workshop pack.pdf`); returns the file name. */
export async function savePrintView(root: HTMLElement, project: string, pack: boolean): Promise<string> {
  const name = `${safeName(project)}${pack ? " workshop pack" : ""}.pdf`;
  downloadBlob(await printViewPdf(root), name);
  return name;
}
