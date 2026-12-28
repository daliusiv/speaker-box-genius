import { C, RHO, estimateDriverDisplacement, TS_PARAMS, type TsParam, type TsValues } from "@sbg/engine";
import type { PrParams } from "./state.ts";
import type { CurvesFile, CurvesNote } from "./dbCurves.ts";

/** Shape of db/index.json produced by packages/db-tools/src/bundle.ts */
export interface DbIndex {
  /** Format number of the database files (db-tools/src/dbFormat.ts); missing = 1. */
  format?: number;
  /** Build timestamp; used to make sure brand files match this index. */
  generated?: string;
  drivers: ({
    id: string;
    brand: string;
    model: string;
    type: string;
    ohms: number;
    /** DVC drivers: impedance of one coil. */
    coil_ohms?: number;
    size_in?: number;
    fs?: number;
    qts?: number;
    qes?: number;
    vas_l?: number;
    xmax_mm?: number;
    pe_w?: number;
    sd_cm2?: number;
    /** Tweeters: sensitivity at 2.83 V / 1 m (dB), the datasheet's or worked out from T/S. */
    sens_db?: number;
    /** Baffle cutout and mounting depth, mm (datasheet), for the similar-drivers fit check. */
    cutout_mm?: number;
    depth_mm?: number;
    /** Versions of one driver (impedance / voice coils) share this key: the family's first id. */
    family?: string;
    /** Xmax flagged as implausible (same as `flags` holding xmax-high / xmax-low). */
    xmax_doubtful?: true;
    /** Traced datasheet curves (#1085): fetched with loadCurves when the driver is picked. */
    curves?: CurvesNote;
  } & DataQuality)[];
  passiveRadiators: ({ id: string; brand: string; model: string; size_in?: number; sd_cm2?: number; xmax_mm?: number; xmech?: boolean } & DataQuality)[];
  /** Tweeters with the maker's response files but no complete T/S: for multi-way designs only, never simulated. */
  filesOnly?: { id: string; brand: string; model: string; type: string; ohms: number; size_in?: number; fs: number; sd_cm2: number; sens_db?: number; form?: string; source?: DataQuality["source"]; curves?: CurvesNote }[];
}

/** The tweeter picker's sensitivity column title (#1128). */
export const SENS_TITLE = "Sensitivity at 2.83 V / 1 m: the datasheet's figure, else worked out from T/S";

/** Drivers a new way can pick from: the simulated ones plus the files-only tweeters (multi-way only). */
export function addWayRows(db: DbIndex): DbIndex["drivers"] {
  return [...db.drivers, ...(db.filesOnly ?? [])];
}

/**
 * The Add a way window's drivers for a role (#1286 item 5, T-020): a tweeter way also offers the
 * files-only tweeters; "Not sure" (any driver) and the first way's start don't, so they list the
 * same drivers as the Driver tab.
 */
export function addWayRowsFor(db: DbIndex, role: string, first: boolean): DbIndex["drivers"] {
  return !first && (role === "tweeter" || role === "supertweeter") ? addWayRows(db) : db.drivers;
}

/** Where an entry's values came from, and anything that needs checking (packages/db-tools/src/plausibility.ts). */
export interface DataQuality {
  status?: "community" | "verified";
  source?: "datasheet" | "measured" | "community";
  /** "xmax-high" | "xmax-low" | "size-sd"; absent when nothing looks wrong. */
  flags?: string[];
}

/** True when an entry's Xmax looks wrong for its cone (likely peak-to-peak, or a typo). */
/** Xmax as the driver lists show it (mm): two decimals under 1 mm (a tweeter's 0.25, not 0.3), else one. */
export const xmaxText = (mm: number | undefined) => (mm === undefined ? "–" : mm.toFixed(mm < 1 ? 2 : 1));
export const doubtsXmax = (r: DataQuality | undefined) => !!r?.flags?.some((f) => f === "xmax-high" || f === "xmax-low");

/** One line on what looks wrong, for tooltips and warnings. */
export function flagText(r: DataQuality | undefined): string | undefined {
  const f = r?.flags;
  if (!f?.length) return undefined;
  if (f.includes("xmax-high")) return "Xmax looks too large for this cone (perhaps quoted peak-to-peak). Check the datasheet before relying on excursion and maximum SPL.";
  if (f.includes("xmax-low")) return "Xmax looks too small for this driver (perhaps a typo or inches). Check the datasheet before relying on excursion and maximum SPL.";
  return "The size doesn't match the cone area (Sd). Check the datasheet.";
}

/** Same as the schema's `Physical` (packages/schema/src/index.ts): keep the two in step. */
export interface Physical {
  displacement_l?: number;
  cutout_mm?: number;
  cutout_rear_mm?: number;
  cutout_w_mm?: number;
  cutout_h_mm?: number;
  depth_mm?: number;
  depth_overall_mm?: number;
  frame_od_mm?: number;
  frame_w_mm?: number;
  frame_h_mm?: number;
  flange_mm?: number;
  magnet_od_mm?: number;
  magnet_h_mm?: number;
  bolt_circle_mm?: number;
  bolt_holes?: number;
  bolt_hole_mm?: number;
  dome_mm?: number;
  vc_mm?: number;
  weight_kg?: number;
  vented_pole?: boolean;
  materials?: { cone?: string; surround?: string; frame?: string };
}

/** One driver as stored in a brand file (db/<brand>.json). */
export interface DriverRecord {
  brand: string;
  model: string;
  /** Links to the maker's FRD/ZMA downloads (multi-way). */
  files?: { kind: "frd" | "zma" | "zip"; url: string; measured_on?: "half-space" | "iec-baffle" | "test-box"; box_w_cm?: number; box_h_cm?: number }[];
  form?: string;
  nominal_ohms?: number;
  voice_coils?: number;
  ts_wiring?: "series" | "parallel";
  ts: Record<string, number | undefined>;
  physical?: Physical;
  sources?: { url?: string; note?: string }[];
  /** Where the traced curves were read (the curves themselves are in db/curves/). */
  traced?: { url: string; page: number; retrieved: string; hash: string };
}

/** One passive radiator as stored in a brand file. */
export interface PrRecord {
  brand: string;
  model: string;
  physical?: Physical;
  params: {
    mms_g: number;
    sd_cm2: number;
    /** One of the two, or both: linear Xmax, or only the mechanical limit. */
    xmax_mm?: number;
    xmech_mm?: number;
    qms?: number;
    vas_l?: number;
    cms_mm_per_n?: number;
    fs?: number;
    max_added_mass_g?: number;
  };
}

/** A brand file: db/<brand-slug>.json, built by packages/db-tools/src/bundle.ts. */
export interface Shard {
  drivers: Record<string, DriverRecord>;
  passiveRadiators: Record<string, PrRecord>;
}

const base = () => `${import.meta.env.BASE_URL}db/`;

/** How long a database download may take, body included (ms): a stalled one fails, so cachedLoad tries again next time (#1325). */
export const LOAD_TIMEOUT_MS = 30_000;

/** A database download with a time limit. */
export const dbFetch = (url: string, init: RequestInit = {}, ms = LOAD_TIMEOUT_MS, fetcher: typeof fetch = fetch) => fetcher(url, { ...init, signal: AbortSignal.timeout(ms) });
const shardCache = new Map<string, Promise<Shard>>();

/** Version tag of the loaded index, appended to brand files so a new deploy never mixes with cached ones. */
let version = "";

export async function loadIndex(): Promise<DbIndex> {
  // GitHub Pages lets browsers cache files for 10 minutes; "no-cache" makes the
  // browser check for a newer index on every visit (cheap: 304 if unchanged).
  const r = await dbFetch(base() + "index.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(`index.json: ${r.status}`);
  const index = (await r.json()) as DbIndex;
  version = index.generated ? `?v=${encodeURIComponent(index.generated)}` : "";
  return index;
}

/**
 * One download per key, shared by everyone who asks while it's on its way. A failed one is
 * forgotten, so the next ask tries again (a dropped connection must not lose a brand for the visit).
 */
export function cachedLoad<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    p = load();
    p.catch(() => {
      if (cache.get(key) === p) cache.delete(key);
    });
    cache.set(key, p);
  }
  return p;
}

function loadShard(brandSlug: string): Promise<Shard> {
  return cachedLoad(shardCache, brandSlug, () =>
    dbFetch(`${base()}${brandSlug}.json${version}`).then((r) => {
      if (!r.ok) throw new Error(`${brandSlug}.json: ${r.status}`);
      return r.json() as Promise<Shard>;
    }),
  );
}

const brandOf = (id: string) => id.split("/")[0]!;

const curvesCache = new Map<string, Promise<CurvesFile>>();

/** A driver's traced datasheet curves, by the hash the index (or a link) names. Old hashes stay published. */
export function loadCurves(id: string, hash: string): Promise<CurvesFile> {
  const key = `${id}.${hash}`;
  // Named by content, so the browser may keep it: no version tag.
  return cachedLoad(curvesCache, key, () =>
    dbFetch(`${base()}curves/${key}.json`).then((r) => {
      if (!r.ok) throw new Error(`curves ${key}: ${r.status}`);
      return r.json() as Promise<CurvesFile>;
    }),
  );
}

/** Published displacement, or a rough estimate from cutout and depth. */
function displacementOf(p: Physical | undefined): number | undefined {
  if (!p) return undefined;
  if (p.displacement_l !== undefined) return p.displacement_l;
  // Overall depth stands in when only that is published.
  const depth = p.depth_mm ?? p.depth_overall_mm;
  if (p.cutout_mm !== undefined && depth !== undefined) {
    return Math.round(estimateDriverDisplacement(p.cutout_mm, depth) * 100) / 100;
  }
  return undefined;
}

export interface LoadedDriver {
  /** The database id ("brand/model"); absent for drivers that didn't come from the database. */
  id?: string;
  name: string;
  brand: string;
  nominal_ohms?: number;
  /** Every published T/S value, as "entered" values for the solver. */
  ts: TsValues;
  le_mh?: number;
  l2_mh?: number;
  r2_ohm?: number;
  xmax_mm?: number;
  pe_w?: number;
  displacement_l?: number;
  /** DVC drivers: the wiring the published T/S values were measured with. */
  dvcWiring?: "series" | "parallel";
  /** Its frame (mm, the largest side), when the datasheet gives it. */
  frame_mm?: number;
  /** Baffle cutout (mm), if the database has it. */
  cutout_mm?: number;
  /** Mounting depth (mm), if the database has it. */
  depth_mm?: number;
  /** Where the values came from, for the credit line under the driver name. */
  source?: { url?: string; via?: "driver-base" };
  /** Links to the maker's FRD/ZMA downloads, and what the response was measured on. */
  files?: DriverRecord["files"];
  /** Where the database's traced curves were read (#1085). */
  traced?: DriverRecord["traced"];
}

/** The first source with a link, and whether it came through driver-base (CC BY 4.0, credit required). */
export function sourceOf(sources: { url?: string; note?: string }[] | undefined): LoadedDriver["source"] {
  const s = sources?.find((x) => x.url) ?? sources?.[0];
  if (!s) return undefined;
  return { url: s.url, ...(/driver-base/.test(s.note ?? "") ? { via: "driver-base" as const } : {}) };
}

export async function loadDriver(id: string): Promise<LoadedDriver> {
  const rec = (await loadShard(brandOf(id))).drivers[id];
  if (!rec) throw new Error(`Driver ${id} not found`);
  return driverFromRecord(id, rec);
}

/** A driver's frame from its datasheet (mm, its largest side), or undefined when it gives none. */
export function frameOfPhysical(p: Physical | undefined): number | undefined {
  if (p?.frame_w_mm && p.frame_h_mm) return Math.max(p.frame_w_mm, p.frame_h_mm);
  return p?.frame_od_mm || undefined;
}

/** A brand file's driver record as the app loads it (also used by the local MCP server). */
export function driverFromRecord(id: string, rec: DriverRecord): LoadedDriver {
  const ts: TsValues = {};
  for (const k of Object.keys(TS_PARAMS) as TsParam[]) {
    const v = rec.ts[k];
    if (typeof v === "number") ts[k] = v;
  }
  return {
    id,
    name: `${rec.brand} ${rec.model}`,
    brand: rec.brand,
    nominal_ohms: rec.nominal_ohms,
    ts,
    le_mh: rec.ts.le_mh,
    l2_mh: rec.ts.l2_mh,
    r2_ohm: rec.ts.r2_ohm,
    xmax_mm: rec.ts.xmax_mm,
    pe_w: rec.ts.pe_w,
    displacement_l: displacementOf(rec.physical),
    dvcWiring: rec.voice_coils === 2 ? (rec.ts_wiring ?? "parallel") : undefined,
    ...(rec.files?.length ? { files: rec.files } : {}),
    ...(rec.traced ? { traced: rec.traced } : {}),
    cutout_mm: rec.physical?.cutout_mm,
    depth_mm: rec.physical?.depth_mm ?? rec.physical?.depth_overall_mm,
    frame_mm: frameOfPhysical(rec.physical),
    source: sourceOf(rec.sources),
  };
}

/** A database driver's mechanical sizes and form, for drawing it (driverMechanics.ts). */
export async function loadDriverMechanics(id: string): Promise<{ physical?: Physical; form?: string }> {
  const rec = (await loadShard(brandOf(id))).drivers[id];
  if (!rec) throw new Error(`Driver ${id} not found`);
  return { ...(rec.physical ? { physical: rec.physical } : {}), ...(rec.form ? { form: rec.form } : {}) };
}

export async function loadPassiveRadiator(id: string): Promise<LoadedPr> {
  const rec = (await loadShard(brandOf(id))).passiveRadiators[id];
  if (!rec) throw new Error(`Passive radiator ${id} not found`);
  return passiveRadiatorFromRecord(rec);
}

export type LoadedPr = { name: string; params: PrParams; displacement_l?: number; cutout_mm?: number; maxAdded_g?: number };

/** A brand file's passive radiator record as the app loads it. */
export function passiveRadiatorFromRecord(rec: PrRecord): LoadedPr {
  const p = rec.params;
  const sd = p.sd_cm2 / 1e4;
  let vas = p.vas_l;
  if (vas === undefined) {
    // Convert compliance to an equivalent volume so the app only has to deal with one form.
    const cms = p.cms_mm_per_n !== undefined ? p.cms_mm_per_n / 1000 : 1 / ((2 * Math.PI * p.fs!) ** 2 * (p.mms_g / 1000));
    vas = cms * RHO * C * C * sd * sd * 1000;
  }
  return {
    name: `${rec.brand} ${rec.model}`,
    params: {
      mms_g: p.mms_g,
      sd_cm2: p.sd_cm2,
      xmax_mm: p.xmax_mm ?? p.xmech_mm!,
      qms: p.qms ?? 10,
      vas_l: Math.round(vas * 10) / 10,
      ...(p.xmax_mm === undefined ? { xmech: true } : {}),
    },
    displacement_l: displacementOf(rec.physical),
    cutout_mm: rec.physical?.cutout_mm,
    ...(p.max_added_mass_g !== undefined ? { maxAdded_g: p.max_added_mass_g } : {}),
  };
}

/** Ids of drivers offered as passive radiators carry this prefix (PR and driver ids can coincide). */
export const DRIVER_AS_PR = "driver:";

/**
 * A driver used as a passive radiator: an unpowered woofer works like a PR (its coil left
 * unconnected, so only its mechanical losses damp it: Q = Qms). Mms comes from the
 * datasheet or, if missing, from Fs, Vas and Sd. Its displacement (magnet and all) counts.
 */
export async function loadDriverAsPassiveRadiator(id: string): Promise<LoadedPr> {
  const rec = (await loadShard(brandOf(id))).drivers[id];
  if (!rec) throw new Error(`Driver ${id} not found`);
  return driverAsPassiveRadiatorFromRecord(rec);
}

/** A driver record used as a passive radiator (throws when it lacks Sd, Vas or Xmax). */
export function driverAsPassiveRadiatorFromRecord(rec: DriverRecord): LoadedPr {
  const t = rec.ts;
  const sd = t.sd_cm2!;
  const vas = t.vas_l!;
  const xmax = t.xmax_mm;
  if (!(sd > 0) || !(vas > 0) || !(xmax !== undefined && xmax > 0)) throw new Error("This driver lacks Sd, Vas or Xmax");
  let mms = t.mms_g;
  if (!(mms !== undefined && mms > 0)) {
    const cms = vas / 1000 / (RHO * C * C * (sd / 1e4) ** 2);
    mms = (1 / ((2 * Math.PI * t.fs!) ** 2 * cms)) * 1000;
  }
  return {
    name: `${rec.brand} ${rec.model} (as PR)`,
    params: { mms_g: Math.round(mms * 10) / 10, sd_cm2: sd, xmax_mm: xmax, qms: t.qms ?? 5, vas_l: vas },
    displacement_l: displacementOf(rec.physical),
    cutout_mm: rec.physical?.cutout_mm,
  };
}

/** A PR from the PR browser: a real passive radiator, or a driver used as one. */
export function loadPrChoice(id: string) {
  return id.startsWith(DRIVER_AS_PR) ? loadDriverAsPassiveRadiator(id.slice(DRIVER_AS_PR.length)) : loadPassiveRadiator(id);
}
