/**
 * BishopSound importer.
 *
 * BishopSound gave permission (Andrew Bishop, 18 Nov 2026) to use the T/S parameters
 * published on bishopsound.com, credited with a link to each product page; see
 * docs/data-permissions.md. Run by hand and once a month by the BishopSound import workflow,
 * so the entries follow BishopSound's own datasheets. robots.txt is checked on every run.
 *
 *   node … bishopsound.ts               read bishopsound.com and update drivers/bishopsound/
 *   node … bishopsound.ts --dry-run     report only
 *   node … bishopsound.ts --pages DIR   use files already read: DIR/products.json, DIR/product.html
 *                                       (any product page) and the datasheets as DIR/<file name>.pdf
 *
 * bishopsound.com is a Shopify shop. `/products.json` lists the products; the drivers are the
 * BSP, BDP and BWP ranges. Their "Full Technical Data" PDFs come from an attachments app
 * whose list (every product's attachments) is in a script on each product page. Each
 * datasheet has three columns: Thiele-Small parameters, nominal specifications, and mounting.
 * Needs `pdftotext` (poppler-utils).
 *
 * An entry whose values are unchanged keeps its file as it is (no new "retrieved" date), so a
 * month without changes opens no pull request.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validateDriver, type Driver } from "../../schema/src/index.ts";
import { checkConsistency } from "../../engine/src/ts.ts";
import { CONSISTENCY_ERROR, REPO_ROOT } from "./load.ts";
import { fixPhysical, keepExisting, slugOf } from "./dayton.ts";
import { materialsOf } from "./mechanical.ts";
import { sdFitsSize } from "./driverbase.ts";
import { disallowed } from "./seas.ts";
import { getBytes } from "./http.ts";

export const SITE = "https://www.bishopsound.com";
export const NOTE =
  "Values from BishopSound's published datasheets (bishopsound.com), used with BishopSound's permission (18 Nov 2026); the link is the product page. Not covered by CC BY-NC-SA 4.0 while the licence question is open: do not reuse outside Speaker Box Genius without BishopSound's permission. See LICENSE-DATA.";
const BRAND = "BishopSound";
const UA = "SpeakerBoxGenius-importer/1.0 (+https://github.com/daliusiv/speaker-box-genius; with BishopSound's permission)";

/** BSP12, BDP18/4, BWP15/8/V2: the driver ranges. Cabinets ("BS128 BishopSound Twin 8"…"), horns and amps aren't. */
export const DRIVER_MODEL = /^B[SDW]P\d+(?:\/\d+)?(?:\/V\d+)?$/;

export interface Product {
  id: number;
  model: string;
  url: string;
}

/** The drivers in `/products.json`. */
export function parseProducts(json: string): Product[] {
  const { products } = JSON.parse(json) as { products: { id: number; title: string; handle: string }[] };
  return products
    .map((p) => ({ id: p.id, model: p.title.trim(), url: `${SITE}/products/${p.handle}` }))
    .filter((p) => DRIVER_MODEL.test(p.model));
}

/** Product id → datasheet PDF, from the attachments list on a product page. */
export function parseAttachments(html: string): Map<number, string> {
  const m = html.match(/window\.TPAConfigs\.product_attachments\s*=\s*(\[\{[\s\S]*?\}\]);/);
  const out = new Map<number, string>();
  if (!m) return out;
  const list = JSON.parse(m[1]!) as { title?: string; link?: string; product_id?: string }[];
  for (const a of list) {
    const id = Number(a.product_id?.match(/Product\/(\d+)/)?.[1]);
    if (!id || !a.link || !/\.pdf(\?|$)/i.test(a.link)) continue;
    // A product with both a "Full Technical Data" sheet and another PDF: the full sheet wins.
    if (!out.has(id) || /full technical data/i.test(a.title ?? "")) out.set(id, a.link);
  }
  return out;
}

/** Labels that start a column: Fs heads the Thiele-Small column, the others a specification column. */
const COLUMN_START = /^(Fs|Nominal Impedance|Nominal Diameter|Overall Diameter)\b/;

/**
 * A datasheet's columns as text, from `pdftotext -layout` output: the Thiele-Small column
 * and the rest (nominal specifications, mounting). Each chunk of a line (text separated by
 * 3+ spaces) belongs to the column whose first label (Fs, Nominal Impedance …) starts at or
 * left of it. Labels in a column start up to `slack` characters left of its first one.
 */
export function columns(text: string, slack = 4): { ts: string; other: string } | undefined {
  const lines = text.split("\n");
  const head = lines.findIndex((l) => /THIELE/i.test(l) && /NOMINAL SPECIFICATIONS/i.test(l));
  if (head < 0) return undefined;
  const chunks = lines.slice(head + 1).flatMap((line) => [...line.matchAll(/\S(?:.*?\S)?(?=\s{3,}|\s*$)/g)].map((m) => ({ x: m.index!, text: m[0] })));
  const starts = new Map<number, boolean>(); // column x → is the Thiele-Small column
  for (const c of chunks) {
    const m = c.text.match(COLUMN_START);
    if (m && ![...starts.keys()].some((x) => Math.abs(x - c.x) <= slack)) starts.set(c.x, m[1] === "Fs");
  }
  const cols = [...starts].sort((a, b) => a[0] - b[0]);
  if (!cols.some(([, ts]) => ts)) return undefined;
  const ts: string[] = [];
  const other: string[] = [];
  for (const c of chunks) {
    let isTs = cols[0]![1];
    for (const [x, t] of cols) if (c.x >= x - slack) isTs = t;
    (isTs ? ts : other).push(c.text);
  }
  return { ts: ts.join(" "), other: other.join(" ") };
}

const num = (s: string | undefined) => {
  if (!s) return undefined;
  const v = Number(s.replace(/(\d),(\d{3})\b/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2"));
  return Number.isFinite(v) && v !== 0 ? v : undefined;
};

/** "Fs 53.3Hz Qes 0.887 …" → the number after a label. */
export function valueAfter(text: string, label: string): number | undefined {
  const m = text.match(new RegExp(`(?:^|\\s)${label}(?:\\s*\\(\\d\\))?\\s+(-?[\\d.,]+)`, "i"));
  return num(m?.[1]);
}

export interface Sheet {
  title: string;
  size_in?: number;
  nominal_ohms?: number;
  fs?: number;
  qes?: number;
  qms?: number;
  qts?: number;
  vas_l?: number;
  re?: number;
  mms_g?: number;
  bl?: number;
  le_mh?: number;
  sd_cm2?: number;
  xmax_mm?: number;
  pe_w?: number;
  cutout_mm?: number;
  depth_mm?: number;
  frame_od_mm?: number;
  bolt_circle_mm?: number;
  flange_mm?: number;
  weight_kg?: number;
  vc_mm?: number;
  frame_material?: string;
}

/** The values on a datasheet (`pdftotext -layout` text), or why it couldn't be read. */
export function parseDatasheet(text: string): Sheet | { skip: string } {
  const c = columns(text);
  if (!c) return { skip: "datasheet layout not recognised (no Thiele-Small and nominal specifications columns)" };
  const top = text.slice(0, text.search(/THIELE|NOMINAL SPECIFICATIONS/i));
  const title = top.match(/\bB[SDW]P\d+\S*/)?.[0] ?? "";
  const size = top.match(/(\d+(?:\.\d+)?)\s*["“”″]/)?.[1];
  return {
    title,
    ...(size ? { size_in: Number(size) } : {}),
    nominal_ohms: valueAfter(c.other, "Nominal Impedance"),
    fs: valueAfter(c.ts, "Fs"),
    qes: valueAfter(c.ts, "Qes"),
    qms: valueAfter(c.ts, "Qms"),
    qts: valueAfter(c.ts, "Qts"),
    vas_l: valueAfter(c.ts, "Vas"),
    re: valueAfter(c.other, "DC Resistance \\(Re\\)") ?? valueAfter(c.ts, "Re"),
    mms_g: valueAfter(c.ts, "Mms"),
    bl: valueAfter(c.ts, "Bl"),
    le_mh: valueAfter(c.ts, "Le"),
    sd_cm2: valueAfter(c.ts, "Sd"),
    xmax_mm: valueAfter(c.ts, "Xmax"),
    pe_w: valueAfter(c.other, "AES Power Handling"),
    cutout_mm: valueAfter(c.other, "Baffle Cutout Diameter"),
    depth_mm: valueAfter(c.other, "Mounting Depth \\(mm\\)") ?? valueAfter(c.other, "Depth"),
    frame_od_mm: valueAfter(c.other, "Overall Diameter(?: \\(mm\\))?"),
    bolt_circle_mm: valueAfter(c.other, "Bolt Circle Diameter"),
    flange_mm: valueAfter(c.other, "Flange (?:&|and) Gasket(?: Thickness)?"),
    weight_kg: valueAfter(c.other, "Net Weight(?: \\(Kg\\))?"),
    vc_mm: valueAfter(c.other, "Voice Coil Diameter(?: \\(mm\\))?"),
    frame_material: c.other.match(/Basket Material\s+([A-Za-z]+)/)?.[1],
  };
}

export type Built = { driver: Driver; notes: string[] } | { skip: string };

/** A database entry from a product and its datasheet, with the same checks as the first import. */
export function buildDriver(p: Product, s: Sheet, retrieved: string): Built {
  const need = ["fs", "qes", "qms", "vas_l", "re", "sd_cm2"] as const;
  const missing = need.filter((k) => s[k] === undefined);
  if (missing.length) return { skip: `datasheet has no ${missing.join(", ")}` };
  if (s.nominal_ohms === undefined) return { skip: "datasheet has no nominal impedance" };
  const notes: string[] = [];
  const ts: Driver["ts"] = {
    fs: s.fs!,
    qms: s.qms!,
    qes: s.qes!,
    vas_l: s.vas_l!,
    re: s.re!,
    sd_cm2: s.sd_cm2!,
    ...(s.qts !== undefined ? { qts: s.qts } : {}),
    ...(s.le_mh !== undefined ? { le_mh: s.le_mh } : {}),
    ...(s.bl !== undefined ? { bl: s.bl } : {}),
    ...(s.mms_g !== undefined ? { mms_g: s.mms_g } : {}),
    ...(s.xmax_mm !== undefined ? { xmax_mm: s.xmax_mm } : {}),
    ...(s.pe_w !== undefined ? { pe_w: s.pe_w } : {}),
  };
  const issues = checkConsistency(ts);
  const off = (param: string) => issues.find((i) => i.param === param);
  const q = off("qts");
  if (q && q.diff > 0.1) return { skip: `published Qts ${ts.qts} disagrees with Qes ${ts.qes} and Qms ${ts.qms} (they give ${q.implied.toFixed(3)})` };
  const size_in = p.model.match(/^B[SDW]P(\d+)/)?.[1] ? Number(p.model.match(/^B[SDW]P(\d+)/)![1]) : s.size_in;
  const sdIssue = size_in ? sdFitsSize(ts.sd_cm2, size_in * 25.4) : undefined;
  if (sdIssue) return { skip: sdIssue };
  const m = off("mms_g");
  if (m && m.diff > CONSISTENCY_ERROR) return { skip: `published values disagree (${m.message})` };
  const b = off("bl");
  if (b && b.diff > CONSISTENCY_ERROR) {
    notes.push(`Published Bl ${ts.bl} T·m disagrees with Fs, Mms, Re and Qes, so it's left out (the app derives it).`);
    delete ts.bl;
  }
  const physical: NonNullable<Driver["physical"]> = {
    ...(s.cutout_mm !== undefined ? { cutout_mm: s.cutout_mm } : {}),
    ...(s.depth_mm !== undefined ? { depth_mm: s.depth_mm } : {}),
    ...(s.frame_od_mm !== undefined ? { frame_od_mm: s.frame_od_mm } : {}),
    ...(s.bolt_circle_mm !== undefined ? { bolt_circle_mm: s.bolt_circle_mm } : {}),
    ...(s.flange_mm !== undefined ? { flange_mm: s.flange_mm } : {}),
    ...(s.weight_kg !== undefined ? { weight_kg: s.weight_kg } : {}),
    ...(s.vc_mm !== undefined ? { vc_mm: s.vc_mm } : {}),
  };
  const materials = materialsOf(undefined, undefined, s.frame_material);
  if (materials) physical.materials = materials;
  // Values that don't fit the others (a slot "8X7 mm" read as a cutout) are dropped, not the whole driver.
  fixPhysical(physical, notes, size_in);
  const driver: Driver = {
    brand: BRAND,
    model: p.model,
    type: "woofer",
    nominal_ohms: s.nominal_ohms,
    ...(size_in ? { size_in } : {}),
    ts,
    ...(Object.keys(physical).length ? { physical } : {}),
    sources: [{ kind: "datasheet", url: p.url, retrieved, note: NOTE }],
    status: "community",
    ...(notes.length ? { notes: notes.join(" ") } : {}),
  };
  const errs = validateDriver(driver);
  if (errs.length) return { skip: errs.join("; ") };
  return { driver, notes };
}

/** Same values as the entry already on file, apart from the date it was read? */
export function unchanged(fresh: Driver, old: Driver): boolean {
  const strip = (d: Driver) => ({ ...d, sources: d.sources.map((s) => ({ ...s, retrieved: undefined })) });
  return isDeepStrictEqual(JSON.parse(JSON.stringify(strip(fresh))), JSON.parse(JSON.stringify(strip(old))));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const get = (url: string) => getBytes(url, { headers: { "User-Agent": UA } });

const fileOf = (pdf: string) => decodeURIComponent(new URL(pdf).pathname.split("/").pop()!);

/** Read products.json, one product page and the datasheets into `dir` (the `--pages` layout). */
async function download(dir: string, delay: number) {
  mkdirSync(dir, { recursive: true });
  const rules = disallowed((await get(`${SITE}/robots.txt`)).toString("utf8"));
  const allowed = (u: string) => !rules.some((r) => new URL(u).pathname.startsWith(r));
  const productsUrl = `${SITE}/products.json?limit=250`;
  if (!allowed(productsUrl)) throw new Error("robots.txt disallows /products.json");
  const products = (await get(productsUrl)).toString("utf8");
  writeFileSync(join(dir, "products.json"), products);
  const first = parseProducts(products).find((p) => allowed(p.url));
  if (!first) throw new Error("no driver product pages to read");
  await sleep(delay);
  const html = (await get(first.url)).toString("utf8");
  writeFileSync(join(dir, "product.html"), html);
  const attachments = parseAttachments(html);
  for (const p of parseProducts(products)) {
    const pdf = attachments.get(p.id);
    if (!pdf) continue;
    await sleep(delay);
    writeFileSync(join(dir, fileOf(pdf)), await get(pdf));
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const pagesArg = args.indexOf("--pages");
  const today = new Date().toISOString().slice(0, 10);
  const dir = pagesArg >= 0 ? args[pagesArg + 1]! : join(REPO_ROOT, "tmp-import", "bishopsound");
  if (pagesArg < 0) await download(dir, Number(process.env.DELAY_MS ?? 1500));

  const products = parseProducts(readFileSync(join(dir, "products.json"), "utf8"));
  const attachments = parseAttachments(readFileSync(join(dir, "product.html"), "utf8"));
  const out = join(REPO_ROOT, "drivers", "bishopsound");
  const onFile = new Map<string, string>();
  for (const f of existsSync(out) ? readdirSync(out) : []) {
    if (!f.endsWith(".json") || f.startsWith("_")) continue;
    onFile.set(JSON.parse(readFileSync(join(out, f), "utf8")).model, f);
  }

  const added: string[] = [];
  const updated: string[] = [];
  const same: string[] = [];
  const adjusted: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    const line = `[${p.model}](${p.url})`;
    const pdf = attachments.get(p.id);
    if (!pdf) {
      skipped.push(`${line} — no datasheet attached`);
      continue;
    }
    const text = execFileSync("pdftotext", ["-layout", "-enc", "UTF-8", join(dir, fileOf(pdf)), "-"], { encoding: "utf8", maxBuffer: 16 << 20 });
    const sheet = parseDatasheet(text);
    if ("skip" in sheet) {
      skipped.push(`${line} — ${sheet.skip} ([datasheet](${pdf}))`);
      continue;
    }
    const built = buildDriver(p, sheet, today);
    if ("skip" in built) {
      skipped.push(`${line} — ${built.skip} ([datasheet](${pdf}))`);
      continue;
    }
    const file = onFile.get(p.model) ?? `${slugOf(p.model)}.json`;
    seen.add(file);
    if (built.notes.length) adjusted.push(`${line} — ${built.notes.join(" ")}`);
    const path = join(out, file);
    if (existsSync(path)) {
      const old = JSON.parse(readFileSync(path, "utf8")) as Driver;
      keepExisting(built.driver, old);
      if (unchanged(built.driver, old)) {
        same.push(line);
        continue;
      }
      updated.push(line);
    } else added.push(line);
    if (!dry) {
      mkdirSync(out, { recursive: true });
      writeFileSync(path, JSON.stringify(built.driver, null, 2) + "\n");
    }
  }
  const gone = [...onFile.values()].filter((f) => !seen.has(f)).map((f) => `drivers/bishopsound/${f}`);

  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`) : ["- none"]);
  const report = [
    `## BishopSound import (${today})${dry ? " (dry run: nothing written)" : ""}`,
    "",
    `Driver products: ${products.length}. New: ${added.length}. Updated: ${updated.length}. Unchanged: ${same.length}. Skipped: ${skipped.length}.`,
    "",
    "Source: the datasheets linked from each product page on bishopsound.com, used with BishopSound's permission (see docs/data-permissions.md). Runs once a month.",
    "",
    "### Adjusted (check these against the datasheet)",
    ...list(adjusted),
    "",
    "### Skipped",
    ...list(skipped),
    "",
    "### On file but not read this time (kept; check whether they're discontinued or skipped above)",
    ...list(gone),
    "",
    "### New",
    ...list(added),
    "",
    "### Updated",
    ...list(updated),
    "",
  ].join("\n");
  writeFileSync(join(REPO_ROOT, "bishopsound-import-report.md"), report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(report);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
