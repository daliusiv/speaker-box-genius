/**
 * Dayton Audio importer.
 *
 * Dayton Audio gave permission (3 Nov 2026) to use the Thiele/Small parameters
 * they publish. See docs/data-permissions.md. This reads their product pages
 * (allowed by daytonaudio.com/robots.txt; the spec-sheet endpoint refuses
 * automated requests) and writes database entries.
 *
 *   node … dayton.ts            crawl the site and write drivers/dayton-audio/*.json
 *   node … dayton.ts --dry-run  crawl and report only
 *
 * Midranges are included: their sealed back chamber is a box like any other.
 *
 * Only numbers are taken. Every entry links to its product page. Values that
 * contradict each other are fixed only when one published value is clearly the
 * odd one out (it's dropped or recomputed, and the entry says so); anything
 * else is skipped and listed in the report for a human to check.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { validateDriver, validatePassiveRadiator, type Driver, type PassiveRadiator } from "../../schema/src/index.ts";
import { checkConsistency, cmsFromVas, mmsFromFsCms } from "../../engine/src/ts.ts";
import { applyCorrection } from "./corrections.ts";
import { keepFit } from "./fits.ts";
import { CONSISTENCY_ERROR, REPO_ROOT } from "./load.ts";
import { materialsOf, weightKg } from "./mechanical.ts";
import { getText } from "./http.ts";

export const SITE = "https://www.daytonaudio.com";
export const PERMISSION_NOTE = "Dayton Audio product page specifications, used with Dayton Audio's permission (3 Nov 2026).";

/** Categories worth designing boxes and multi-way speakers around. Horns and exciters are left out. */
export const CATEGORIES: { id: number; slug: string }[] = [
  { id: 121, slug: "subwoofers" },
  { id: 118, slug: "woofers" },
  { id: 123, slug: "full-range" },
  { id: 120, slug: "midrange-drivers" },
  { id: 125, slug: "passive-radiators" },
  { id: 161, slug: "pro-audio-drivers" },
  { id: 178, slug: "mini-micro-speakers" },
  { id: 119, slug: "tweeters" },
];

// ---------------------------------------------------------------------------
// HTML parsing (pure, tested against fixtures)
// ---------------------------------------------------------------------------

/** Remove HTML tags until none are left (one pass can leave `<script` behind from `<scr<x>ipt>`), then any stray angle brackets. */
const stripTags = (s: string) => {
  let prev: string;
  do {
    prev = s;
    s = s.replace(/<[^>]*>/g, "");
  } while (s !== prev);
  return s.replace(/[<>]/g, "");
};

// `&amp;` is decoded last so `&amp;quot;` stays the literal text `&quot;`.
const decode = (s: string) =>
  stripTags(s)
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/&amp;/g, "&")
    .trim();

/** The category's own paging address and last page number, from its page links. */
export function parsePager(html: string, id: number): { path: string; last: number } | undefined {
  const pages = [...html.matchAll(new RegExp(`href="(/category/${id}/[^"?#]+)\\?pagenum=(\\d+)"`, "g"))];
  if (pages.length === 0) return undefined;
  return { path: pages[0]![1]!, last: Math.max(...pages.map((m) => Number(m[2]))) };
}

/** Product links on a category page, as absolute URLs. */
export function parseCategory(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href="(\/product\/\d+\/[^"?#]+)"/g)) out.add(SITE + m[1]);
  return [...out];
}

/** The label → value rows of a product page's details table. */
export function parseRows(html: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const m of html.matchAll(/<tr>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/g)) {
    const k = decode(m[1]!);
    if (k && !rows.has(k)) rows.set(k, decode(m[2]!));
  }
  return rows;
}

/** First number in a string, ignoring thousands separators: "1,317.4 cm³" → 1317.4. */
export function firstNumber(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.replace(/(\d),(\d{3})/g, "$1$2").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

/** '12"' → 12, '6-1/2"' → 6.5, '5-1/4"' → 5.25, '3/4"' → 0.75. */
export function parseInches(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const dec = s.match(/^\s*(\d+\.\d+)/); // "6.5\"", "3.50\""
  if (dec) return Number(dec[1]);
  const m = s.match(/(\d+)(?:[-\s](\d+)\/(\d+))?/);
  if (!m) return undefined;
  const frac = s.match(/^\s*(\d+)\/(\d+)/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

/**
 * The size in a product title, right after the model: 5" in "DS135-8 5\" Designer Series…",
 * 6.5 in "DC160-8 6-1/2\" Classic…". None for racetrack drivers ("1\" x 5\"").
 */
export function titleInches(title: string, model: string): number | undefined {
  const i = title.toLowerCase().indexOf(model.toLowerCase());
  if (i < 0) return undefined;
  const m = title.slice(i + model.length).match(/^\s+((?:\d+[-\s])?\d+(?:\/\d+|\.\d+)?)\s*(?:"|”|''|in\b|inch)(\s*x\b)?/i);
  if (!m || m[2]) return undefined;
  return parseInches(m[1]);
}

/** A length in mm from "282 mm", "11.1\"", "11.1 in" or "28.2 cm". */
export function parseMm(s: string | undefined): number | undefined {
  const v = firstNumber(s);
  if (v === undefined || !s) return undefined;
  if (/"|\bin\b|inch/.test(s)) return round(v * 25.4, 1);
  if (/\bcm\b/.test(s)) return round(v * 10, 1);
  return v;
}

/** A volume in litres from "84.1 liters" or "2.97 ft³" / "2.97 cu. ft.". */
export function parseLitres(s: string | undefined): number | undefined {
  const v = firstNumber(s);
  if (v === undefined || !s) return undefined;
  if (/ft|cu/i.test(s)) return round(v * 28.3168, 1);
  if (/cm³|cc/.test(s)) return round(v / 1000, 3);
  return v;
}

/** An area in cm² from "514.7 cm²", "79.8 in²" or "35630 mm²". */
export function parseCm2(s: string | undefined): number | undefined {
  const v = firstNumber(s);
  if (v === undefined || !s) return undefined;
  if (/in/.test(s)) return round(v * 6.4516, 1);
  if (/mm/.test(s)) return round(v / 100, 1);
  return v;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Pick the first row whose label contains one of the keys (case-insensitive). */
function get(rows: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    for (const [k, v] of rows) if (k.toLowerCase().includes(key.toLowerCase())) return v;
  }
  return undefined;
}

/** The first row whose label is exactly one of the keys (case-insensitive). */
function getExact(rows: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    for (const [k, v] of rows) if (k.toLowerCase() === key.toLowerCase()) return v;
  }
  return undefined;
}

export interface Parsed {
  kind: "driver" | "passive-radiator" | "skip";
  /** Why it was skipped, or notes about what was adjusted. */
  reason?: string;
  notes: string[];
  model: string;
  title: string;
  driver?: Driver;
  pr?: PassiveRadiator;
}

const TYPE_MAP: [RegExp, Driver["type"]][] = [
  [/tweeter/i, "tweeter"],
  [/sub/i, "subwoofer"],
  [/mid.?bass|mid.?woofer/i, "midbass"],
  [/full.?range|extended range/i, "full-range"],
  // "Woofer/Midrange" stays a woofer; only pure midranges get their own type.
  [/^(?!.*(?:woofer|bass)).*mid.?range/i, "midrange"],
  [/woofer|bass/i, "woofer"],
];

/**
 * The driver's type from the page's Speaker Type field, else its title. Dayton files some
 * full-range drivers under "Woofer"; a title that calls the driver full- or extended-range
 * (and not a woofer) wins over that (#1254 T-018: CE28N-4, CE140-30S-8).
 */
export function driverType(type: string, title: string): Driver["type"] {
  const t = TYPE_MAP.find(([re]) => re.test(type || title))?.[1] ?? "woofer";
  if (t === "woofer" && /full.?range|extended.?range/i.test(title) && !/woofer|bass/i.test(title)) return "full-range";
  return t;
}

/** Speaker types that aren't box-design material. */
const NOT_A_BOX_DRIVER = /compression|horn|exciter|transducer|shaker|replacement|diaphragm/i;

/** A tweeter's form from its product title ("1\" Soft Dome…", "AMT Mini-8…", "…with Waveguide"). */
export function tweeterForm(title: string): { form?: Driver["form"]; waveguide?: true } {
  const waveguide = /waveguide/i.test(title) ? { waveguide: true as const } : {};
  const form: Driver["form"] | undefined = /\bAMT\b|air motion/i.test(title)
    ? "amt"
    : /ribbon|planar/i.test(title)
      ? "ribbon"
      : /ring radiator/i.test(title)
        ? "ring-radiator"
        : /dome/i.test(title)
          ? "dome"
          : undefined;
  return { ...(form ? { form } : {}), ...waveguide };
}

export function parseProduct(html: string, url: string, retrieved: string): Parsed {
  const rows = parseRows(html);
  const title = decode(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "");
  const notes: string[] = [];
  const rowModel = get(rows, "Model Number");
  const titleModel = title.split(" ")[0] ?? "";
  const urlSlug = url.match(/\/product\/\d+\/([^/?#]+)/)?.[1] ?? "";
  let model = rowModel ?? titleModel;
  const looksLikeModel = /\d/.test(titleModel) && /-/.test(titleModel);
  if (rowModel && looksLikeModel && slugOf(rowModel) !== slugOf(titleModel) && !urlSlug.startsWith(slugOf(rowModel)) && urlSlug.startsWith(slugOf(titleModel))) {
    // e.g. the E150HE-44 page lists "E180HE-44" as its model number.
    notes.push(`The page's Model Number field says ${rowModel}; the product title and address say ${titleModel}, which is used.`);
    model = titleModel;
  } else if (rowModel && !urlSlug.includes(slugOf(rowModel)) && !slugOf(title).includes(slugOf(rowModel))) {
    notes.push(`Check the model name: the page's Model Number field says ${rowModel}, but the product title is "${title}".`);
  }
  const base = { notes, model, title };
  const type = get(rows, "Speaker Type") ?? "";
  const isPr = /passive/i.test(type) || /passive radiator/i.test(title);

  if (!model) return { kind: "skip", reason: "no model number", ...base };
  if (!isPr && (NOT_A_BOX_DRIVER.test(type) || (!type && NOT_A_BOX_DRIVER.test(title)))) {
    return { kind: "skip", reason: `type "${type || title}" isn't imported`, ...base };
  }

  const pdf = html.match(/href="(\/images\/resources\/[^"]+\.pdf)"/i)?.[1];
  const sources: Driver["sources"] = [{ kind: "datasheet", url, retrieved, note: PERMISSION_NOTE }];
  if (pdf) sources.push({ kind: "datasheet", url: encodeURI(SITE + pdf), retrieved, note: "Dayton Audio specification sheet (PDF)." });
  // "Data Files": Dayton's FRD and ZMA in one zip.
  // (Not the "3D File" zip, which is a CAD model.)
  const zip = [...html.matchAll(/href="(\/images\/resources\/[^"]+\.zip)"/gi)].map((m) => m[1]!).find((h) => /data/i.test(h) && !/3D/i.test(h));
  const files: Driver["files"] = zip ? [{ kind: "zip", url: encodeURI(SITE + zip), note: "Dayton Audio data files (FRD and ZMA)." }] : undefined;

  // The product title's size ("DS135-8 5\" Designer…") is the one Dayton markets the driver by;
  // the Nominal Diameter field is sometimes wrong (3.50" for the 5" DS135-8).
  const rowSize = parseInches(get(rows, "Nominal Diameter"));
  const titleSize = titleInches(title, model);
  const size_in = titleSize ?? rowSize;
  if (titleSize !== undefined && rowSize !== undefined && Math.abs(titleSize - rowSize) > 0.3) {
    notes.push(`The page's Nominal Diameter says ${rowSize}"; the product title says ${titleSize}", which is used.`);
  }
  const physical: NonNullable<Driver["physical"]> = {};
  const cutout = parseMm(get(rows, "Baffle Cutout", "Cutout Diameter"));
  // "Mounting Depth" is measured from the back of the flange; "Overall Depth" from the front-most point.
  const depth = parseMm(get(rows, "Mounting Depth"));
  const depthOverall = parseMm(get(rows, "Overall Depth"));
  if (cutout) physical.cutout_mm = cutout;
  if (depth) physical.depth_mm = depth;
  if (depthOverall) physical.depth_overall_mm = depthOverall;
  const frame = parseMm(get(rows, "Overall Outside Diameter", "Overall Diameter"));
  if (frame) physical.frame_od_mm = frame;
  const vc = parseMm(getExact(rows, "Voice Coil Diameter"));
  if (vc) physical.vc_mm = vc;
  // Not "Magnet Weight" or a shipping weight.
  const weight = weightKg(getExact(rows, "Weight"));
  if (weight) physical.weight_kg = weight;
  const holes = firstNumber(getExact(rows, "# Mounting Holes", "Number of Mounting Holes"));
  if (holes !== undefined) physical.bolt_holes = holes;
  const materials = materialsOf(get(rows, "Cone / Diaphragm Material", "Cone Material"), getExact(rows, "Surround Material"), get(rows, "Basket/Frame Material", "Basket Material", "Frame Material"));
  if (materials) physical.materials = materials;

  const fs = firstNumber(get(rows, "(Fs)", "Resonant Frequency"));
  const qms = firstNumber(get(rows, "(Qms)"));
  let vas = parseLitres(get(rows, "(Vas)"));
  const sd = parseCm2(get(rows, "(Sd)"));
  const mms = firstNumber(get(rows, "(Mms)"));
  const cmsRow = get(rows, "(Cms)");
  const cms = firstNumber(cmsRow);
  const xmax = firstNumber(get(rows, "(Xmax)"));

  if (isPr) {
    if (mms === undefined || sd === undefined || xmax === undefined) {
      return {
        kind: "skip",
        reason: `passive radiator without Mms, Sd and Xmax (labels on the page: ${[...rows.keys()].join(" | ") || "none"})`,
        ...base,
      };
    }
    const params: PassiveRadiator["params"] = { mms_g: mms, sd_cm2: sd, xmax_mm: xmax };
    if (fs !== undefined) params.fs = fs;
    if (qms !== undefined) params.qms = qms;
    if (vas !== undefined) params.vas_l = vas;
    if (cms !== undefined) params.cms_mm_per_n = cms;
    const maxAdd = firstNumber(get(rows, "Max Added Mass", "Maximum Added Mass"));
    if (maxAdd !== undefined) params.max_added_mass_g = maxAdd;
    fixPhysical(physical, notes, size_in);
    const pr: PassiveRadiator = {
      brand: "Dayton Audio",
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

  let qes = firstNumber(get(rows, "(Qes)"));
  const qts = firstNumber(get(rows, "(Qts)"));
  const re = firstNumber(get(rows, "(Re)", "DC Resistance"));
  if (qes === undefined && qts !== undefined && qms !== undefined && qms > qts) {
    qes = round(1 / (1 / qts - 1 / qms), 3);
    notes.push(`Qes ${qes} calculated from the published Qts and Qms.`);
  }
  if ((vas === undefined || vas <= 0) && cms !== undefined && cms > 0 && sd !== undefined) {
    const v = cms / 1000 * 1.184 * 346.1 * 346.1 * (sd / 1e4) ** 2 * 1000;
    notes.push(`Vas ${round(v, 3)} L calculated from the published Cms and Sd (the page gives ${vas === undefined ? "no Vas" : `Vas ${vas}`}).`);
    vas = round(v, 3);
  }
  if ((vas === undefined || vas <= 0) && fs !== undefined && mms !== undefined && mms > 0 && sd !== undefined) {
    const cmsFromMms = mmsFromFsCms(fs, mms / 1000); // the same formula gives Cms from Fs and Mms
    const v = cmsFromMms * 1.184 * 346.1 * 346.1 * (sd / 1e4) ** 2 * 1000;
    notes.push(`Vas ${round(v, 3)} L calculated from the published Fs, Mms and Sd (the page gives ${vas === undefined ? "no Vas" : `Vas ${vas}`}).`);
    vas = round(v, 3);
  }
  // A tweeter with its data files needs only Fs, Re and Sd: without Vas it's listed as files only.
  const tweeter = TYPE_MAP.find(([r]) => r.test(type || title))?.[1] === "tweeter";
  const filesOnly = tweeter && files !== undefined;
  const missing = Object.entries(filesOnly ? { fs, re, sd } : { fs, qms, qes, vas, re, sd })
    .filter(([, v]) => v === undefined)
    .map(([k]) => k);
  if (missing.length) return { kind: "skip", reason: `missing ${missing.join(", ")}`, ...base };

  // Impedance, and how a dual voice coil driver's values were measured.
  const zText = get(rows, "Impedance") ?? "";
  const perCoil = zText.match(/(\d+(?:\.\d+)?)\s*\+\s*\d/)?.[1] ?? zText.match(/(\d+(?:\.\d+)?)\s*ohms? per coil/i)?.[1];
  const dvc = perCoil !== undefined || /\bDVC\b|dual voice coil|dual \d+ ?ohm/i.test(title);
  let nominal = firstNumber(zText) ?? 4;
  let wiring: "series" | "parallel" | undefined;
  const suffixCoil = dvc ? model.match(/-(\d)\1$/)?.[1] : undefined; // Dayton DVC: -22, -44, -88 = two 2, 4 or 8 Ω coils
  if (dvc) {
    const coil =
      perCoil !== undefined
        ? Number(perCoil)
        : suffixCoil !== undefined
          ? Number(suffixCoil)
          : (firstNumber(title.match(/(\d+(?:\.\d+)?)\s*ohms? per coil/i)?.[0]) ?? nominal);
    const single = perCoil === undefined ? firstNumber(zText) : undefined; // e.g. "4 ohms" on an 8+8 driver
    const stated = html.match(/measured with the voice coils? (?:wires |wired )?in (series|parallel)/i)?.[1]?.toLowerCase();
    if (stated === "series" || stated === "parallel") wiring = stated;
    else if (single !== undefined && single === coil * 2) wiring = "series";
    else if (single !== undefined && single === coil / 2) wiring = "parallel";
    else if (re! > 1.3 * coil) wiring = "series";
    else if (re! < 0.7 * coil) wiring = "parallel";
    if (!wiring) {
      return { kind: "skip", reason: `dual voice coil, but Re ${re} Ω doesn't show how the coils were wired`, ...base };
    }
    nominal = wiring === "series" ? coil * 2 : coil / 2;
    if (!stated) {
      const how = single !== undefined && (single === coil * 2 || single === coil / 2) ? `the ${single} Ω impedance` : `Re ${re} Ω`;
      notes.push(`Coil wiring for the published values (${wiring}) inferred from ${how} with ${coil} Ω coils.`);
    }
  }

  const ts = { fs: fs!, qms: qms!, qes: qes!, vas_l: vas!, re: re!, sd_cm2: sd! } as Driver["ts"];
  for (const key of ["qms", "qes", "vas_l"] as const) if (ts[key] === undefined) delete ts[key];
  if (filesOnly && ts.vas_l === undefined) notes.push("No Mms, Cms or Vas on the product page: listed as files only (the maker's FRD/ZMA), not simulated.");
  if (qts !== undefined) ts.qts = qts;
  const le = firstNumber(get(rows, "(Le)"));
  if (le !== undefined) ts.le_mh = le;
  const bl = firstNumber(get(rows, "(BL)", "BL Product"));
  if (bl !== undefined) ts.bl = bl;
  if (mms !== undefined) ts.mms_g = mms;
  if (xmax !== undefined) ts.xmax_mm = xmax;
  const pe = firstNumber(get(rows, "Power Handling (RMS)", "RMS Power"));
  if (pe !== undefined) ts.pe_w = pe;

  const fixed = reconcile(ts, cms, notes);
  if (!fixed) {
    return {
      kind: "skip",
      reason: `published values disagree (${checkConsistency(ts)
        .filter((i) => i.diff > CONSISTENCY_ERROR)
        .map((i) => i.message)
        .join("; ")})`,
      ...base,
    };
  }

  dropImplausible(ts, physical, notes, size_in);

  const typeName = driverType(type, title);
  const driver: Driver = {
    brand: "Dayton Audio",
    model,
    type: typeName,
    ...(typeName === "tweeter" ? tweeterForm(title) : {}),
    nominal_ohms: nominal,
    ...(size_in ? { size_in } : {}),
    ts,
    ...(Object.keys(physical).length ? { physical } : {}),
    ...(files ? { files } : {}),
    sources,
    status: "community",
    ...(wiring ? { voice_coils: 2 as const, ts_wiring: wiring } : {}),
    ...(notes.length ? { notes: notes.join(" ") } : {}),
  };
  return { kind: "driver", driver, ...base };
}

const OPTIONAL_TS = ["qts", "le_mh", "bl", "mms_g", "xmax_mm", "pe_w"] as const;

/**
 * Datasheet slips in optional values (a negative Le, Qts 79, a cutout in inches
 * with no unit) shouldn't throw away the whole entry: convert obvious inch values,
 * drop the rest, and say so.
 */
export function dropImplausible(ts: Driver["ts"], physical: NonNullable<Driver["physical"]>, notes: string[], size_in?: number) {
  const probe = () =>
    validateDriver({ brand: "x", model: "x", type: "woofer", nominal_ohms: 4, ts, physical, sources: [{ kind: "community" }], status: "community" });
  fixPhysical(physical, notes, size_in);
  for (const key of OPTIONAL_TS) {
    const v = ts[key];
    if (v === undefined || !probe().some((e) => e.startsWith(`ts.${key}`))) continue;
    delete ts[key];
    notes.push(`Published ${key.replace(/_.*/, "")} ${v} is implausible, so it's left out.`);
  }
}

/** The length fields of `physical` (mm), with the name a note uses for each. */
const LENGTHS: Record<string, string> = {
  cutout_mm: "cutout",
  cutout_rear_mm: "rear cutout",
  cutout_w_mm: "cutout width",
  cutout_h_mm: "cutout height",
  depth_mm: "depth",
  depth_overall_mm: "overall depth",
  frame_od_mm: "frame diameter",
  frame_w_mm: "frame width",
  frame_h_mm: "frame height",
  flange_mm: "flange thickness",
  magnet_od_mm: "magnet diameter",
  magnet_h_mm: "magnet height",
  bolt_circle_mm: "bolt circle",
  bolt_hole_mm: "bolt hole",
  dome_mm: "dome diameter",
  vc_mm: "voice-coil diameter",
};
/** Values that were in the database before the mechanical fields: a new value that contradicts one of them is the one dropped. */
const ESTABLISHED = new Set(["cutout_mm", "depth_mm", "displacement_l"]);

type Physical = NonNullable<Driver["physical"]>;

/** What the schema says about `physical` alone (everything else on the record is a dummy). */
const physicalErrors = (physical: Physical) =>
  validateDriver({ brand: "x", model: "x", type: "woofer", nominal_ohms: 4, ts: {} as Driver["ts"], physical, sources: [{ kind: "community" }], status: "community" }).filter((e) =>
    e.startsWith("physical"),
  );
const outOfRange = (key: string, v: number) => physicalErrors({ [key]: v } as Physical).some((e) => e.startsWith(`physical.${key}: `));

/**
 * The size and mounting values: read unit-less small numbers as inches, drop the impossible,
 * then drop any value that contradicts the others (the schema's cross-checks: a cutout wider
 * than the frame, a magnet taller than the driver is deep …) and say so.
 */
export function fixPhysical(physical: Physical, notes: string[], size_in?: number) {
  for (const key of Object.keys(LENGTHS) as (keyof typeof LENGTHS)[]) {
    const v = physical[key as keyof Physical] as number | undefined;
    if (v === undefined || !outOfRange(key, v)) continue;
    const name = LENGTHS[key]!;
    const mm = round(v * 25.4, 1);
    if (!outOfRange(key, mm)) {
      (physical as Record<string, number>)[key] = mm;
      notes.push(`Published ${name} ${v} has no unit; read as inches (${mm} mm).`);
    } else {
      delete physical[key as keyof Physical];
      notes.push(`Published ${name} ${v} is implausible, so it's left out.`);
    }
  }
  for (const key of ["weight_kg", "bolt_holes"] as const) {
    const v = physical[key];
    if (v === undefined || (!outOfRange(key, v) && (key !== "bolt_holes" || Number.isInteger(v)))) continue;
    delete physical[key];
    notes.push(`Published ${key === "weight_kg" ? "weight" : "number of bolt holes"} ${v} is implausible, so it's left out.`);
  }
  // A cutout is roughly 70–130 % of the nominal diameter (small drivers have wide frames);
  // anything else is another dimension, such as the magnet.
  const c = physical.cutout_mm;
  if (c !== undefined && size_in !== undefined && size_in >= 3) {
    const ratio = c / (size_in * 25.4);
    if (ratio < 0.7 || ratio > 1.3) {
      delete physical.cutout_mm;
      notes.push(`Published cutout ${c} mm can't fit a ${size_in}" driver, so it's left out.`);
    }
  }
  // Cross-checks between the values. The error names the first value of the pair; when that is an
  // established one (cutout, depth) the newer value it clashes with goes instead.
  for (let pass = 0; pass < 8; pass++) {
    const errors = physicalErrors(physical);
    if (errors.length === 0) break;
    const drop = new Set<string>();
    for (const e of errors) {
      const pair = e.match(/^physical: (\w+) and (\w+) go together/);
      if (pair) {
        drop.add(pair[1]!);
        drop.add(pair[2]!);
        continue;
      }
      if (/^physical: give frame_od_mm/.test(e)) {
        drop.add("frame_w_mm");
        drop.add("frame_h_mm");
        continue;
      }
      const m = e.match(/^physical\.(\w+): /);
      if (!m) continue;
      const key = m[1]!;
      const others = /the frame \(/.test(e) ? ["frame_od_mm", "frame_w_mm", "frame_h_mm"] : [...e.matchAll(/\b([a-z]+(?:_[a-z]+)*_mm)\b/g)].map((x) => x[1]!).filter((k) => k !== key);
      const newer = others.filter((k) => !ESTABLISHED.has(k) && (physical as Record<string, unknown>)[k] !== undefined);
      if (ESTABLISHED.has(key) && newer.length) newer.forEach((k) => drop.add(k));
      else drop.add(key);
    }
    if (drop.size === 0) break;
    for (const k of drop) {
      const v = (physical as Record<string, unknown>)[k];
      if (v === undefined) continue;
      delete (physical as Record<string, unknown>)[k];
      notes.push(`Published ${LENGTHS[k] ?? k} ${v} mm contradicts the other dimensions, so it's left out.`);
    }
  }
}

/**
 * Make published values agree, but only when one value is clearly the odd one out.
 * Returns false if the entry should be left for a human.
 */
export function reconcile(ts: Driver["ts"], cmsMmPerN: number | undefined, notes: string[]): boolean {
  const bad = () => checkConsistency(ts).filter((i) => i.diff > CONSISTENCY_ERROR);
  let issues = bad();
  if (issues.length === 0) return true;

  // Mms disagrees with fs/Vas/Sd. If the published Cms agrees with Mms (fs² = 1/(Mms·Cms)),
  // then Vas is the odd one out; otherwise Mms is.
  if (issues.some((i) => i.param === "mms_g") && ts.mms_g !== undefined) {
    const cmsFromVasM = cmsFromVas(ts.vas_l, ts.sd_cm2); // m/N
    const mmsFromCms = cmsMmPerN !== undefined ? mmsFromFsCms(ts.fs, cmsMmPerN / 1000) * 1000 : undefined;
    if (mmsFromCms !== undefined && Math.abs(mmsFromCms - ts.mms_g) / ts.mms_g < 0.05) {
      const vasFromCms = (ts.vas_l * (cmsMmPerN! / 1000)) / cmsFromVasM;
      notes.push(`Published Vas ${ts.vas_l} L disagrees with Fs, Mms, Cms and Sd; Vas recalculated as ${round(vasFromCms, 1)} L from Cms.`);
      ts.vas_l = round(vasFromCms, 1);
    } else {
      notes.push(`Published Mms ${ts.mms_g} g disagrees with Fs, Vas and Sd, so it's left out (the app derives it).`);
      delete ts.mms_g;
    }
    issues = bad();
  }
  if (issues.some((i) => i.param === "bl") && ts.bl !== undefined) {
    notes.push(`Published Bl ${ts.bl} T·m disagrees with Fs, Mms, Re and Qes, so it's left out (the app derives it).`);
    delete ts.bl;
    issues = bad();
  }
  return issues.length === 0;
}

// ---------------------------------------------------------------------------
// Crawling and writing
// ---------------------------------------------------------------------------

/**
 * On re-import, keep what this importer doesn't produce: a contributed
 * displacement, measurements and community submissions (their sources), and
 * a "verified" status. Dealer-page sources are replaced by Dayton's own.
 * Returns a line for the import report when a fit no longer holds (fits.ts).
 */
export function keepExisting(
  fresh: Driver | PassiveRadiator,
  old: { ts?: Partial<Driver["ts"]>; physical?: Driver["physical"]; sources?: Driver["sources"]; status?: string; plausibility_note?: string; notes?: string; traced?: Driver["traced"]; files?: Driver["files"] },
): string | undefined {
  // A value the maker's page states plainly wrong is put right again after every import (corrections.ts).
  if ("ts" in fresh) applyCorrection(fresh);
  const unfit = "ts" in fresh ? keepFit(fresh, old) : undefined;
  // Sizes the source doesn't list (displacement, sizes read off a dimension drawing or sent with the
  // form) survive a re-import; a kept size that now disagrees with the fresh ones is dropped.
  const kept: string[] = [];
  for (const [k, v] of Object.entries(old.physical ?? {})) {
    if (v === undefined || (fresh.physical as Record<string, unknown> | undefined)?.[k] !== undefined) continue;
    fresh.physical = { ...fresh.physical, [k]: v };
    kept.push(k);
  }
  const clashes = () => validateDriver({ ...(fresh as Driver), physical: fresh.physical }).filter((e) => e.startsWith("physical")).length;
  for (const k of kept) {
    const before = clashes();
    if (!before) break;
    const p = fresh.physical as Record<string, unknown>;
    const v = p[k];
    delete p[k];
    if (clashes() >= before) p[k] = v;
  }
  const extra = (old.sources ?? []).filter((x) => x.kind !== "datasheet" || /issue #\d+/i.test(x.note ?? ""));
  if (extra.length) fresh.sources = [...fresh.sources, ...extra];
  if (old.status === "verified") fresh.status = "verified";
  // A reviewer's note that a flagged value is right (plausibility.ts) survives re-imports.
  if (old.plausibility_note && !fresh.plausibility_note) fresh.plausibility_note = old.plausibility_note;
  // Descriptive notes ("Coaxial driver; values are for the woofer section.") aren't in sheets; keep them.
  const info = old.notes?.match(DESCRIPTIVE_NOTE)?.[0];
  if (info && !fresh.notes?.includes(info)) fresh.notes = fresh.notes ? `${info} ${fresh.notes}` : info;
  // A data-files link a page drops for a run (it comes and goes) stays until the page links another.
  if (old.files?.length && !(fresh as Driver).files) (fresh as Driver).files = old.files;
  // Traced datasheet curves come from their own workflow, never from the source: keep them.
  // Last, so they stay at the end of the file, where the curves workflow writes them.
  if (old.traced && !(fresh as Driver).traced) (fresh as Driver).traced = old.traced;
  // The record's keys in the old file's order: a run that changes no value changes no line (#1596:
  // a kept data-files link or note had moved to the end). Keys new to this run go after the old
  // ones, before the traced curves if the file has them (the curves workflow writes them last).
  const order = Object.keys(old);
  const rec = fresh as unknown as Record<string, unknown>;
  const entries = Object.entries(rec).sort(([a], [b]) => rank(order, a) - rank(order, b));
  for (const [k] of entries) delete rec[k];
  for (const [k, v] of entries) rec[k] = v;
  return unfit;
}

/** A key's place in the old file; a key it doesn't have, just before `traced`, else after them all (the sort keeps their own order). */
const rank = (order: string[], k: string) => {
  const i = order.indexOf(k);
  if (i >= 0) return i;
  const t = order.indexOf("traced");
  return t >= 0 ? t - 0.5 : order.length;
};

/** A leading sentence that describes the driver rather than an import change. */
export const DESCRIPTIVE_NOTE = /^(?:Coaxial driver|Guitar\/bass speaker)[^.]*\./;

const UA = "SpeakerBoxGenius-importer/1.0 (+https://github.com/daliusiv/speaker-box-genius; with Dayton Audio's permission)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const fetchText = (url: string) => getText(url, { headers: { "User-Agent": UA } });

export const slugOf = (model: string) =>
  model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

async function main() {
  const dry = process.argv.includes("--dry-run");
  const delay = Number(process.env.DELAY_MS ?? 1500);
  const today = new Date().toISOString().slice(0, 10);

  const productUrls = new Map<string, string>(); // id → url
  for (const c of CATEGORIES) {
    // The short address works for page 1, but paging only works on the category's own
    // address (e.g. /category/123/full-range-drivers), so follow its page links.
    const first = await fetchText(`${SITE}/category/${c.id}/${c.slug}`);
    await sleep(delay);
    const pager = parsePager(first, c.id);
    const pages = [first];
    for (let page = 2; pager && page <= Math.min(pager.last, 30); page++) {
      pages.push(await fetchText(`${SITE}${pager.path}?pagenum=${page}`));
      await sleep(delay);
    }
    pages.forEach((html, i) => {
      const before = productUrls.size;
      const links = parseCategory(html);
      for (const l of links) productUrls.set(l.match(/\/product\/(\d+)\//)![1]!, l);
      console.log(`${c.slug} p${i + 1}/${pages.length}: ${links.length} links, ${productUrls.size - before} new`);
    });
  }

  const written: string[] = [];
  const adjusted: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const url of productUrls.values()) {
    let p: Parsed;
    try {
      p = parseProduct(await fetchText(url), url, today);
    } catch (e) {
      skipped.push(`${url} — ${(e as Error).message}`);
      continue;
    } finally {
      await sleep(delay);
    }
    if (p.kind === "skip") {
      skipped.push(`[${p.model || "?"}](${url}) — ${p.reason}`);
      continue;
    }
    const slug = slugOf(p.model);
    if (seen.has(slug)) continue; // listed in two categories
    seen.add(slug);
    const dir = join(REPO_ROOT, p.kind === "driver" ? "drivers" : "passive-radiators", "dayton-audio");
    const data = p.kind === "driver" ? p.driver! : p.pr!;
    const errs = p.kind === "driver" ? validateDriver(data) : validatePassiveRadiator(data);
    if (errs.length) {
      skipped.push(`[${p.model}](${url}) — ${errs.join("; ")}`);
      continue;
    }
    const line = `[${p.model}](${url})`;
    written.push(line);
    if (p.notes.length) adjusted.push(`${line} — ${p.notes.join(" ")}`);
    if (!dry) {
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${slug}.json`);
      const unfit = existsSync(file) ? keepExisting(data, JSON.parse(readFileSync(file, "utf8"))) : undefined;
      if (unfit) adjusted.push(`${line} — ${unfit}`);
      if (!existsSync(join(dir, "_brand.json")) && p.kind === "passive-radiator") {
        writeFileSync(join(dir, "_brand.json"), readFileSync(join(REPO_ROOT, "drivers/dayton-audio/_brand.json")));
      }
      writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    }
  }

  const report = [
    `## Dayton Audio import (${today})`,
    "",
    `Products found: ${productUrls.size}. Written: ${written.length}. Adjusted: ${adjusted.length}. Skipped: ${skipped.length}.`,
    "",
    "Source: product pages on daytonaudio.com, used with Dayton Audio's permission (see docs/data-permissions.md).",
    "",
    `### Adjusted (check these against the spec sheet)`,
    ...(adjusted.length ? adjusted.map((s) => `- ${s}`) : ["- none"]),
    "",
    `### Skipped`,
    ...(skipped.length ? skipped.map((s) => `- ${s}`) : ["- none"]),
    "",
  ].join("\n");
  writeFileSync(join(REPO_ROOT, "dayton-import-report.md"), report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(report);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
