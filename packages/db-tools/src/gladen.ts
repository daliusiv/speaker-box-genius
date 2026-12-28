/**
 * Gladen importer (car audio drivers).
 *
 * Gladen Europe gave permission (Patrick Gladen, 24 Nov 2026) to use the T/S parameters
 * published on gladen.com and in their datasheets, credited to GLADEN with links to the
 * product pages, and asked to be told about missing or inconsistent parameters: this
 * importer's report lists them. See docs/data-permissions.md. Run by hand (Gladen import
 * workflow) when Gladen updates its range:
 *
 *   node … gladen.ts                 read gladen.com and update drivers/gladen/
 *   node … gladen.ts --dry-run       report only
 *   node … gladen.ts --pages DIR     use pages already read by fetch-pages.ts
 *
 * The (German) product pages (new site, Dec 2026) have a "Technische Daten" section of titled
 * groups, each a list of labels and values with decimal commas: "Resonanzfrequenz Fs" / "56,2 Hz",
 * "Gleichstrom-Widerstand (Rdc)", or just "Qms". Two-way kits list their woofer's groups, then
 * the tweeter's: only the woofer's are read. A dual-voice-coil subwoofer's values may be for its
 * coils in series, in parallel or one coil alone ("Thiele-Small-Parameter je Schwingspule"): the
 * importer picks the reading whose Qes agrees with Fs, Mms, Bl and Re, and stores one-coil
 * values as the coils in series (Re and Bl doubled, Qes halved). Pages showing another model's
 * values, and tweeters, are left out and reported. A product already in the database keeps its
 * name there (the new site renamed some), found by its page's address.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appendReport, firstNumber, importRows, pagesFor, textOf, type SavedPage, type SheetRow } from "./site-sheet.ts";
import type { Target } from "./fetch-pages.ts";

export const SITE = "https://www.gladen.com";
export const TARGET: Target = {
  name: "gladen",
  start: [`${SITE}/de/gladen/gladen-lautsprecher`, `${SITE}/de/gladen/subwoofer`],
  follow: "^https://www\\.gladen\\.com/de/gladen/(gladen-lautsprecher|subwoofer)/(?!.*/feed/?$)",
  depth: 3,
  max: 400,
};
export const NOTE =
  "Values from the product pages on gladen.com, used with Gladen Europe's permission (24 Nov 2026); the link is the product page. Not covered by CC BY-NC-SA 4.0: do not reuse outside Speaker Box Genius without Gladen's permission. See LICENSE-DATA.";

export interface Specs {
  /** The groups' headings, up to a kit's tweeter. */
  heads: string[];
  /** Labels and values, in the page's order. */
  pairs: [label: string, value: string][];
}

/** The page's "Technische Daten" (undefined: it has none), without a kit's tweeter and crossover. */
export function specsOf(html: string): Specs | undefined {
  const sec = html.match(/<section\b[^>]*\bid="daten"[^>]*>([\s\S]*?)<\/section>/i)?.[1];
  if (sec === undefined) return undefined;
  const heads: string[] = [];
  const pairs: Specs["pairs"] = [];
  for (const m of sec.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>|<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    if (m[1] === undefined) pairs.push([textOf(m[2]!), textOf(m[3]!)]);
    else {
      const head = textOf(m[1]);
      if (/^Hochtöner/.test(head)) break;
      heads.push(head);
    }
  }
  return { heads, pairs };
}

/** The value beside a symbol: "Resonanzfrequenz Fs", "Gleichstrom-Widerstand (Rdc)" or just "Qms". */
const symbol = (s: Specs, names: string) => s.pairs.find(([l]) => new RegExp(`(?:^|[\\s(])(?:${names})\\)?$`).test(l))?.[1];
/** The value whose label starts with one of these words ("Schwingspule", not "Schwingspulenträger"). */
const labelled = (s: Specs, names: string) => s.pairs.find(([l]) => new RegExp(`^(?:${names})(?![\\wäöüß-])`).test(l))?.[1];
/** The number before a unit: "Ø 38 mm, Wickelhöhe 15,5 mm" → 38. */
const inUnit = (v: string | undefined, unit: string) => firstNumber(v?.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${unit}`))?.[1]);

/** Model numbers in a name ("ZETA ZW 200" → 200, "SIGMA SSW08" → 8, "GAMMA 165.2" → 165). */
const numbersOf = (s: string) => (s.match(/\d+(?:\.\d)?/g) ?? []).map((n) => Math.floor(Number(n)));

/** Nominal cone sizes in mm → inches, as car audio names them. */
const INCHES: Record<number, number> = { 50: 2, 70: 2.75, 80: 3, 100: 4, 130: 5.25, 165: 6.5, 200: 8 };

export interface Coils {
  coils: 1 | 2;
  impedance?: number;
  re?: number;
  bl?: number;
  qes?: number;
  note?: string;
}

/**
 * A DVC subwoofer: which reading the published values are. `perCoilRe` is one coil's Re. Picks series, parallel or one coil by Qes = 2π·Fs·Mms·Re/Bl².
 */
export function dvc(ohmsPerCoil: number, perCoilRe: number, bl: number | undefined, qes: number | undefined, fs: number | undefined, mmsG: number | undefined): Coils {
  const series = { coils: 2 as const, impedance: ohmsPerCoil * 2, re: perCoilRe * 2, bl, qes };
  if (bl === undefined || qes === undefined || fs === undefined || mmsG === undefined) return { ...series, note: "assumed measured in series (no Bl, Qes, Fs or Mms to check)" };
  const qesFor = (re: number) => (2 * Math.PI * fs * (mmsG / 1000) * re) / (bl * bl);
  const options = [
    { name: "series", re: perCoilRe * 2 },
    { name: "parallel", re: perCoilRe / 2 },
    { name: "one coil", re: perCoilRe },
  ].map((o) => ({ ...o, err: Math.abs(qesFor(o.re) / qes - 1) }));
  const best = options.sort((a, b) => a.err - b.err)[0]!;
  if (best.name === "series") return series;
  if (best.name === "parallel") return { coils: 2, impedance: ohmsPerCoil * 2, re: perCoilRe * 2, bl: bl * 2, qes, note: "published for the coils in parallel; stored for the coils in series (Bl doubled)" };
  return { coils: 2, impedance: ohmsPerCoil * 2, re: perCoilRe * 2, bl: bl * 2, qes: qes / 2, note: "published for one coil connected; stored for the coils in series (Re and Bl doubled, Qes halved)" };
}

export function parsePage(html: string, url: string): SheetRow | { skip: string } {
  const h1 = textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  // GLADEN writes its series in capitals (ZETA, SIGMA SSW10); the site's headings don't always.
  const model = (h1.replace(/^gladen\s+/i, "").replace(/\s+-\s+/g, "-").trim() || pageOf(url).split("/").pop()!).toUpperCase();
  const s = specsOf(html);
  // Values but no section to read them from: the layout changed on this page, so it's reported.
  if (!s) return { skip: /\bFs\b/.test(textOf(html)) ? `${model}: its page has T/S values in a layout this importer can't read (${url})` : `${model}: no technical data on its page (${url})` };
  const fsTxt = symbol(s, "Fs");
  const fs = firstNumber(fsTxt);
  if (fs === undefined) return { skip: `${model}: no T/S parameters on its page (${url})` };
  // A kit's groups name its woofer, any other product gives its article number ("GA-GW165"): a
  // different model number means the page shows another product's values.
  const own = numbersOf(model);
  const named = [...s.heads, labelled(s, "Art\\.-Nr\\.|Artikelnummer") ?? ""].filter((h) => numbersOf(h).length);
  if (own.length && named.length && !numbersOf(named.join(" ")).some((n) => own.includes(n))) return { skip: `${model}: its page lists the values of "${named[0]}" (${url})` };
  const qts = firstNumber(symbol(s, "Qts"));
  if (qts === undefined || fs > 400 || /kHz/.test(fsTxt!)) return { skip: `${model}: tweeter or no Qts (${url})` };
  const reTxt = symbol(s, "Re|Rdc");
  let re = firstNumber(reTxt);
  let bl = firstNumber(symbol(s, "Bl|BL"));
  const qesPage = firstNumber(symbol(s, "Qes"));
  let qes = qesPage;
  const mms = firstNumber(symbol(s, "Mms"));
  let coils: 1 | 2 = 1;
  let impedance = firstNumber(labelled(s, "Nennimpedanz"));
  let note: string | undefined;
  const dual = labelled(s, "Schwingspulen")?.match(/2\s*[×x]\s*(\d+(?:[.,]\d+)?)/);
  if (dual) {
    const perCoil = firstNumber(dual[1])!;
    // "3,26 Ω (Spulen in Reihe)", or "1,85 Ω je Schwingspule".
    const perCoilRe = re !== undefined && /in Reihe/.test(reTxt!) ? re / 2 : re;
    if (perCoilRe !== undefined) ({ coils, impedance, re, bl, qes, note } = dvc(perCoil, perCoilRe, bl, qes, fs, mms));
    else {
      coils = 2;
      impedance = perCoil * 2;
    }
  }
  const qms = firstNumber(symbol(s, "Qms"));
  const qtsOut = qes !== qesPage && qes !== undefined && qms !== undefined ? (qms * qes) / (qms + qes) : qts; // one-coil values restated for both coils
  const nominal = labelled(s, "Nenndurchmesser"); // "165 mm", "250 mm (10 Zoll)", "25 cm (10 Zoll)"
  const mm = inUnit(nominal, "mm");
  const size_in = inUnit(nominal, "Zoll") ?? (mm ? INCHES[mm] ?? Math.round((mm / 25.4) * 2) / 2 : INCHES[own[0]!]); // "SIGMA 165.2"
  const cms = symbol(s, "Cms");
  // "750 | 500 W" (max. | RMS), "100 W RMS / 175 W max", or a line for each: RMS is the lower one.
  const watts = s.pairs.filter(([l]) => /^Belastbarkeit/.test(l)).flatMap(([, v]) => v.match(/\d+/g) ?? []).map(Number);
  const cone = labelled(s, "Membran(?: Tieftöner)?");
  const surround = labelled(s, "Sicke");
  const frame = labelled(s, "Korb");
  return {
    model,
    url: pageOf(url),
    kind: /\/subwoofer\//.test(url) ? "subwoofer" : "woofer",
    ...(size_in ? { size_in } : {}),
    ...(impedance !== undefined ? { impedance } : {}),
    ...(coils === 2 ? { coils: 2, wiring: "series" } : {}),
    fs,
    qts: qtsOut,
    qes,
    qms,
    vas_l: firstNumber(symbol(s, "Vas")),
    cms_mm_per_n: cms === undefined ? undefined : firstNumber(cms)! / (/[µμ]m/.test(cms) ? 1000 : 1),
    re,
    bl,
    mms_g: mms,
    sd_cm2: firstNumber(symbol(s, "Sd")),
    xmax_mm: firstNumber(symbol(s, "Xmax")),
    pe_w: watts.length ? Math.min(...watts) : undefined,
    cutout_mm: firstNumber(labelled(s, "Ausschnitt|Einbauausschnitt|Einbaudurchmesser")),
    // Einbautiefe: the depth behind the mounting surface, so the mounting depth.
    depth_mm: firstNumber(labelled(s, "Einbautiefe")),
    frame_od_mm: firstNumber(labelled(s, "Außendurchmesser")),
    vc_mm: inUnit(labelled(s, "Schwingspule|Schwingspulendurchmesser"), "mm"), // some give inches only: 2" is nominal
    ...(cone ? { cone_material: cone } : {}),
    ...(surround ? { surround_material: surround } : {}),
    ...(frame ? { frame_material: frame } : {}),
    ...(note ? { note } : {}),
  } as SheetRow;
}

/** A page's address without the closing slash (the new site adds one). */
const pageOf = (url: string) => url.replace(/\/$/, "");

/** The names GLADEN's drivers have in the database, by their page's address. */
export function namesByPage(dir: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json") || f === "_brand.json") continue;
    const d = JSON.parse(readFileSync(join(dir, f), "utf8")) as { model: string; sources?: { url?: string }[] };
    const url = d.sources?.[0]?.url;
    if (url) names.set(pageOf(url), d.model);
  }
  return names;
}

export function rowsOf(pages: SavedPage[], names = new Map<string, string>()): { rows: SheetRow[]; skipped: string[]; notes: string[] } {
  const rows: SheetRow[] = [];
  const skipped: string[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    if (p.pdf || pageOf(p.url).split("/").length < 8) continue; // listing pages are one level up
    const r = parsePage(readFileSync(p.path, "utf8"), p.url);
    if ("skip" in r) {
      if (!/technical data on its page/.test(r.skip)) skipped.push(r.skip);
      continue;
    }
    r.model = names.get(String(r.url)) ?? r.model;
    const k = r.model.toLowerCase().replace(/\s+/g, "");
    if (seen.has(k)) continue;
    seen.add(k);
    const { note, ...row } = r as SheetRow & { note?: string };
    // A kit's woofer that also has its own page (Gamma 165.2 = Gamma GW165), or a kit sold
    // in two versions (SIGMA 165.2 / 165.2 ac): one entry, the woofer's own page when it has one.
    const ts = (x: SheetRow) => [x.fs, x.qts, x.qes, x.vas_l, x.re, x.mms_g, x.impedance].join("|");
    const twin = rows.findIndex((x) => ts(x) === ts(row));
    if (twin >= 0) {
      const kit = (x: SheetRow) => /\.2\b/.test(x.model);
      const [keep, drop] = kit(rows[twin]!) && !kit(row) ? [row, rows[twin]!] : [rows[twin]!, row];
      rows[twin] = keep;
      skipped.push(`${drop.model}: same published values as ${keep.model}, not listed twice`);
      continue;
    }
    if (note) notes.push(`${r.model}: ${note}`);
    rows.push(row);
  }
  return { rows, skipped, notes };
}

async function main() {
  const args = process.argv.slice(2);
  const { rows, skipped, notes } = rowsOf(await pagesFor(TARGET, args), namesByPage(join(import.meta.dirname, "../../../drivers/gladen")));
  const report = "gladen-import-report.md";
  const status = importRows(rows, ["--brand", "GLADEN", "--type", "car-audio", "--note", NOTE, "--website", SITE, "--country", "DE"], {
    out: "tmp-import",
    slug: "gladen",
    args: [...args, "--report", report],
    skipped,
  });
  appendReport(report, "Dual voice coils", notes);
  appendReport(report, "Not read from the website (for Gladen: missing or inconsistent on the page)", skipped);
  process.exit(status);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
