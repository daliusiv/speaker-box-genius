/**
 * Which walkthrough steps look exactly as they did last time. The nightly run re-runs every tour;
 * a step whose label, expected line, check-list item and screenshot bytes all match the previous
 * run needs no second look, so the reviewer opens only new and changed pictures (and everything
 * once a week). Pure, for tests; the runner (walkthrough.ts) hashes the files.
 */
export interface ComparedStep {
  n: number;
  label: string;
  expect: string;
  item?: string;
  sha?: string;
  seen?: "new" | "changed" | "unchanged";
}
export interface ComparedRun {
  tour: string;
  test: string;
  project: string;
  steps: ComparedStep[];
}

const runKey = (r: ComparedRun) => `${r.tour}/${r.test}/${r.project}`;
const stepKey = (s: ComparedStep) => `${s.label}\u0000${s.expect}\u0000${s.item ?? ""}`;

/** Marks every step of `current` as new, changed or unchanged against `previous` (in place). */
export function markSeen(current: ComparedRun[], previous: ComparedRun[]): { new: number; changed: number; unchanged: number } {
  const before = new Map(previous.map((r) => [runKey(r), new Map(r.steps.map((s) => [stepKey(s), s.sha]))]));
  const count = { new: 0, changed: 0, unchanged: 0 };
  for (const r of current) {
    const old = before.get(runKey(r));
    for (const s of r.steps) {
      const prevSha = old?.get(stepKey(s));
      s.seen = prevSha === undefined ? "new" : s.sha && prevSha === s.sha ? "unchanged" : "changed";
      count[s.seen]++;
    }
  }
  return count;
}
