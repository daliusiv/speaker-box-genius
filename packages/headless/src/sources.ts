/**
 * Where the database comes from on a machine with a file system: a repo checkout, or the public
 * site with a local cache. NODE ONLY (node:fs, node:os, node:path, global fetch); don't import
 * this file from browser code. The browser app has its own loader in packages/web/src/library.ts.
 *
 * The site source only ever sends GET requests for the public db files (index.json, <brand>.json
 * for a brand the index lists), with an If-None-Match header for the index. Nothing else leaves
 * the machine.
 */
import { mkdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildIndex, buildShards } from "../../db-tools/src/bundleData.ts";
import { loadDatabase, REPO_ROOT } from "../../db-tools/src/load.ts";
import { brandOf, isIndex, isShard, NoBrandError, unreadable, type Database, type DbIndex, type Shard } from "./database.ts";

export { REPO_ROOT };

/** A repo checkout (a folder holding drivers/ and passive-radiators/), read and validated on first use. */
export function treeDatabase(root: string = REPO_ROOT): Database {
  let loaded: { index: DbIndex; shards: Map<string, Shard> } | undefined;
  const load = () => {
    if (loaded) return loaded;
    const db = loadDatabase(root);
    if (db.errors.length > 0) throw new Error(`The database in ${root} has errors:\n${db.errors.join("\n")}`);
    const index: unknown = buildIndex(db);
    // The same check as the site's index, so a checkout built by a newer version is refused alike.
    if (!isIndex(index)) throw new Error(unreadable(root));
    loaded = { index, shards: buildShards(db) as unknown as Map<string, Shard> };
    return loaded;
  };
  return {
    label: root,
    index: async () => load().index,
    shard: async (brand) => {
      const s = load().shards.get(brand);
      if (!s) throw new NoBrandError(brand);
      return s;
    },
  };
}

export const DEFAULT_SITE_DB = "https://speakerboxgenius.com/db/";
const HOUR_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const UNREACHABLE =
  "Can't reach speakerboxgenius.com and nothing cached yet: run once online, or pass --db <repo checkout>";

/** Per-user cache folder: %LOCALAPPDATA% on Windows, else $XDG_CACHE_HOME or ~/.cache, + speaker-box-genius/db. */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string {
  const root =
    platform === "win32"
      ? env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
      : env.XDG_CACHE_HOME || join(homedir(), ".cache");
  return join(root, "speaker-box-genius", "db");
}

export interface SiteDatabaseOptions {
  /** Folder URL of the db files. Default https://speakerboxgenius.com/db/ */
  base?: string;
  cacheDir?: string;
  /** Use the cache only; never touch the network. */
  offline?: boolean;
  fetch?: typeof fetch;
  /** How long a cached index counts as fresh. Default 1 hour. */
  maxAgeMs?: number;
}

const BRAND_SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Brand slugs that have a brand file: the first part of every id the index lists. Kept per index. */
const brandsByIndex = new WeakMap<DbIndex, ReadonlySet<string>>();
function indexBrands(index: DbIndex): ReadonlySet<string> {
  let s = brandsByIndex.get(index);
  if (!s) {
    s = new Set([...index.drivers, ...index.passiveRadiators, ...(index.filesOnly ?? [])].map((e) => brandOf(e.id)));
    brandsByIndex.set(index, s);
  }
  return s;
}

/** A 200 whose body isn't JSON: a captive portal, a proxy's page, a broken deploy. */
const notTheDatabase = (url: string) =>
  `${url} answered with something that isn't the driver database (a network login page or proxy?): try again, or pass --db <repo checkout>`;

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Write via a temp file and rename, so a reader (or a crash) never sees half a file. */
function writeAtomic(path: string, text: string) {
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

interface CachedIndex {
  etag?: string;
  index: DbIndex;
}
interface CachedShard {
  generated: string;
  shard: Shard;
}

/** The public site's database, with a local cache that also serves when the network is down. */
export function siteDatabase(opts: SiteDatabaseOptions = {}): Database {
  let base = opts.base ?? DEFAULT_SITE_DB;
  if (!base.endsWith("/")) base += "/";
  const cacheDir = opts.cacheDir ?? defaultCacheDir();
  const maxAge = opts.maxAgeMs ?? HOUR_MS;
  const doFetch = opts.fetch ?? fetch;
  const indexFile = join(cacheDir, "index.json");

  const get = (url: string, headers?: Record<string, string>) =>
    doFetch(url, { method: "GET", headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

  /**
   * Write a downloaded file to the cache. A cache that can't be written (a read-only home, a full
   * disk) only means the next run downloads it again: the data in hand is still answered (#1323).
   */
  const keep = (file: string, text: string) => {
    try {
      mkdirSync(cacheDir, { recursive: true });
      writeAtomic(file, text);
    } catch {
      /* not cached this time */
    }
  };

  let memo: { index: DbIndex; at: number } | undefined;
  let pending: Promise<DbIndex> | undefined;

  async function loadIndex(): Promise<DbIndex> {
    const read = readJson<CachedIndex>(indexFile);
    // A cache written by an older or newer version that this one can't read counts as none.
    const cached = read && isIndex(read.index) ? read : undefined;
    if (opts.offline) {
      if (!cached) throw new Error(read ? unreadable(indexFile) : UNREACHABLE);
      return cached.index;
    }
    let ageMs = Infinity;
    if (cached) {
      try {
        ageMs = Date.now() - statSync(indexFile).mtimeMs;
      } catch {
        /* treat as stale */
      }
      if (ageMs >= 0 && ageMs < maxAge) return cached.index;
    }
    let problem = UNREACHABLE;
    try {
      const r = await get(`${base}index.json`, cached?.etag ? { "If-None-Match": cached.etag } : undefined);
      if (r.status === 304 && cached) {
        const now = new Date();
        utimesSync(indexFile, now, now);
        return cached.index;
      }
      if (!r.ok) throw new Error(`index.json: ${r.status}`);
      const index: unknown = await r.json().catch(() => {
        problem = notTheDatabase(`${base}index.json`);
        throw new Error(problem);
      });
      if (!isIndex(index)) {
        problem = unreadable(base);
        throw new Error(problem);
      }
      const etag = r.headers.get("etag") ?? undefined;
      keep(indexFile, JSON.stringify({ ...(etag ? { etag } : {}), index } satisfies CachedIndex));
      return index;
    } catch {
      if (cached) return cached.index; // any age beats nothing
      throw new Error(problem);
    }
  }

  const shardFetches = new Map<string, Promise<Shard>>();
  /** Brands served from an older cached copy because the current one couldn't be fetched. */
  const stale = new Set<string>();

  async function loadShard(brand: string, generated: string): Promise<Shard> {
    const file = join(cacheDir, `${brand}.json`);
    const read = readJson<CachedShard>(file);
    const cached = read && isShard(read.shard) ? read : undefined;
    if (cached && cached.generated === generated) return cached.shard;
    // From here on a cached copy of an earlier index, when there is one, beats an error (as the index's does).
    // It isn't kept for the session either: the next call tries the network again.
    const fallback = (problem: string) => {
      if (!cached) throw new Error(problem);
      stale.add(brand);
      return cached.shard;
    };
    if (opts.offline) return fallback(`Brand "${brand}" isn't cached and offline mode is on`);
    const url = `${base}${brand}.json?v=${encodeURIComponent(generated)}`;
    let r: Response;
    try {
      r = await get(url);
    } catch {
      return fallback(`Can't reach ${base} to fetch brand "${brand}" and it isn't cached yet: try again, or pass --db <repo checkout>`);
    }
    if (r.status === 404) throw new NoBrandError(brand);
    if (!r.ok) return fallback(`${base}${brand}.json answered ${r.status}: try again later, or pass --db <repo checkout>`);
    const shard: unknown = await r.json().catch(() => undefined);
    if (shard === undefined) return fallback(notTheDatabase(`${base}${brand}.json`));
    if (!isShard(shard)) return fallback(unreadable(base));
    keep(file, JSON.stringify({ generated, shard } satisfies CachedShard));
    return shard;
  }

  const index = async () => {
    if (memo && (opts.offline || Date.now() - memo.at < maxAge)) return memo.index;
    pending ??= loadIndex()
      .then((i) => (memo = { index: i, at: Date.now() }).index)
      .finally(() => (pending = undefined));
    return pending;
  };

  return {
    label: opts.offline ? `cache ${cacheDir}` : base,
    index,
    shard: async (brand) => {
      if (!BRAND_SLUG.test(brand)) throw new NoBrandError(brand);
      const current = await index();
      // Only brands the index lists are fetched (or read from the cache): any other id is a plain
      // "not found", so made-up ids from a caller never turn into requests to the site.
      if (!indexBrands(current).has(brand)) throw new NoBrandError(brand);
      const generated = current.generated ?? "";
      const key = `${brand}@${generated}`;
      let p = shardFetches.get(key);
      if (!p) {
        p = loadShard(brand, generated);
        shardFetches.set(key, p);
        p.then(
          () => stale.delete(brand) && shardFetches.delete(key),
          () => shardFetches.delete(key),
        );
      }
      return p;
    },
  };
}
