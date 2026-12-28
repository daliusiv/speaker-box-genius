/**
 * The app matrix's drivers (#1570): for each role a few from the database, small / typical / large,
 * 4, 8 and 16 Ω, with and without traced datasheet curves. Index 0 of each list is the one the
 * plain cases use. The nightly run (#1578) draws from the whole database instead.
 */
import { readdirSync, readFileSync } from "node:fs";
import { driverFromRecord, type LoadedDriver } from "../../src/library.ts";
import type { WayRole } from "../../src/speaker.ts";
import { at283V, type CurvesFile } from "../../src/dbCurves.ts";
import { curvesFile, tracedHash } from "../../../db-tools/src/tracedHash.ts";

export const DRIVER_IDS: Partial<Record<WayRole, readonly string[]>> = {
  subwoofer: ["sb-acoustics/sb34nrx75-6", "18-sound/15lw2400-4ohm", "18-sound/18lw2500-8ohm", "18-sound/8cx401f"],
  woofer: ["sb-acoustics/sb23nrxs45-8", "18-sound/10mb600-16ohm", "bc-speakers/12nw76-4ohm", "sb-acoustics/sb17nrx2c35-8"],
  midbass: ["sb-acoustics/sb17nrxc35-8", "18-sound/6nd430-4ohm", "18-sound/6nd430-16ohm", "monacor/sp-60-4ohm"],
  mid: ["sb-acoustics/sb12nrx25-8", "dayton-audio/nd105-8", "purifi/ptt4-0m04-nac-03", "dayton-audio/e150mr-4"],
  tweeter: ["sb-acoustics/sb26adc-c000-4", "dayton-audio/dc28f-8", "dayton-audio/cf18n-4", "sb-acoustics/sb29rdc-c000-4"],
  supertweeter: ["sb-acoustics/sb29rdc-c000-4", "dayton-audio/cf18n-4", "dayton-audio/dc28f-8", "sb-acoustics/sb26adc-c000-4"],
};

const cache = new Map<string, LoadedDriver>();
export function driverById(id: string): LoadedDriver {
  let d = cache.get(id);
  if (!d) {
    d = driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../../drivers/${id}.json`, import.meta.url), "utf8")));
    cache.set(id, d);
  }
  return d;
}

const traced = new Map<string, { hash: string; model: string; file: CurvesFile } | null>();
/**
 * The driver's traced datasheet curves as the app gives them to a way (App's giveCurves: the bundle's
 * curves file, moved to 2.83 V by at283V), or null when it has none.
 */
export function curvesFor(id: string): { hash: string; model: string; file: CurvesFile } | null {
  if (!traced.has(id)) {
    const rec = JSON.parse(readFileSync(new URL(`../../../../drivers/${id}.json`, import.meta.url), "utf8"));
    const t = rec.traced;
    traced.set(
      id,
      t && (t.frd || t.zma)
        ? {
            hash: tracedHash(t),
            model: rec.model,
            file: at283V(curvesFile(t) as CurvesFile, rec.nominal_ohms),
          }
        : null,
    );
  }
  return traced.get(id)!;
}

/**
 * APP_MATRIX_DRIVERS=all (the nightly run, #1578): each case's drivers are drawn from the whole
 * database by role (the record's type), seeded by the case (`drawFor`), so a case gets the same
 * drivers every time it is built and a failure can be run again.
 */
export const ALL_DRIVERS = process.env.APP_MATRIX_DRIVERS === "all";
const ROLE_TYPES: Record<WayRole, readonly string[]> = {
  subwoofer: ["subwoofer"],
  woofer: ["woofer"],
  midbass: ["midbass"],
  mid: ["midrange", "full-range"],
  fullrange: ["full-range"],
  driver: ["woofer", "midbass", "midrange", "full-range", "subwoofer", "tweeter"],
  tweeter: ["tweeter"],
  supertweeter: ["tweeter"],
};
let pools: Map<string, string[]> | null = null;
function poolOf(role: WayRole): string[] {
  if (!pools) {
    pools = new Map();
    const root = new URL("../../../../drivers/", import.meta.url);
    for (const brand of readdirSync(root, { withFileTypes: true })) {
      if (!brand.isDirectory()) continue;
      for (const f of readdirSync(new URL(`${brand.name}/`, root)).sort()) {
        if (!f.endsWith(".json") || f.startsWith("_")) continue;
        const type = JSON.parse(readFileSync(new URL(`${brand.name}/${f}`, root), "utf8")).type as string;
        pools.set(type, [...(pools.get(type) ?? []), `${brand.name}/${f.slice(0, -5)}`]);
      }
    }
  }
  return ROLE_TYPES[role].flatMap((t) => pools!.get(t) ?? []);
}

/** The case whose drivers are drawn now (whole-database runs only). */
let draw: number | null = null;
export const drawFor = (seed: number) => {
  draw = seed;
};
/** Drivers named by a test, by role, in place of the draw: a draw changes with every driver added to the database. */
let pinned: Partial<Record<WayRole, string>> = {};
export const pinDrivers = (ids: Partial<Record<WayRole, string>>) => {
  pinned = ids;
};

/** FNV-1a, for the draw. */
const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/** Variant v of a role's driver (wraps round its list); in a whole-database run, the case's draw for that role. */
export const driverFor = (role: WayRole, v: number): { id: string; driver: LoadedDriver } => {
  const pin = pinned[role];
  if (pin) return { id: pin, driver: driverById(pin) };
  if (ALL_DRIVERS && draw !== null) {
    const pool = poolOf(role);
    const id = pool[hash(`${draw}.${role}.${v}`) % pool.length]!;
    return { id, driver: driverById(id) };
  }
  const list = DRIVER_IDS[role] ?? DRIVER_IDS.woofer!;
  const id = list[v % list.length]!;
  return { id, driver: driverById(id) };
};
