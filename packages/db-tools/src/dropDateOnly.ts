/**
 * Importers re-read every model and stamp each source with today's `retrieved` date, so a run
 * where nothing changed still touches hundreds of files. This puts back every changed database
 * file whose only difference from the committed one is a `retrieved` date, so the import's pull
 * request carries real changes only (and none at all when nothing changed). New files stay.
 *
 * Run from the repo root after an importer: node --experimental-strip-types
 * packages/db-tools/src/dropDateOnly.ts [folders…] (default: DEFAULT_FOLDERS below).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

/** The value with every `retrieved` key removed, at any depth. */
export function withoutDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDates);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (k !== "retrieved") out[k] = withoutDates(v);
    return out;
  }
  return value;
}

/** True when the two JSON texts differ only in `retrieved` dates (formatting included). */
export function onlyDatesChanged(before: string, after: string): boolean {
  try {
    return JSON.stringify(withoutDates(JSON.parse(before))) === JSON.stringify(withoutDates(JSON.parse(after)));
  } catch {
    return false;
  }
}

/** Every folder an import or the datasheet-curves run stamps with dates: the entries and the trace recipes. */
export const DEFAULT_FOLDERS = ["drivers", "passive-radiators", "packages/db-tools/traces"];

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** Puts back date-only changes under the given folders; returns how many files were put back. */
export function dropDateOnly(folders: string[]): { restored: number; kept: number } {
  const changed = git(["diff", "--name-only", "--diff-filter=M", "HEAD", "--", ...folders])
    .split("\n")
    .filter((f) => f.endsWith(".json"));
  let restored = 0;
  for (const file of changed) {
    const before = git(["show", `HEAD:${file}`]);
    const after = readFileSync(file, "utf8");
    if (onlyDatesChanged(before, after)) {
      writeFileSync(file, before);
      restored++;
    }
  }
  return { restored, kept: changed.length - restored };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const folders = process.argv.slice(2);
  const { restored, kept } = dropDateOnly(folders.length ? folders : DEFAULT_FOLDERS);
  console.log(`Date-only changes put back: ${restored} file(s); real changes kept: ${kept} file(s).`);
}
