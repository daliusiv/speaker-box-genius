import assert from "node:assert/strict";
import { test } from "node:test";
import { affectedTests, allTestFiles, importClosures, runs, SLOW } from "../scripts/test.ts";

const closures = new Map([
  ["packages/engine/test/sealed.test.ts", new Set(["packages/engine/test/sealed.test.ts", "packages/engine/src/sealed.ts"])],
  ["packages/engine/test/fixtures.test.ts", new Set(["packages/engine/test/fixtures.test.ts"])],
  ["packages/web/test/calc.test.ts", new Set(["packages/web/test/calc.test.ts", "packages/engine/src/sealed.ts"])],
  ["packages/db-tools/test/db.test.ts", new Set(["packages/db-tools/test/db.test.ts"])],
  ["site/build.test.ts", new Set(["site/build.test.ts", "site/build.ts"])],
]);
const sources = new Map([
  ["packages/engine/test/fixtures.test.ts", 'readFileSync("fixtures/a.json")'],
  ["site/build.test.ts", 'readFileSync("docs/guide.md")'],
]);

test("an imported file runs its importers and the disk-reading tests in its package", () => {
  assert.deepEqual(affectedTests(["packages/engine/src/sealed.ts"], closures, sources), [
    "packages/engine/test/fixtures.test.ts",
    "packages/engine/test/sealed.test.ts",
    "packages/web/test/calc.test.ts",
  ]);
});

test("a file no test imports runs its whole scope", () => {
  assert.deepEqual(affectedTests(["packages/engine/test/fixtures/a.json"], closures, sources), [
    "packages/engine/test/fixtures.test.ts",
    "packages/engine/test/sealed.test.ts",
  ]);
  assert.deepEqual(affectedTests(["drivers/seas/x.json"], closures, sources), ["packages/db-tools/test/db.test.ts"]);
  assert.deepEqual(affectedTests(["docs/guide.md"], closures, sources), ["site/build.test.ts"]);
});

test("dependency, config and CI changes run everything", () => {
  for (const f of ["pnpm-lock.yaml", "package.json", "packages/web/tsconfig.json", ".github/workflows/ci.yml", "scripts/test.ts"]) {
    assert.equal(affectedTests([f], closures, sources), "all", f);
  }
});

test("the real import graph reaches across workspace packages", () => {
  const all = allTestFiles();
  assert.ok(all.includes("site/testRunner.test.ts"));
  const pick = affectedTests(["packages/engine/src/index.ts"], importClosures(all));
  assert.ok(pick !== "all" && pick.some((t) => t.startsWith("packages/web/test/")), "web tests import @sbg/engine");
});

test("slow files run alongside the rest, sharing the concurrency", () => {
  const files = ["packages/engine/test/a.test.ts", "site/build.test.ts", "site/x.test.ts"];
  assert.deepEqual(runs(files, ["--test-concurrency=4"]), [
    { args: ["--test-concurrency=1"], files: ["site/build.test.ts"], buffered: true },
    { args: ["--test-concurrency=3"], files: ["packages/engine/test/a.test.ts", "site/x.test.ts"] },
  ]);
  // node's own default (cores - 1) when none is given; other node flags go to both runs.
  assert.deepEqual(runs(files, ["--test-only"], 8).map((r) => r.args), [["--test-only", "--test-concurrency=1"], ["--test-only", "--test-concurrency=6"]]);
  assert.deepEqual(runs(files, ["--test-concurrency", "2"]).map((r) => r.args), [["--test-concurrency=1"], ["--test-concurrency=1"]]);
  // Only slow files, or none: one run, as given.
  assert.deepEqual(runs(["site/build.test.ts"], ["--test-concurrency=4"]), [{ args: ["--test-concurrency=4"], files: ["site/build.test.ts"] }]);
  assert.deepEqual(runs(["site/x.test.ts"], []), [{ args: [], files: ["site/x.test.ts"] }]);
  for (const f of SLOW) assert.ok(allTestFiles().includes(f), `${f} is a test file`);
});
