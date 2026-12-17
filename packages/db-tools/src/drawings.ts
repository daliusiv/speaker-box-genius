/**
 * Mechanical sizes read off the makers' dimension drawings (#835): one values file per brand in
 * packages/db-tools/drawings/<brand>.json, written by a Claude session that read each drawing
 * (the numbers are the drawing's own text; the session only says which size each one is).
 *
 * This applies them to the database: a size the entry already has (from the maker's page or
 * sheet) is kept; the rest are added, unit-fixed and cross-checked with `fixPhysical`, and any
 * value that disagrees with the others is left out and listed in the report.
 *
 *   node … drawings.ts [--brand sb-acoustics] [--check]
 *
 * --check: change nothing, exit 1 if applying would change a file (CI keeps the values files
 * and the database in step).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Driver, Physical } from "../../schema/src/index.ts";
import { fixPhysical } from "./dayton.ts";
import { REPO_ROOT } from "./load.ts";

/** One brand's values file. */
export interface DrawingValues {
  /** Where the drawings came from, for the report. */
  source: string;
  /** Entry id within the brand (file name without .json) → the sizes read off its drawing. */
  drivers: Record<string, Physical & { _note?: string }>;
}

export interface Applied {
  id: string;
  added: string[];
  kept: string[];
  dropped: string[];
}

/** The entry's `physical` with the drawing's sizes added (the entry's own values win), and what happened. */
export function applyDrawing(entry: Pick<Driver, "physical" | "size_in">, values: Physical & { _note?: string }, id: string): { physical: Physical; applied: Applied } {
  const before = entry.physical ?? {};
  const next: Record<string, unknown> = { ...before };
  const added: string[] = [], kept: string[] = [];
  for (const [k, v] of Object.entries(values)) {
    if (k.startsWith("_") || v === undefined || v === null) continue;
    if (before[k as keyof Physical] !== undefined) {
      kept.push(k);
      continue;
    }
    next[k] = v;
    added.push(k);
  }
  const notes: string[] = [];
  fixPhysical(next as Physical, notes, entry.size_in);
  // fixPhysical may drop a clashing value: only report the drawing's own as dropped, and never lose an entry's own value.
  const dropped = added.filter((k) => next[k] === undefined);
  for (const k of Object.keys(before)) if (next[k] === undefined) next[k] = before[k as keyof Physical];
  return { physical: next as Physical, applied: { id, added: added.filter((k) => !dropped.includes(k)), kept, dropped } };
}

const DIR = join(REPO_ROOT, "packages/db-tools/drawings");

/** Applies every values file (or one brand's); returns the files that changed and a Markdown report. */
export function applyAll(opts: { brand?: string; write: boolean; root?: string }): { changed: string[]; report: string } {
  const root = opts.root ?? REPO_ROOT;
  const dir = opts.root ? join(opts.root, "packages/db-tools/drawings") : DIR;
  const changed: string[] = [];
  const lines: string[] = ["# Dimension drawings", ""];
  if (!existsSync(dir)) return { changed, report: lines.join("\n") };
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const brand = f.replace(/\.json$/, "");
    if (opts.brand && brand !== opts.brand) continue;
    const vals = JSON.parse(readFileSync(join(dir, f), "utf8")) as DrawingValues;
    let added = 0, missing = 0;
    const dropped: string[] = [];
    for (const [id, v] of Object.entries(vals.drivers)) {
      const file = [join(root, "drivers", brand, `${id}.json`), join(root, "passive-radiators", brand, `${id}.json`)].find((p) => existsSync(p));
      if (!file) {
        missing++;
        continue;
      }
      const text = readFileSync(file, "utf8");
      const entry = JSON.parse(text) as Driver;
      const { physical, applied } = applyDrawing(entry, v, id);
      added += applied.added.length;
      if (applied.dropped.length) dropped.push(`${id}: ${applied.dropped.join(", ")}`);
      const out = JSON.stringify({ ...entry, physical }, null, 2) + "\n";
      // Keep `physical` where it was in the file: rebuild with the same key order.
      const ordered = entry.physical ? out : JSON.stringify(insertPhysical(entry, physical), null, 2) + "\n";
      if (ordered !== text) {
        changed.push(file);
        if (opts.write) writeFileSync(file, ordered);
      }
    }
    lines.push(`## ${brand}`, "", `${vals.source}`, "", `- ${Object.keys(vals.drivers).length} drawings, ${added} sizes added${missing ? `, ${missing} not in the database` : ""}.`);
    if (dropped.length) lines.push(`- Left out (disagree with the entry's other sizes): ${dropped.join("; ")}.`);
    lines.push("");
  }
  return { changed, report: lines.join("\n") };
}

/** The entry with `physical` added after `ts` (or `params`), where the other entries keep it. */
function insertPhysical(entry: Driver, physical: Physical): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry)) {
    out[k] = v;
    if (k === "ts" || k === "params") out.physical = physical;
  }
  if (!("physical" in out)) out.physical = physical;
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const check = process.argv.includes("--check");
  const { changed, report } = applyAll({ brand: arg("--brand"), write: !check });
  console.log(report);
  if (check && changed.length) {
    console.error(`${changed.length} entries differ from packages/db-tools/drawings: run \`pnpm db:drawings\`.`);
    process.exit(1);
  }
  if (!check) writeFileSync(join(REPO_ROOT, "drawings-import-report.md"), report);
}
