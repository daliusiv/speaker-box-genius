import { test } from "node:test";
import assert from "node:assert/strict";
import { judge } from "../scripts/prune-branches.ts";

const now = Date.parse("2026-12-20T00:00:00Z");
const old = "2026-12-01T00:00:00Z";
const b = (name: string, sha = "s1", committedAt = old, aheadOfMain = 2) => ({ name, sha, committedAt, aheadOfMain });

test("closed or merged PR with no later commits → delete; open PR, recent work, long-lived → keep", () => {
  const prs = [
    { head: "fix/a", sha: "s1", state: "closed" as const, updatedAt: old },
    { head: "fix/b", sha: "s1", state: "open" as const, updatedAt: old },
    { head: "fix/c", sha: "s0", state: "closed" as const, updatedAt: old },
  ];
  const v = judge([b("main"), b("walkthrough/tours"), b("fix/a"), b("fix/b"), b("fix/c"), b("fix/new", "s1", "2026-12-18T00:00:00Z"), b("tmp/merged", "s9", old, 0), b("tmp/work")], prs, now);
  assert.deepEqual(v.map((x) => `${x.name}:${x.action}`), [
    "main:keep", "walkthrough/tours:keep", "fix/a:delete", "fix/b:keep", "fix/c:keep", "fix/new:keep", "tmp/merged:delete", "tmp/work:keep",
  ]);
});
