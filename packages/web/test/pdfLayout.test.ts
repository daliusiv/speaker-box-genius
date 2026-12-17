import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jsPDF } from "jspdf";
import { drawPdf, paginate, type PdfItem } from "../src/pdfLayout.ts";

const text = (y: number, s: string, size = 14): PdfItem => ({ kind: "text", x: 0, y: y + size, top: y, bottom: y + size * 1.2, text: s, size, bold: false, color: [0, 0, 0] });

// #1252: the cut list is saved as a real PDF, not sent to the print dialog.
test("cut list PDF: a PDF file with the cut list's text", async () => {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: false });
  const items = [text(0, "Cut list for My speaker"), text(30, "Front and back"), { kind: "line", x1: 0, y1: 50, x2: 700, y2: 50, width: 1, color: [0, 0, 0] } as PdfItem];
  await drawPdf(doc, items, { keep: [], breaks: [] }, 60, null);
  const pdf = doc.output();
  assert.ok(pdf.startsWith("%PDF-"));
  assert.match(pdf, /\(Cut list for My speaker\) Tj/);
  assert.match(pdf, /\(Front and back\) Tj/);
});

test("cut list PDF: Inter embedded, and the pages break where the print view does", async () => {
  const font = (f: string) => readFileSync(new URL(`../node_modules/inter-font/ttf/${f}`, import.meta.url)).toString("base64");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  // A forced break (the workshop pack's next page) and a long column: three pages.
  await drawPdf(doc, [text(0, "Workshop pack"), text(500, "Cut list ⌀ 12 × 30 µm"), text(1600, "Sheet 2")], { keep: [], breaks: [500] }, 1700, { regular: font("Inter-Regular.ttf"), bold: font("Inter-Bold.ttf") });
  assert.equal(doc.getNumberOfPages(), 3);
  assert.match(doc.output(), /\/BaseFont \/[A-Z+]*Inter/);
});

test("pages: a page never ends inside a kept range (a table row, a drawing, a text line)", () => {
  const H = 1000;
  assert.deepEqual(paginate(2500, { keep: [], breaks: [] }, H), [[0, 1000], [1000, 2000], [2000, 2500]]);
  // A row from 980 to 1020 starts the second page.
  assert.deepEqual(paginate(1500, { keep: [{ top: 980, bottom: 1020 }], breaks: [] }, H), [[0, 980], [980, 1500]]);
  // A forced break wins; a range taller than a page is cut.
  assert.deepEqual(paginate(1500, { keep: [{ top: 100, bottom: 1400 }], breaks: [300] }, H), [[0, 300], [300, 1300], [1300, 1500]]);
});
