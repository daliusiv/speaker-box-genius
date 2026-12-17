import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  SLUG_RE,
  validateBrand,
  validateDriver,
  validatePassiveRadiator,
  type Brand,
  type Driver,
  type PassiveRadiator,
} from "../../schema/src/index.ts";
import { driverFlags, passiveRadiatorFlags, type Flag } from "./plausibility.ts";
import { checkTraced } from "./tracedChecks.ts";
import { solveTs, type TsValues } from "../../engine/src/tsSolver.ts";

export const REPO_ROOT = resolve(import.meta.dirname, "../../..");

export { CONSISTENCY_ERROR, CONSISTENCY_WARN } from "./submission.ts";
import { driverConsistency } from "./submission.ts";

export type Kind = "driver" | "passive-radiator";

export interface Entry<T> {
  id: string; // "<brand-slug>/<model-slug>"
  file: string; // repo-relative
  data: T;
  /** Plausibility flags (see plausibility.ts): values to check against the datasheet. */
  flags: Flag[];
}

export interface LoadResult {
  brands: Map<string, Brand>;
  drivers: Entry<Driver>[];
  passiveRadiators: Entry<PassiveRadiator>[];
  errors: string[];
  warnings: string[];
}

function readJson(path: string, errors: string[]): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    errors.push(`${relative(REPO_ROOT, path)}: invalid JSON (${(e as Error).message})`);
    return undefined;
  }
}

function listDirs(dir: string): string[] {
  try {
    return readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());
  } catch {
    return [];
  }
}

function loadTree(root: string, kind: Kind, result: LoadResult) {
  for (const brandSlug of listDirs(root)) {
    const brandDir = join(root, brandSlug);
    const relDir = relative(REPO_ROOT, brandDir);
    if (!SLUG_RE.test(brandSlug)) result.errors.push(`${relDir}: folder name must be a lowercase slug (a-z, 0-9, hyphens)`);

    for (const name of readdirSync(brandDir)) {
      const path = join(brandDir, name);
      const rel = relative(REPO_ROOT, path);
      if (statSync(path).isDirectory()) {
        result.errors.push(`${rel}: unexpected sub-folder (use <brand>/<model>.json)`);
        continue;
      }
      if (name === "_brand.json") {
        const data = readJson(path, result.errors);
        if (data === undefined) continue;
        const errs = validateBrand(data);
        errs.forEach((e) => result.errors.push(`${rel}: ${e}`));
        if (errs.length === 0) result.brands.set(brandSlug, data as Brand);
        continue;
      }
      if (!name.endsWith(".json")) {
        if (name !== "README.md") result.errors.push(`${rel}: only .json files belong here`);
        continue;
      }
      const modelSlug = name.slice(0, -".json".length);
      if (!SLUG_RE.test(modelSlug)) result.errors.push(`${rel}: file name must be a lowercase slug (a-z, 0-9, hyphens)`);

      const data = readJson(path, result.errors);
      if (data === undefined) continue;
      const id = `${brandSlug}/${modelSlug}`;

      if (kind === "driver") {
        const errs = validateDriver(data);
        errs.forEach((e) => result.errors.push(`${rel}: ${e}`));
        if (errs.length > 0) continue;
        const d = data as Driver;
        if (d.type === "tweeter") {
          const missing = completeTweeterTs(d);
          if (missing.length) {
            // The schema only lets this through when the entry links a response file.
            if (!d.files?.some((f) => f.kind === "frd" || f.kind === "zip") && !d.traced?.frd) {
              result.errors.push(`${rel}: ts: can't work out ${missing.join(", ")} from the values given`);
              continue;
            }
            d.files_only = true;
          }
        }
        // Published values that disagree, a displacement that is really Vd (shared with the submission forms).
        const c = driverConsistency(d);
        c.errors.forEach((e) => result.errors.push(`${rel}: ${e.message}`));
        c.warnings.forEach((w) => result.warnings.push(`${rel}: ${w.message}`));
        // Traced datasheet curves (#1085) must still pass the gate they were written through.
        if (d.traced) {
          try {
            for (const t of checkTraced(d, d.traced)) result.errors.push(`${rel}: traced ${t.curve}: ${t.message} (retrace with pnpm db:traces)`);
          } catch {
            result.errors.push(`${rel}: traced: a curve can't be unpacked`);
          }
        }
        const consistent = c.errors.length === 0;
        if (consistent) result.drivers.push({ id, file: rel, data: d, flags: driverFlags(d) });
      } else {
        const errs = validatePassiveRadiator(data);
        errs.forEach((e) => result.errors.push(`${rel}: ${e}`));
        if (errs.length === 0) {
          const p = data as PassiveRadiator;
          result.passiveRadiators.push({ id, file: rel, data: p, flags: passiveRadiatorFlags(p) });
        }
      }
    }

    if (!result.brands.has(brandSlug) && !readdirSync(brandDir).includes("_brand.json")) {
      result.errors.push(`${relDir}: missing _brand.json`);
    }
  }
}

/**
 * Fill a tweeter's left-out Qms, Qes and Vas from what its datasheet gives (Mms or Cms, Bl,
 * Qts), and list them in `ts_derived`. Returns what still can't be worked out.
 */
export function completeTweeterTs(d: Driver): string[] {
  const keys = ["qms", "qes", "vas_l"] as const;
  const gaps = keys.filter((k) => d.ts[k] === undefined);
  if (!gaps.length) return [];
  const solved = solveTs(d.ts as TsValues);
  const missing = gaps.filter((k) => !(Number.isFinite(solved.values[k]) && solved.values[k]! > 0));
  if (missing.length) return missing;
  const r = (v: number) => Number(v.toPrecision(4));
  for (const k of gaps) d.ts[k] = r(solved.values[k]!);
  d.ts_derived = [...gaps];
  return [];
}

function findDuplicates<T extends { brand: string; model: string }>(entries: Entry<T>[], errors: string[]) {
  const seen = new Map<string, string>();
  for (const e of entries) {
    const key = `${e.data.brand}|${e.data.model}`.toLowerCase().replace(/[^a-z0-9|]/g, "");
    const prev = seen.get(key);
    if (prev) errors.push(`${e.file}: duplicate of ${prev}`);
    else seen.set(key, e.file);
  }
}

/**
 * Load and validate the database.
 * @param base folder containing `drivers/` and `passive-radiators/` (defaults to the repo root)
 */
export function loadDatabase(base: string = REPO_ROOT): LoadResult {
  const result: LoadResult = { brands: new Map(), drivers: [], passiveRadiators: [], errors: [], warnings: [] };
  loadTree(join(base, "drivers"), "driver", result);
  loadTree(join(base, "passive-radiators"), "passive-radiator", result);
  findDuplicates(result.drivers, result.errors);
  findDuplicates(result.passiveRadiators, result.errors);
  return result;
}
