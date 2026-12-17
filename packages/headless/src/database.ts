/**
 * Where driver and passive radiator data comes from. The app loads db/index.json and one
 * db/<brand>.json per brand (packages/db-tools/src/bundle.ts); a Database hands out the same
 * two shapes, whether they come from the live site, a cache, or a repo checkout.
 */
import {
  driverAsPassiveRadiatorFromRecord,
  driverFromRecord,
  passiveRadiatorFromRecord,
  DRIVER_AS_PR,
  type DbIndex,
  type DriverRecord,
  type LoadedDriver,
  type LoadedPr,
  type PrRecord,
  type Shard,
} from "../../web/src/library.ts";
import { DB_FORMAT } from "../../db-tools/src/dbFormat.ts";

export type { DbIndex, DriverRecord, LoadedDriver, LoadedPr, PrRecord, Shard };
export { DRIVER_AS_PR };

export interface Database {
  /** Where the data comes from, for messages ("speakerboxgenius.com", "cache", a path). */
  readonly label: string;
  index(): Promise<DbIndex>;
  /** One brand file; rejects when the brand doesn't exist. */
  shard(brandSlug: string): Promise<Shard>;
}

export const brandOf = (id: string) => id.split("/")[0]!;

/**
 * The brand isn't in the database: the id asked for doesn't exist. Every other failure (no
 * network, a damaged or newer database) is a different error, so a caller is never told that a
 * real driver doesn't exist because its brand file couldn't be read.
 */
export class NoBrandError extends Error {
  constructor(brand: string) {
    super(`No brand "${brand}" in the database`);
    this.name = "NoBrandError";
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The words for a database file this version can't read, from where it came. */
export const unreadable = (where: string) =>
  `The driver database at ${where} isn't in a form this version reads (it may be newer): update with npx -y speaker-box-genius@latest, or pass --db <repo checkout>`;

/** The format number an index.json declares; one written before the field existed is format 1. */
export const indexFormat = (v: Record<string, unknown>): unknown => v.format ?? 1;

/**
 * An index.json this version can read: a format number it knows (1 to DB_FORMAT) and the fields
 * search and the PR finder use. A newer format is refused even when it looks readable.
 */
export function isIndex(v: unknown): v is DbIndex {
  if (!isObj(v)) return false;
  const format = indexFormat(v);
  if (!Number.isInteger(format) || (format as number) < 1 || (format as number) > DB_FORMAT) return false;
  return Array.isArray(v.drivers) && Array.isArray(v.passiveRadiators);
}

/** A <brand>.json this version can read. */
export function isShard(v: unknown): v is Shard {
  return isObj(v) && isObj(v.drivers) && isObj(v.passiveRadiators);
}

async function shardOf(db: Database, id: string): Promise<Shard | null> {
  try {
    return await db.shard(brandOf(id));
  } catch (e) {
    if (e instanceof NoBrandError) return null;
    throw e;
  }
}

export async function driverRecord(db: Database, id: string): Promise<DriverRecord | null> {
  const shard = await shardOf(db, id);
  if (!shard || !Object.hasOwn(shard.drivers, id)) return null;
  const rec = shard.drivers[id]!;
  if (!isObj(rec) || !isObj(rec.ts)) throw new Error(unreadable(db.label));
  return rec;
}

export async function prRecord(db: Database, id: string): Promise<PrRecord | null> {
  const shard = await shardOf(db, id);
  if (!shard || !Object.hasOwn(shard.passiveRadiators, id)) return null;
  const rec = shard.passiveRadiators[id]!;
  if (!isObj(rec) || !isObj(rec.params)) throw new Error(unreadable(db.label));
  return rec;
}

/** A database driver as the app loads it; null when the id isn't in the database. */
export async function loadDriverFrom(db: Database, id: string): Promise<LoadedDriver | null> {
  const rec = await driverRecord(db, id);
  return rec ? driverFromRecord(id, rec) : null;
}

/** A database PR (or "driver:<id>", a driver used as one) as the app loads it; null when not found. */
export async function loadPrFrom(db: Database, id: string): Promise<LoadedPr | null> {
  if (id.startsWith(DRIVER_AS_PR)) {
    const rec = await driverRecord(db, id.slice(DRIVER_AS_PR.length));
    return rec ? driverAsPassiveRadiatorFromRecord(rec) : null;
  }
  const rec = await prRecord(db, id);
  return rec ? passiveRadiatorFromRecord(rec) : null;
}

/** A Database held in memory (tests, and sources that have everything already). */
export function memoryDatabase(index: DbIndex, shards: Readonly<Record<string, Shard>>, label = "memory"): Database {
  return {
    label,
    index: async () => index,
    shard: async (brand) => {
      if (!Object.hasOwn(shards, brand)) throw new NoBrandError(brand);
      return shards[brand]!;
    },
  };
}
