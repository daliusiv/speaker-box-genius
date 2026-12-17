import { test } from "node:test";
import assert from "node:assert/strict";
import { markSeen, type ComparedRun } from "../scripts/walkthroughCompare.ts";

const run = (steps: [string, string | undefined][], tour = "box-build"): ComparedRun => ({
  tour, test: "t", project: "desktop", steps: steps.map(([label, sha], i) => ({ n: i + 1, label, expect: "e", sha })),
});

test("same picture → unchanged; other bytes → changed; no earlier step → new", () => {
  const prev = [run([["a", "1"], ["b", "2"]])];
  const cur = [run([["a", "1"], ["b", "3"], ["c", "4"]])];
  assert.deepEqual(markSeen(cur, prev), { new: 1, changed: 1, unchanged: 1 });
  assert.deepEqual(cur[0]!.steps.map((s) => s.seen), ["unchanged", "changed", "new"]);
});

test("a changed expected line or another tour counts as new; a missing picture is never unchanged", () => {
  const prev = [run([["a", "1"]])];
  const cur = [run([["a", "1"]], "multi-way"), run([["a", undefined]])];
  cur.push({ ...run([["a", "1"]]), steps: [{ n: 1, label: "a", expect: "other", sha: "1" }] });
  markSeen(cur, prev);
  assert.deepEqual(cur.map((r) => r.steps[0]!.seen), ["new", "changed", "new"]);
});
