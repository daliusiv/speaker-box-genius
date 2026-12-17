/**
 * The two shapes the web app (and the local MCP server) load, built from a validated database:
 * db/index.json (search index) and one db/<brand-slug>.json per brand. Pure: no file access.
 */
import type { LoadResult } from "./load.ts";
import { prTravel, type Source } from "../../schema/src/index.ts";
import { doubtsXmax } from "./plausibility.ts";
import { variantFamilies } from "./variants.ts";
import { curvesFile, tracedHash } from "./tracedHash.ts";
import type { Driver } from "../../schema/src/index.ts";
import { DB_FORMAT } from "./dbFormat.ts";
import { C, RHO } from "../../engine/src/constants.ts";
import { sensitivity1W } from "../../engine/src/similar.ts";

export { DB_FORMAT };

/**
 * Sensitivity at 2.83 V / 1 m (dB), for the tweeter picker (#1084): the datasheet's figure
 * (traced.sensitivity_db at its reference; 1 W into the nominal impedance is 8/Z W at 2.83 V),
 * else worked out from T/S: 112.1 + 10·log10 η0 at 1 W, plus 10·log10(8/Re) for 2.83 V into Re.
 */
export function sensDb(d: Driver): number | undefined {
  const t = d.traced;
  const round = (x: number) => Math.round(x * 10) / 10;
  if (t?.sensitivity_db !== undefined && t.ref) return round(t.ref === "1W/1m" ? t.sensitivity_db + 10 * Math.log10(8 / d.nominal_ohms) : t.sensitivity_db);
  const { bl, mms_g, sd_cm2, re } = d.ts;
  if (!(re > 0)) return undefined;
  let spl1w: number | null = null;
  if (bl && mms_g && sd_cm2) {
    const sd = sd_cm2 / 1e4;
    const mms = mms_g / 1000;
    spl1w = 112.1 + 10 * Math.log10((RHO * bl ** 2 * sd ** 2) / (2 * Math.PI * C * re * mms ** 2));
  } else spl1w = sensitivity1W(d.ts);
  return spl1w === null || !Number.isFinite(spl1w) ? undefined : round(spl1w + 10 * Math.log10(8 / re));
}

/** The index's note of a driver's traced curves: their hash and which curves there are (#1086). */
const curvesNote = (d: Driver) =>
  d.traced
    ? { hash: tracedHash(d.traced), has: [d.traced.frd && "frd", d.traced.zma && "zma", d.traced.off?.length && "off"].filter(Boolean) as string[] }
    : undefined;

/**
 * A driver's size (inches) for the lists: the record's, else a tweeter's dome from its voice coil
 * (a dome or ring is the coil's diameter), to the nearest ⅛″ as datasheets give them (#1254).
 */
export const sizeOf = (d: Driver): number | undefined =>
  d.size_in ?? (d.type === "tweeter" && d.physical?.vc_mm ? Math.round((d.physical.vc_mm / 25.4) * 8) / 8 : undefined);

/** Where the values came from, for the app's badges: measured beats datasheet beats community. */
const sourceKind = (sources: Source[]) =>
  sources.some((s) => s.kind === "measured") ? "measured" : sources.some((s) => s.kind === "datasheet") ? "datasheet" : "community";

export function buildIndex(db: LoadResult, generated: string = new Date().toISOString()) {
  // Versions of one driver (impedance / voice coils) share a family key: the first id in the family.
  const families = variantFamilies(db.drivers);
  return {
    // Readers refuse a higher number (packages/headless/src/database.ts).
    format: DB_FORMAT,
    generated,
    brands: Object.fromEntries(db.brands),
    // Tweeters with files only (no complete T/S) can't be simulated: listed apart, for multi-way designs.
    filesOnly: db.drivers
      .filter((e) => e.data.files_only)
      .map(({ id, data: d }) => ({ id, brand: d.brand, model: d.model, type: d.type, ohms: d.nominal_ohms, size_in: sizeOf(d), fs: d.ts.fs, sd_cm2: d.ts.sd_cm2, sens_db: sensDb(d), form: d.form, source: sourceKind(d.sources), curves: curvesNote(d) })),
    drivers: db.drivers.filter((e) => !e.data.files_only).map(({ id, data: d, flags }) => ({
      id,
      brand: d.brand,
      model: d.model,
      type: d.type,
      ohms: d.nominal_ohms,
      // DVC: per-coil impedance, for labels like "2+2 Ω".
      coil_ohms: d.voice_coils === 2 ? (d.ts_wiring === "series" ? d.nominal_ohms / 2 : d.nominal_ohms * 2) : undefined,
      size_in: sizeOf(d),
      fs: d.ts.fs,
      qts: d.ts.qts ?? (d.ts.qms * d.ts.qes) / (d.ts.qms + d.ts.qes),
      // For EBP (Fs/Qes) in the picker's "Suits" filter.
      qes: d.ts.qes,
      vas_l: d.ts.vas_l,
      xmax_mm: d.ts.xmax_mm,
      pe_w: d.ts.pe_w,
      // Sensitivity at 2.83 V / 1 m (dB), stated or from T/S: the tweeter picker's column (#1084).
      // Tweeters only: the tweeter picker is the only reader, and all drivers would add ~6 KB gzipped.
      sens_db: d.type === "tweeter" ? sensDb(d) : undefined,
      // For "use a driver as a passive radiator".
      sd_cm2: d.ts.sd_cm2,
      // For substitute scoring (similar drivers): fit check and own-versions filter.
      cutout_mm: d.physical?.cutout_mm,
      // Overall depth stands in when only that is published (as depth_mm held before the split).
      depth_mm: d.physical?.depth_mm ?? d.physical?.depth_overall_mm,
      family: families.get(id)?.[0],
      // Xmax flagged as implausible (plausibility.ts): scoring treats it as missing.
      xmax_doubtful: doubtsXmax(flags.map((f) => f.code)) || undefined,
      status: d.status,
      source: sourceKind(d.sources),
      // Values to check against the datasheet (plausibility.ts); only when there are any.
      flags: flags.length ? flags.map((f) => f.code) : undefined,
      // Traced datasheet curves (#1085): fetched from curves/<id>.<hash>.json when the driver is picked.
      curves: curvesNote(d),
    })),
    passiveRadiators: db.passiveRadiators.map(({ id, data: p, flags }) => ({
      id,
      brand: p.brand,
      model: p.model,
      size_in: p.size_in,
      sd_cm2: p.params.sd_cm2,
      xmax_mm: prTravel(p.params).mm,
      // No linear Xmax published: the figure is the mechanical limit.
      xmech: prTravel(p.params).mechanical || undefined,
      status: p.status,
      source: sourceKind(p.sources),
      flags: flags.length ? flags.map((f) => f.code) : undefined,
    })),
  };
}

export type BrandShard = { drivers: Record<string, unknown>; passiveRadiators: Record<string, unknown> };

/** Full records, grouped by brand slug. */
export function buildShards(db: LoadResult): Map<string, BrandShard> {
  const shards = new Map<string, BrandShard>();
  const shard = (brand: string) => {
    let s = shards.get(brand);
    if (!s) shards.set(brand, (s = { drivers: {}, passiveRadiators: {} }));
    return s;
  };
  // Traced curves live in their own files (buildCurves); the shard keeps where they were read.
  for (const e of db.drivers) {
    const { traced, ...rest } = e.data;
    shard(e.id.split("/")[0]!).drivers[e.id] = traced
      ? { ...rest, traced: { url: traced.url, page: traced.page, retrieved: traced.retrieved, hash: tracedHash(traced) } }
      : e.data;
  }
  for (const e of db.passiveRadiators) shard(e.id.split("/")[0]!).passiveRadiators[e.id] = e.data;
  return shards;
}

/**
 * One file per driver per curve version: curves/<brand>/<id>.<hash>.json. Earlier versions
 * (`traced.previous`) are written too, so a design saved with them still opens with them.
 */
export function buildCurves(db: LoadResult): Map<string, ReturnType<typeof curvesFile>> {
  const out = new Map<string, ReturnType<typeof curvesFile>>();
  for (const { id, data: d } of db.drivers) {
    const t = d.traced;
    if (!t) continue;
    out.set(`curves/${id}.${tracedHash(t)}.json`, curvesFile(t));
    for (const p of t.previous ?? []) out.set(`curves/${id}.${p.hash}.json`, curvesFile(t, p));
  }
  return out;
}
