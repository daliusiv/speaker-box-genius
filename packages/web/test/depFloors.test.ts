import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../../db-tools/src/load.ts";

/** Security floors for packages with known advisories: every locked copy must be at least this. */
const FLOORS: Record<string, [number, number, number]> = {
  // GHSA-hrxw-jjj6-2g2j (pulled in by posthog-js).
  dompurify: [3, 5, 0],
};

test("locked dependencies are at or above their security floors", () => {
  const lock = readFileSync(join(REPO_ROOT, "pnpm-lock.yaml"), "utf8");
  for (const [name, floor] of Object.entries(FLOORS)) {
    const found = [...lock.matchAll(new RegExp(`^  ${name}@(\\d+)\\.(\\d+)\\.(\\d+)`, "gm"))].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    assert.ok(found.length > 0, `${name} is locked`);
    for (const v of found) {
      const ok = v[0]! > floor[0] || (v[0] === floor[0] && (v[1]! > floor[1] || (v[1] === floor[1] && v[2]! >= floor[2])));
      assert.ok(ok, `${name}@${v.join(".")} is below ${floor.join(".")}`);
    }
  }
});
