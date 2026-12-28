/**
 * Lowther importer.
 *
 * Lowther gave permission (Martin Thornton, Lowther Loudspeaker Systems Ltd, 8 Dec 2026) to
 * show their published T/S parameters, credited to Lowther with a link to each product page;
 * see docs/data-permissions.md. They have no spreadsheet. Run by hand (Lowther import
 * workflow) when Lowther updates its range:
 *
 *   node … lowther.ts                 read lowtherloudspeakers.com and update drivers/lowther/
 *   node … lowther.ts --dry-run       report only
 *   node … lowther.ts --pages DIR     use pages already read by fetch-pages.ts
 *
 * Each drive unit's page links a "Download Full T/S Parameters" PDF (DATS v3 measurements):
 * one block per version, headed "PM6C 8 Ohm Aluminium", with two rows of seven values:
 *   Revc (Ohm) · Fs (Hz) · Sd (m M²) · Vas (Ltr) · Cms (u M/N) · Mmd (g) · Mms (g)
 *   BL (T·M) · Qms · Qes · Qts · Levc (u H) · No (%) · SPLo (dB)
 * Sd is in thousandths of a m² (21.000 → 210 cm²), Cms in µm/N and Levc in µH. Every version
 * (impedance × voice-coil wire) becomes its own entry, "PM6C Concert Silver (15 Ω)".
 * The collection pages' model cards have no links (only PM6C's page is in the sitemap), so the
 * crawl also reads the sitemap and tries the page and sheet each card's picture points to
 * (`guesses`); addresses that don't exist are listed in the report.
 * Needs `pdftotext` (poppler-utils).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appendReport, importRows, pagesFor, type SavedPage, type SheetRow } from "./site-sheet.ts";
import type { Target } from "./fetch-pages.ts";

export const SITE = "https://www.lowtherloudspeakers.com";
export const COLLECTIONS = ["concert", "sinfonia", "philharmonic"];
export const TARGET: Target = {
  name: "lowther",
  start: [
    ...COLLECTIONS.map((c) => `${SITE}/collection/${c}`),
    `${SITE}/products`,
    `${SITE}/build-a-lowther`,
    `${SITE}/collection/decoding-lowther-driver-data`,
    `${SITE}/sitemap.xml`,
  ],
  follow: `^https://(www\\.)?lowtherloudspeakers\\.com/(collection/(${COLLECTIONS.join("|")})|product)/[a-z0-9-]+/?$`,
  pdf: "lowtherloudspeakers\\.com/images/drive-units/.*\\.pdf$|website-files\\.com/.*\\.pdf$",
  depth: 2,
  max: 200,
  expand: (html) => [...sitemapLocs(html), ...guesses(html)],
};
export const NOTE =
  "Values from Lowther's published T/S parameter sheets (lowtherloudspeakers.com), used with Lowther's permission (8 Dec 2026); the link is the product page, or the collection's page for a model without one. Not covered by CC BY-NC-SA 4.0 while the licence question is open: do not reuse outside Speaker Box Genius without Lowther's permission. See LICENSE-DATA.";
/** Lowther is under its own terms (LICENSE-DATA "Exceptions") until they confirm CC BY-NC-SA. */
export const LICENCE =
  "Not covered by CC BY-NC-SA 4.0. Values from the T/S parameter sheets on lowtherloudspeakers.com, used in Speaker Box Genius with Lowther's permission (8 Dec 2026). Do not reuse outside Speaker Box Genius without Lowther's permission.";

/** The <loc> addresses of a sitemap (nothing for an HTML page). */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The product page and T/S sheet each model card's picture points to. A card shows
 * `/images/drive-units/sinfonia-collection/gallery/PM6A-Sinfonia-transparent.webp`; PM6C's
 * page is `/collection/concert/pm6c` and its sheet `…/concert-collection/technical/PM6C%20Concert.pdf`.
 */
export function guesses(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/\/images\/drive-units\/([a-z-]+)-collection\/gallery\/([A-Z]{1,3}\d+[A-Z]?)[-_.]/gi)) {
    const c = m[1]!.toLowerCase();
    const model = m[2]!.toUpperCase();
    if (!COLLECTIONS.includes(c)) continue;
    out.add(`${SITE}/collection/${c}/${model.toLowerCase()}`);
    out.add(`${SITE}/images/drive-units/${c}-collection/technical/${encodeURIComponent(`${model} ${cap(c)}`)}.pdf`);
  }
  return [...out];
}

/** Addresses the crawl tried that didn't answer 200 (from its index.json), for the report. */
export function misses(index: { url: string; status: number | string }[]): string[] {
  return index.filter((x) => x.status !== 200).map((x) => `${x.url}: ${typeof x.status === "number" ? `HTTP ${x.status}` : x.status}`);
}

/** The values a sheet prints for one version, in its order. */
const FIELDS = ["re", "fs", "sd", "vas", "cms", "mmd", "mms", "bl", "qms", "qes", "qts", "le", "no", "spl"] as const;
type Values = Record<(typeof FIELDS)[number], number>;

export interface Version {
  /** "PM6C", as the block's heading names it. */
  base: string;
  ohms: number;
  /** "Aluminium", "Silver"… */
  coil: string;
  values: Values;
}

/** "PM6C 8 Ohm Aluminium" → base, impedance and voice-coil wire. */
export function parseHeading(line: string): { base: string; ohms: number; coil: string } | undefined {
  const m = line.trim().match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*Ohms?\s+([A-Za-z]+)$/i);
  if (!m) return undefined;
  const coil = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
  return { base: m[1]!.trim(), ohms: Number(m[2]), coil };
}

/** The decimal values in a block ("1,061.000" → 1061). Whole numbers (model names, "8 Ohm") aren't values. */
export function decimals(s: string): number[] {
  return [...s.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+\.\d+|\d+\.\d+)(?![\d.])/g)].map((m) => Number(m[1]!.replace(/,/g, "")));
}

/** Every version on a sheet (`pdftotext` text), and the blocks that couldn't be read. */
export function parseSheet(text: string): { versions: Version[]; skipped: string[] } {
  const versions: Version[] = [];
  const skipped: string[] = [];
  const starts = [...text.matchAll(/Revc\s*\(Ohm\)/gi)].map((m) => m.index!);
  starts.forEach((at, i) => {
    const before = text.slice(i ? starts[i - 1]! : 0, at).split("\n");
    const heading = before.map(parseHeading).filter((h) => h !== undefined).pop();
    const block = text.slice(at, starts[i + 1] ?? text.length);
    // The values come before the next version's heading, which has no decimals.
    const nums = decimals(block).slice(0, FIELDS.length);
    if (!heading) return skipped.push(`block ${i + 1}: no "<model> <n> Ohm <coil>" heading`);
    if (nums.length < FIELDS.length) return skipped.push(`${heading.base} ${heading.ohms} Ohm ${heading.coil}: ${nums.length} of ${FIELDS.length} values`);
    versions.push({ ...heading, values: Object.fromEntries(FIELDS.map((f, k) => [f, nums[k]!])) as Values });
  });
  return { versions, skipped };
}

/** "…/technical/PM6C%20Concert.pdf" → "PM6C Concert"; "…/65d778e53cd3c607ecd01fae_EX3.pdf" → "EX3". */
export function nameOfPdf(url: string): string {
  const file = decodeURIComponent(url.split("/").pop() ?? "").replace(/\.pdf$/i, "");
  return file.replace(/^[0-9a-f]{20,}_/i, "").replace(/[-_]+/g, " ").trim();
}

/** The collection a page belongs to ("…/collection/sinfonia/pm6a" → "Sinfonia"). */
export function collectionOf(url: string | undefined): string | undefined {
  const c = url?.match(/\/collection\/([a-z]+)\//)?.[1];
  return c && COLLECTIONS.includes(c) ? c.charAt(0).toUpperCase() + c.slice(1) : undefined;
}

/** The model's name: the PDF's own name when it starts with the heading's model, plus its collection. */
export function modelName(base: string, pdfUrl: string, from: string | undefined): string {
  const file = nameOfPdf(pdfUrl);
  let name = file.toUpperCase().startsWith(base.toUpperCase()) ? file : base;
  const col = collectionOf(from);
  if (col && !new RegExp(`\\b${col}\\b`, "i").test(name)) name = `${name} ${col}`;
  return name;
}

/** Lowther drive units are 8" (Sd 210 cm²) or 5" (Sd ~105 cm²). */
export function sizeOf(sdCm2: number): number | undefined {
  if (sdCm2 >= 150) return 8;
  if (sdCm2 >= 60) return 5;
  return undefined;
}

/**
 * The model's own page among the pages that answered ("PM6C" read from `…/collection/concert` →
 * `…/collection/concert/pm6c`): the permission asks for a link to each product page, and a sheet
 * is often reached from the collection page, before the model's page is read. Else `from`.
 */
export function productPage(base: string, from: string | undefined, read: Set<string>): string | undefined {
  const c = from?.match(/\/collection\/([a-z]+)(?:\/|$)/)?.[1];
  const own = `${SITE}/collection/${c}/${base.toLowerCase()}`;
  return c && read.has(own) ? own : from;
}

export function rowOf(v: Version, pdfUrl: string, from: string | undefined): SheetRow {
  const sd = v.values.sd * 10; // thousandths of a m² → cm²
  const size = sizeOf(sd);
  const page = from && /lowtherloudspeakers\.com\/(collection|product)\//.test(from) ? from : pdfUrl;
  return {
    model: `${modelName(v.base, pdfUrl, from)} ${v.coil} (${v.ohms} Ω)`,
    url: page,
    kind: "full range",
    ...(size ? { size_in: size } : {}),
    impedance: v.ohms,
    re: v.values.re,
    fs: v.values.fs,
    sd_cm2: sd,
    vas_l: v.values.vas,
    cms_mm_per_n: v.values.cms / 1000,
    mms_g: v.values.mms,
    bl: v.values.bl,
    qms: v.values.qms,
    qes: v.values.qes,
    qts: v.values.qts,
    le_mh: v.values.le / 1000,
  };
}

/** Rows from the saved PDFs; a version found on two sheets is kept from the first (the site's own sheets first). */
export function rowsOf(pages: SavedPage[], textOfPdf: (path: string) => string): { rows: SheetRow[]; skipped: string[] } {
  const rows = new Map<string, SheetRow>();
  const skipped: string[] = [];
  const read = new Set(pages.filter((p) => !p.pdf).map((p) => p.url.replace(/\/$/, "")));
  const own = (p: SavedPage) => (/lowtherloudspeakers\.com\/images\//.test(p.url) ? 0 : 1);
  for (const p of pages.filter((x) => x.pdf).sort((a, b) => own(a) - own(b))) {
    let text: string;
    try {
      text = textOfPdf(p.path);
    } catch (e) {
      skipped.push(`${p.url}: couldn't read the PDF (${String(e).split("\n")[0]})`);
      continue;
    }
    const sheet = parseSheet(text);
    if (!sheet.versions.length && !sheet.skipped.length) continue; // not a T/S sheet (a press kit, a plan)
    skipped.push(...sheet.skipped.map((s) => `${s} ([sheet](${p.url}))`));
    for (const v of sheet.versions) {
      const row = rowOf(v, p.url, productPage(v.base, p.from, read));
      if (!rows.has(row.model)) rows.set(row.model, row);
    }
  }
  return { rows: [...rows.values()], skipped };
}

const pdfText = (path: string) => execFileSync("pdftotext", ["-enc", "UTF-8", path, "-"], { encoding: "utf8", maxBuffer: 16 << 20 });

async function main() {
  const args = process.argv.slice(2);
  const pages = await pagesFor(TARGET, args);
  const { rows, skipped } = rowsOf(pages, pdfText);
  const out = "tmp-import";
  const report = "lowther-import-report.md";
  if (!rows.length) console.error("No T/S sheets found: check the pages saved under tmp-import/lowther/ (the site may have moved its links).");
  const status = importRows(rows, ["--brand", "Lowther", "--note", NOTE, "--website", SITE, "--country", "GB", "--licence", LICENCE], { out, slug: "lowther", args: [...args, "--report", report], skipped });
  const index = join(out, "lowther", "index.json");
  const missed = args.includes("--pages") || !existsSync(index) ? [] : misses(JSON.parse(readFileSync(index, "utf8")));
  appendReport(report, "Not read from the website", [...skipped, ...missed]);
  process.exit(rows.length ? status : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
