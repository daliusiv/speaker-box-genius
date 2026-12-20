/**
 * The cut list and workshop pack as a real PDF (#1252, decided A): what the print view lays out,
 * turned into jsPDF calls. This file is the pure part (no DOM): positioned items in CSS px on one
 * long column, cut into A4 pages where nothing is split, then drawn. `pdfExport.ts` collects the
 * items from the laid-out print view; tests feed them directly.
 */
import type { jsPDF } from "jspdf";

export type Rgb = readonly [number, number, number];

/** One thing to draw, in CSS px from the top-left of the column. Text `y` is its baseline, `w` its width on the screen. */
export type PdfItem =
  | { kind: "text"; x: number; y: number; top: number; bottom: number; text: string; size: number; bold: boolean; color: Rgb; w?: number }
  /** `end`: a box's bottom edge, drawn on the page its box ends on when it falls on a page end. */
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; width: number; color: Rgb; end?: boolean }
  | { kind: "svg"; x: number; y: number; w: number; h: number; el: Element }
  | { kind: "image"; x: number; y: number; w: number; h: number; data: string };

/** Ranges that must not be cut by a page end, and where a new page must start. */
export type PdfFlow = { keep: { top: number; bottom: number }[]; breaks: number[] };

/** A4 portrait with 10 mm margins, as the browser's print dialog lays it out by default. */
export const PAGE = { w_mm: 210, h_mm: 297, margin_mm: 10 } as const;
/** CSS px per mm (96 dpi). */
export const PX_PER_MM = 96 / 25.4;
/** The column width the print view is laid out at. */
export const COLUMN_PX = Math.round((PAGE.w_mm - 2 * PAGE.margin_mm) * PX_PER_MM);
const PAGE_PX = (PAGE.h_mm - 2 * PAGE.margin_mm) * PX_PER_MM;

/** Where each page starts and ends on the column: forced breaks first, then no cut through a kept range. */
export function paginate(total: number, flow: PdfFlow, pageH = PAGE_PX): [number, number][] {
  const breaks = [...new Set(flow.breaks.filter((b) => b > 0.5 && b < total))].sort((a, b) => a - b);
  const pages: [number, number][] = [];
  let start = 0;
  while (start < total - 0.5) {
    let end = Math.min(start + pageH, total);
    const forced = breaks.find((b) => b > start + 0.5 && b <= end);
    if (forced !== undefined) end = forced;
    else if (end < total) {
      // Move the end up to the top of anything it would cut (that starts on this page and fits on one).
      for (let moved = true; moved; ) {
        moved = false;
        for (const k of flow.keep) {
          if (k.top > start + 0.5 && k.top < end - 0.5 && k.bottom > end + 0.5 && k.bottom - k.top <= pageH) {
            end = k.top;
            moved = true;
          }
        }
      }
    }
    pages.push([start, end]);
    start = end;
  }
  return pages.length ? pages : [[0, total]];
}

/** Characters Inter 3's TTF has no glyph for, drawn as the nearest one it has. */
const SWAP: Record<string, string> = { "⌀": "Ø" };
const glyphs = (s: string) => s.replace(/[⌀]/g, (c) => SWAP[c] ?? c);

/**
 * Draw the items on A4 pages. `fonts` are base64 TTFs (regular and bold, registered as "Inter");
 * `svg` draws an SVG element (svg2pdf.js), left out where there is none (tests).
 */
export async function drawPdf(
  doc: jsPDF,
  items: readonly PdfItem[],
  flow: PdfFlow,
  total: number,
  fonts: { regular: string; bold: string } | null,
  svg?: (el: Element, x: number, y: number, w: number, h: number) => Promise<unknown>,
): Promise<void> {
  if (fonts) {
    doc.addFileToVFS("Inter-Regular.ttf", fonts.regular);
    doc.addFont("Inter-Regular.ttf", "Inter", "normal");
    doc.addFileToVFS("Inter-Bold.ttf", fonts.bold);
    doc.addFont("Inter-Bold.ttf", "Inter", "bold");
  }
  const family = fonts ? "Inter" : "helvetica";
  const mm = (px: number) => px / PX_PER_MM;
  const m = PAGE.margin_mm;
  const pages = paginate(total, flow);
  for (let p = 0; p < pages.length; p++) {
    const [a, b] = pages[p]!;
    if (p > 0) doc.addPage();
    const Y = (y: number) => m + mm(y - a);
    const on = (top: number) => top >= a - 0.5 && top < b - 0.5;
    for (const it of items) {
      if (it.kind === "line") {
        // Clipped to the page, so a cell border going over a page end is drawn on both.
        if (it.end && it.y1 === it.y2) {
          if (!(it.y1 > a + 0.5 && it.y1 <= b + 0.5)) continue;
          doc.setDrawColor(...it.color);
          doc.setLineWidth(mm(it.width));
          doc.line(m + mm(it.x1), Y(Math.min(it.y1, b)), m + mm(it.x2), Y(Math.min(it.y1, b)));
          continue;
        }
        const y1 = Math.max(Math.min(it.y1, it.y2), a);
        const y2 = Math.min(Math.max(it.y1, it.y2), b);
        if (y2 < y1 || (it.y1 === it.y2 && !on(it.y1))) continue;
        doc.setDrawColor(...it.color);
        doc.setLineWidth(mm(it.width));
        doc.line(m + mm(it.x1), Y(y1), m + mm(it.x2), Y(it.y1 === it.y2 ? y1 : y2));
      } else if (it.kind === "text") {
        if (!on(it.top)) continue;
        doc.setFont(family, it.bold ? "bold" : "normal");
        doc.setFontSize(it.size * 0.75);
        doc.setTextColor(...it.color);
        // Some characters (²) are wider in the PDF's font than on the screen: the run is closed up to its
        // width there, so it doesn't run into the text after it (#1664).
        const str = glyphs(it.text);
        const over = it.w === undefined ? 0 : doc.getTextWidth(str) - mm(it.w);
        doc.text(str, m + mm(it.x), Y(it.y), { baseline: "alphabetic", ...(over > mm(0.5) ? { charSpace: -over / str.length } : {}) });
      } else if (it.kind === "svg") {
        if (on(it.y) && svg) await svg(it.el, m + mm(it.x), Y(it.y), mm(it.w), mm(it.h));
      } else if (on(it.y)) {
        doc.addImage(it.data, "PNG", m + mm(it.x), Y(it.y), mm(it.w), mm(it.h));
      }
    }
  }
}
