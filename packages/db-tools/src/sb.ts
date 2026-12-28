/**
 * SB Acoustics importer.
 *
 * SB Acoustics gave permission (4 Nov 2026) to post their published specs and to
 * gather them with a script. See docs/data-permissions.md. robots.txt allows the
 * product pages and the sitemap.
 *
 *   node … sb.ts            read sbacoustics.com and write drivers/sb-acoustics/*.json
 *   node … sb.ts --dry-run  read and report only
 *
 * The product list comes from the site's sitemap (since the site was rebuilt in Dec 2026; it was a
 * shop API before); each product page links its categories and has its specs in a table, which is
 * in the page's own data rather than its HTML. Only numbers are
 * taken, and every entry links to its product page and datasheet. Tweeters and ring
 * radiators are read too (SB gives their Mms and Bl but no Vas: the database works Vas out);
 * kits and accessories are left out. Entries this replaces came from
 * driver-base; SB models not on the site any more keep their driver-base entry.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateDriver, validatePassiveRadiator, type Driver, type PassiveRadiator } from "../../schema/src/index.ts";
import { checkConsistency } from "../../engine/src/ts.ts";
import { completeTweeterTs, CONSISTENCY_ERROR, REPO_ROOT } from "./load.ts";
import { dropImplausible, firstNumber, fixPhysical, keepExisting, reconcile, slugOf } from "./dayton.ts";
import { weightKg } from "./mechanical.ts";
import { plainGetText } from "./http.ts";
import { failIfNoneRead } from "./none-read.ts";
import { writeReport } from "./report.ts";

export const SITE = "https://sbacoustics.com";
export const PERMISSION_NOTE = "SB Acoustics product page specifications, used with SB Acoustics' permission (4 Nov 2026).";
const BRAND = "SB Acoustics";

export interface StoreProduct {
  name: string;
  permalink: string;
  categories: { slug: string }[];
}

/** Categories that are box-design material, and the driver type each implies (first match wins). */
const KINDS: [RegExp, Driver["type"] | "passive-radiator"][] = [
  [/passive-radiators/, "passive-radiator"],
  [/^(shallow-)?subwoofers/, "subwoofer"],
  [/midranges|midrange/, "midrange"],
  [/widebanders|wideband|full-range/, "full-range"],
  [/midwoofers/, "midbass"],
  [/woofers/, "woofer"],
  [/coaxials/, "midbass"],
  [/tweeters|ring-radiators|softtw/, "tweeter"],
];
const SKIP_CATEGORIES = /kits|accessories|filler-drivers/;

/** A tweeter's form from its categories and name: ring radiators, or domes (the rest of SB's range). */
export function tweeterForm(p: StoreProduct, model: string): { form?: Driver["form"]; waveguide?: true } {
  const cats = p.categories.map((c) => c.slug);
  const waveguide = /WG/.test(model) ? { waveguide: true as const } : {};
  if (cats.some((c) => /ring-radiators/.test(c)) || /^SB\d+RD/.test(model)) return { form: "ring-radiator", ...waveguide };
  if (cats.some((c) => /dome/.test(c)) || /^(SB\d+(ST|SD|AD|CD|BA|BN)|TW\d+)/.test(model)) return { form: "dome", ...waveguide };
  return waveguide;
}

/** What a product is, from its categories: a driver type, a passive radiator, or skip (with why). */
export function kindOf(p: StoreProduct): { kind: Driver["type"] | "passive-radiator" } | { skip: string } {
  const cats = p.categories.map((c) => c.slug);
  for (const [re, kind] of KINDS) if (cats.some((c) => re.test(c))) return { kind };
  const other = cats.find((c) => SKIP_CATEGORIES.test(c));
  return { skip: other ? `category ${other}` : `no driver category (${cats.join(", ") || "none"})` };
}

/** Remove HTML tags until none are left (one pass can leave `<script` behind from `<scr<x>ipt>`), then any stray angle brackets. */
const stripTags = (s: string) => {
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<[^>]*>/g, "");
  } while (s !== prev);
  return s.replace(/[<>]/g, "");
};

// `&amp;` is decoded last so `&amp;nbsp;` stays the literal text `&nbsp;`.
const decode = (s: string) =>
  stripTags(s)
    .replace(/&#8243;|&#8221;|&quot;|″/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&#215;/g, "×")
    .replace(/&#8211;/g, "–")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/&amp;/g, "&")
    .trim();

/** Model and nominal size from a product name such as 'SATORI 7½" MW19TX-4 / TeXtreme' (an oval's '5x8"' is no size). */
export function parseName(name: string): { model: string; size_in?: number } {
  const n = decode(name).replace(/^SATORI\s+/i, "");
  const size = n.match(/^(\d+)(½)?"/);
  const size_in = size ? Number(size[1]) + (size[2] ? 0.5 : 0) : undefined;
  const model = n
    .replace(/^[\d½×x]+"\s*/, "")
    .replace(/\s*\/.*$/, "")
    .replace(/^SATORI\s+/i, "")
    .trim();
  return { model, ...(size_in ? { size_in } : {}) };
}

/** The page's own data (Next.js sends it as numbered chunks of text in script tags), joined. */
export function pageData(html: string): string {
  return [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1]!) as string).join("");
}

/**
 * The spec items on a product page: "Label value unit", in order, from its table. A coaxial's
 * table has a second column for the tweeter: only the first (the woofer) is read.
 */
export function specItems(html: string): string[] {
  const out: string[] = [];
  for (const row of pageData(html).split('["$","tr",').slice(1)) {
    const label = row.match(/"children":\["((?:[^"\\]|\\.)*)"/)?.[1];
    const value = row.match(/\["\$","td","0",\{[^{}]*?"children":"((?:[^"\\]|\\.)*)"/)?.[1];
    if (label && value) out.push(decode(`${JSON.parse(`"${label}"`)} ${JSON.parse(`"${value}"`)}`));
  }
  return out;
}

/** The product a page shows: its heading, and the categories it links to (each part of the address is one). */
export function pageProduct(html: string, permalink: string): StoreProduct {
  const name = decode(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "");
  const slugs = [...html.matchAll(/href="\/drivers\/([a-z0-9/-]+)"/g)].flatMap((m) => m[1]!.split("/"));
  return { name, permalink, categories: [...new Set(slugs)].map((slug) => ({ slug })) };
}

/** The product pages in the site's sitemap (SB Audience's, under /sbaudience/, are another range). */
export function productUrls(sitemap: string): string[] {
  return [...new Set([...sitemap.matchAll(/<loc>\s*(https:\/\/sbacoustics\.com\/products\/[^<\s]+)\s*<\/loc>/g)].map((m) => m[1]!))];
}

/** Labels to read, each matching the start of a spec item (the value follows). */
const LABELS: Record<string, RegExp> = {
  nominal: /^Nominal Impedance\b/i,
  re: /^Re\b/,
  le: /^Le\b/,
  sd: /^Sd\b/,
  travel: /^Linear coil travel \(p-p\)/i,
  xmax: /^Xmax\b/i,
  xmech: /^Xmech\b/i,
  fs: /^Fs\b/,
  qms: /^Qms\b/,
  qes: /^Qes\b/,
  qts: /^Qts\b/,
  mms: /^Mms\b/,
  bl: /^Bl\b/,
  vas: /^Vas\b/,
  cms: /^Cms\b/,
  rms: /^Rms\b/,
  pe: /^Rated power handling/i,
  vc: /^Voice coil diameter\b/i,
  weight: /^Net weight\b/i,
};

/**
 * The first block of specs (a coaxial lists the woofer, then the tweeter: stop when a
 * label comes round again). Values are the text after the label.
 */
export function readSpecs(items: string[]): Partial<Record<keyof typeof LABELS, string>> {
  const out: Partial<Record<keyof typeof LABELS, string>> = {};
  for (const item of items) {
    for (const [key, re] of Object.entries(LABELS) as [keyof typeof LABELS, RegExp][]) {
      const m = item.match(re);
      if (!m) continue;
      if (out[key] !== undefined) return out; // second block
      out[key] = item.slice(m[0].length).trim();
      break;
    }
  }
  return out;
}

/** "2 x 2.4 Ω" → { coils: 2, value: 2.4 }; "3.4 Ω" → { coils: 1, value: 3.4 }. */
export function perCoil(s: string | undefined): { coils: 1 | 2; value: number } | undefined {
  if (!s) return undefined;
  const two = s.match(/^2\s*[x×]\s*(\d+(?:[.,]\d+)?)/i);
  if (two) return { coils: 2, value: Number(two[1]!.replace(",", ".")) };
  const v = firstNumber(s);
  return v === undefined ? undefined : { coils: 1, value: v };
}

export interface Parsed {
  kind: "driver" | "passive-radiator" | "skip";
  reason?: string;
  notes: string[];
  model: string;
  driver?: Driver;
  pr?: PassiveRadiator;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

export function parseProduct(p: StoreProduct, html: string, retrieved: string): Parsed {
  const notes: string[] = [];
  const { model, size_in } = parseName(p.name);
  const base = { notes, model };
  const k = kindOf(p);
  if ("skip" in k) return { kind: "skip", reason: k.skip, ...base };
  if (!model) return { kind: "skip", reason: "no model name", ...base };

  const items = specItems(html);
  const s = readSpecs(items);
  const pdf = pageData(html).match(/"href":"(\/uploads\/productdatasheet\/[^"]+\.pdf)"/i)?.[1];
  const sources: Driver["sources"] = [{ kind: "datasheet", url: p.permalink, retrieved, note: PERMISSION_NOTE }];
  if (pdf) sources.push({ kind: "datasheet", url: SITE + encodeURI(decodeURI(pdf)), retrieved, note: "SB Acoustics datasheet (PDF)." });
  const isCoax = p.categories.some((c) => /coaxials/.test(c.slug));
  if (isCoax) notes.push("Coaxial: the woofer's parameters (the tweeter's are left out).");
  const kindCats = p.categories.map((c) => c.slug).filter((c) => KINDS.some(([re]) => re.test(c)));
  if (kindCats.length && kindCats.every((c) => /oem/.test(c))) notes.push("Listed by SB Acoustics as OEM only.");

  const fs = firstNumber(s.fs);
  const qms = firstNumber(s.qms);
  const sd = firstNumber(s.sd);
  const mms = firstNumber(s.mms);
  const cms = firstNumber(s.cms);
  const vas = firstNumber(s.vas);
  const travel = firstNumber(s.travel);
  const xmaxStated = firstNumber(s.xmax);

  if (k.kind === "passive-radiator") {
    // The table calls it Xmax; until Dec 2026 the site gave the same figures as "Maximum mechanical
    // cone excursion, Xmech", so it's the mechanical limit, not a linear one.
    const xmech = firstNumber((s.xmech ?? s.xmax)?.replace(/±/g, ""));
    if (mms === undefined || sd === undefined || xmech === undefined) {
      const near = items.filter((t) => /excursion|x\s?m(ax|ech)|travel|stroke/i.test(t) && t.length < 80);
      return {
        kind: "skip",
        reason: `passive radiator without Mms, Sd and Xmax/Xmech (found: ${Object.keys(s).join(", ") || "nothing"}${near.length ? `; excursion-like items: "${near.join('", "')}"` : ""})`,
        ...base,
      };
    }
    const params: PassiveRadiator["params"] = { mms_g: mms, sd_cm2: sd, xmech_mm: xmech };
    if (fs !== undefined) params.fs = fs;
    if (qms !== undefined) params.qms = qms;
    if (vas !== undefined) params.vas_l = vas;
    if (cms !== undefined) params.cms_mm_per_n = cms;
    const physical: NonNullable<PassiveRadiator["physical"]> = {};
    const prWeight = weightKg(s.weight);
    if (prWeight !== undefined) physical.weight_kg = prWeight;
    fixPhysical(physical, notes, size_in);
    const pr: PassiveRadiator = {
      brand: BRAND,
      model,
      type: "passive-radiator",
      ...(size_in ? { size_in } : {}),
      params,
      ...(Object.keys(physical).length ? { physical } : {}),
      sources,
      status: "community",
      ...(notes.length ? { notes: notes.join(" ") } : {}),
    };
    return { kind: "passive-radiator", pr, ...base };
  }

  const qes = firstNumber(s.qes);
  const qts = firstNumber(s.qts);
  const reC = perCoil(s.re);
  const zC = perCoil(s.nominal);
  const tweeter = k.kind === "tweeter";
  const missing = Object.entries(tweeter ? { fs, re: reC, sd } : { fs, qms, qes, vas, re: reC, sd })
    .filter(([, v]) => v === undefined)
    .map(([key]) => key);
  if (missing.length) return { kind: "skip", reason: `missing ${missing.join(", ")}`, ...base };

  // Dual voice coils: SB gives Re and impedance per coil, and Bl as "parallel/series".
  // Qes is the same either way (Bl²/Re scales alike), so the entry is wired in parallel.
  const dvc = reC!.coils === 2 || zC?.coils === 2;
  const coilRe = reC!.value;
  const re = dvc ? coilRe / 2 : coilRe;
  const nominal = dvc ? (zC?.value ?? coilRe * 1.25) / 2 : (zC?.value ?? 4);
  const blText = s.bl ?? "";
  const blPair = blText.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  const bl = blPair ? Number(blPair[1]) : firstNumber(blText);
  if (dvc) notes.push(`Dual voice coil (2 × ${coilRe} Ω): values for the coils in parallel${blPair ? ` (Bl ${blPair[1]} T·m parallel, ${blPair[2]} series)` : ""}.`);

  const ts = { fs: fs!, qms: qms!, qes: qes!, vas_l: vas!, re: round(re, 3), sd_cm2: sd! } as Driver["ts"];
  if (tweeter) {
    // Only what's published: the database works out what's left from Mms (or Cms), Bl and Qts.
    for (const key of ["qms", "qes", "vas_l"] as const) if (ts[key] === undefined) delete ts[key];
    if (ts.vas_l === undefined && cms !== undefined) ts.cms_mm_per_n = cms;
  }
  if (qts !== undefined) ts.qts = qts;
  const le = firstNumber(s.le);
  if (le !== undefined) ts.le_mh = le;
  if (bl !== undefined) ts.bl = bl;
  if (mms !== undefined) ts.mms_g = mms;
  if (xmaxStated !== undefined) ts.xmax_mm = xmaxStated;
  else if (travel !== undefined) {
    ts.xmax_mm = round(travel / 2, 2);
    notes.push(`Xmax ${ts.xmax_mm} mm is half the published linear coil travel (${travel} mm peak to peak).`);
  }
  const pe = firstNumber(s.pe);
  if (pe !== undefined) ts.pe_w = pe;

  if (tweeter) {
    const gaps = completeTweeterTs({ type: "tweeter", ts: { ...ts } } as Driver);
    if (gaps.length) return { kind: "skip", reason: `tweeter: can't work out ${gaps.join(", ")} (found: ${Object.keys(s).join(", ")})`, ...base };
  }
  if (!(tweeter ? reconcileTweeter(ts, cms, notes) : reconcile(ts, cms, notes))) {
    return {
      kind: "skip",
      reason: `published values disagree (${checkConsistency(ts)
        .filter((i) => i.diff > CONSISTENCY_ERROR)
        .map((i) => i.message)
        .join("; ")})`,
      ...base,
    };
  }
  const physical: NonNullable<Driver["physical"]> = {};
  const vc = firstNumber(s.vc);
  if (vc !== undefined) physical.vc_mm = vc;
  const weight = weightKg(s.weight);
  if (weight !== undefined) physical.weight_kg = weight;
  dropImplausible(ts, physical, notes, size_in);

  const driver: Driver = {
    brand: BRAND,
    model,
    type: k.kind,
    ...(tweeter ? tweeterForm(p, model) : {}),
    nominal_ohms: nominal,
    ...(size_in ? { size_in } : {}),
    ts,
    ...(Object.keys(physical).length ? { physical } : {}),
    sources,
    status: "community",
    ...(dvc ? { voice_coils: 2 as const, ts_wiring: "parallel" as const } : {}),
    ...(notes.length ? { notes: notes.join(" ") } : {}),
  };
  return { kind: "driver", driver, ...base };
}

/**
 * A tweeter's published values, checked the way the database will complete them: Vas (and any
 * missing Q) worked out on a copy, then the usual reconcile. What reconcile drops from the copy
 * (a Bl or Mms that disagrees) is dropped from the entry.
 */
export function reconcileTweeter(ts: Driver["ts"], cms: number | undefined, notes: string[]): boolean {
  const copy = { type: "tweeter", ts: { ...ts } } as Driver;
  if (completeTweeterTs(copy).length) return false;
  delete copy.ts.cms_mm_per_n;
  const derived = new Set(copy.ts_derived ?? []);
  const ok = reconcile(copy.ts, cms, notes);
  for (const key of ["mms_g", "bl"] as const) if (ts[key] !== undefined && copy.ts[key] === undefined) delete ts[key];
  // reconcile only recalculates a Vas that was published; a derived one never disagrees.
  if (!derived.has("vas_l") && copy.ts.vas_l !== ts.vas_l) ts.vas_l = copy.ts.vas_l;
  if (ts.vas_l === undefined && ts.mms_g === undefined && ts.cms_mm_per_n === undefined) return false;
  return ok;
}

// ---------------------------------------------------------------------------
// Crawling and writing
// ---------------------------------------------------------------------------

const UA = "SpeakerBoxGenius-importer/1.0 (+https://github.com/daliusiv/speaker-box-genius; with SB Acoustics' permission)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The site's firewall refuses fetch()'s browser-style headers. */
const fetchText = (url: string) => plainGetText(url, { headers: { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.8" } });

/** Notes every entry of a kind gets: kept on the entry, left out of the "check these" list. */
const ROUTINE = [/half the published linear coil travel/, /OEM only/, /^Coaxial:/, /^Dual voice coil/, /maximum mechanical excursion/];

export interface ReadProducts {
  products: { page: StoreProduct; parsed: Parsed }[];
  /** Pages that couldn't be read, with why. */
  skipped: string[];
  /** Kits, accessories and the like. */
  notImported: string[];
}

/** Read every product page (`page` gets one). One that fails, or breaks the parser, is listed and the rest go on. */
export async function readProducts(urls: string[], page: (url: string) => Promise<string>, today: string, delay: number): Promise<ReadProducts> {
  const out: ReadProducts = { products: [], skipped: [], notImported: [] };
  for (const url of urls) {
    try {
      const html = await page(url);
      const p = pageProduct(html, url);
      if ("skip" in kindOf(p)) out.notImported.push(p.name || url);
      else out.products.push({ page: p, parsed: parseProduct(p, html, today) });
    } catch (e) {
      out.skipped.push(`${url} — ${(e as Error).message}`);
    }
    await sleep(delay);
  }
  return out;
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const delay = Number(process.env.DELAY_MS ?? 1500);
  const today = new Date().toISOString().slice(0, 10);

  const urls = productUrls(await fetchText(`${SITE}/sitemap.xml`));
  await sleep(delay);
  // An empty list is a site that changed again, not a brand with no products.
  if (!urls.length) throw new Error(`no product pages in ${SITE}/sitemap.xml`);
  console.log(`${urls.length} products`);

  const written: string[] = [];
  const adjusted: string[] = [];
  const { products, skipped, notImported } = await readProducts(urls, fetchText, today, delay);
  const seen = new Set<string>();
  for (const { page: p, parsed: r } of products) {
    const line = `[${r.model || decode(p.name)}](${p.permalink})`;
    if (r.kind === "skip") {
      skipped.push(`${line} — ${r.reason}`);
      continue;
    }
    const slug = slugOf(r.model);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const data = r.kind === "driver" ? r.driver! : r.pr!;
    const errs = r.kind === "driver" ? validateDriver(data) : validatePassiveRadiator(data);
    if (errs.length) {
      skipped.push(`${line} — ${errs.join("; ")}`);
      continue;
    }
    written.push(line);
    const check = r.notes.filter((n) => !ROUTINE.some((re) => re.test(n)));
    if (check.length) adjusted.push(`${line} — ${check.join(" ")}`);
    if (!dry) {
      const dir = join(REPO_ROOT, r.kind === "driver" ? "drivers" : "passive-radiators", "sb-acoustics");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${slug}.json`);
      if (existsSync(file)) keepExisting(data, JSON.parse(readFileSync(file, "utf8")));
      if (!existsSync(join(dir, "_brand.json"))) writeFileSync(join(dir, "_brand.json"), readFileSync(join(REPO_ROOT, "drivers/sb-acoustics/_brand.json")));
      writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    }
  }

  // driver-base entries for models not on the site (discontinued): kept, listed.
  const kept = readdirSync(join(REPO_ROOT, "drivers/sb-acoustics"))
    .filter((f) => f.endsWith(".json") && f !== "_brand.json" && !seen.has(f.replace(/\.json$/, "")))
    .map((f) => f.replace(/\.json$/, ""));

  const report = [
    `## SB Acoustics import (${today})`,
    "",
    `Products listed: ${urls.length}. Written: ${written.length}. Adjusted: ${adjusted.length}. Skipped: ${skipped.length}. Not drivers (kits, accessories…): ${notImported.length}.`,
    "",
    "Source: product pages on sbacoustics.com, used with SB Acoustics' permission (see docs/data-permissions.md). Entries for the same models from driver-base are replaced.",
    "",
    "Routine, noted on each entry: Xmax is half the published linear coil travel (SB doesn't list Xmax); passive radiators' Xmax is their published mechanical limit (Xmech); coaxials keep the woofer's values; tweeters give no Vas (the database works it out from Mms) and no nominal size; dual voice coil drivers are entered with the coils in parallel; OEM-only models say so.",
    "",
    "### Adjusted or noted (check these against the datasheet)",
    ...(adjusted.length ? adjusted.map((x) => `- ${x}`) : ["- none"]),
    "",
    "### Skipped",
    ...(skipped.length ? skipped.map((x) => `- ${x}`) : ["- none"]),
    "",
    `### Kept from driver-base (not found on sbacoustics.com): ${kept.length}`,
    kept.length ? kept.join(", ") : "none",
    "",
  ].join("\n");
  writeReport("sb", report);
  console.log(report);
  failIfNoneRead("SB Acoustics", written.length);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
