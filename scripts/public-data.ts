// Is a "Changes from public" PR safe to merge by itself? `merge-public-data.yml` runs this once the PR
// is data-only and green: no database file may be deleted or renamed, and no T/S value of an existing
// entry may go away or change by more than 15 %. Prints what a person should look at, one line each,
// then `ok`: every file was looked at (the workflow doesn't merge without that line).
//
//   GH_REPO=owner/repo node … scripts/public-data.ts <PR number> <head sha>
import { execFileSync } from "node:child_process";

/** The values that may not change by more than `MAX_CHANGE`, in a driver's `ts` or a passive radiator's `params`. */
export const WATCHED = ["fs", "qts", "qes", "qms", "vas_l", "sd_cm2", "re", "bl", "mms_g", "xmax_mm", "pe_w"] as const;
/** The largest change that merges by itself, as a share of the old value. */
export const MAX_CHANGE = 0.15;

/** A changed file as GitHub lists it, with its text before and after when it was modified. */
export interface ChangedFile {
  filename: string;
  status: string;
  before?: string;
  after?: string;
}

const valuesOf = (text: string): Record<string, unknown> => {
  const entry = JSON.parse(text) as { ts?: Record<string, unknown>; params?: Record<string, unknown> };
  return entry.ts ?? entry.params ?? {};
};

/** Only an entry that was there before can lose a value; a brand's own file has none. */
export const needsTexts = (f: ChangedFile) => f.status !== "added" && f.status !== "removed" && f.status !== "renamed" && f.filename.endsWith(".json") && !f.filename.endsWith("/_brand.json");

export function dataProblems(files: readonly ChangedFile[]): string[] {
  return files.flatMap((f) => {
    if (f.status === "removed") return [`${f.filename}: deleted`];
    if (f.status === "renamed") return [`${f.filename}: renamed`];
    if (!needsTexts(f)) return [];
    let was: Record<string, unknown>, now: Record<string, unknown>;
    try {
      was = valuesOf(f.before!);
      now = valuesOf(f.after!);
    } catch {
      return [`${f.filename}: can't be read`];
    }
    return WATCHED.flatMap((k) => {
      const a = was[k];
      const b = now[k];
      if (typeof a !== "number" || a === b) return [];
      if (typeof b !== "number") return [`${f.filename}: ${k} ${a} is gone`];
      return Math.abs(b - a) > MAX_CHANGE * Math.abs(a) * (1 + 1e-9) ? [`${f.filename}: ${k} ${a} → ${b}`] : [];
    });
  });
}

if (import.meta.main) {
  const [number, sha] = process.argv.slice(2);
  const repo = process.env.GH_REPO;
  if (!repo || !/^\d+$/.test(number ?? "") || !/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("usage: GH_REPO=owner/repo public-data.ts <PR number> <head sha>");
  const api = (...args: string[]) => execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // What the merge would change: against the commit the PR branched from, not main's newest.
  const base = api(`repos/${repo}/compare/main...${sha}`, "--jq", ".merge_base_commit.sha").trim();
  const textAt = (path: string, ref: string) => api("-H", "Accept: application/vnd.github.raw+json", `repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`);
  const files = api("--paginate", `repos/${repo}/pulls/${number}/files?per_page=100`, "--jq", '.[] | "\\(.status)\\t\\(.filename)"')
    .split("\n")
    .filter(Boolean)
    .map((line): ChangedFile => {
      const [status, filename] = line.split("\t") as [string, string];
      const f: ChangedFile = { status, filename };
      return needsTexts(f) ? { ...f, before: textAt(filename, base), after: textAt(filename, sha!) } : f;
    });
  for (const p of dataProblems(files)) console.log(p);
  console.log("ok");
}
