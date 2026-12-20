import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { soften, TEST_FILE } from "../scripts/proof-hooks.ts";
import { assertCount, classify, collect, headContent, isNewTest, issuesIn, likelyRenamed, loosened, reverseName, RUNNABLE, sourceLine, table, TEST_SIDE, verdict, type Line, type Result } from "../scripts/proof.ts";

const SCRIPTS = resolve(import.meta.dirname, "../scripts");

test("proof: test-side files are copied onto the base; node test files are run", () => {
  for (const f of ["packages/web/test/drafts.test.ts", "packages/web/test/cabinetChecks.ts", "packages/engine/test/fixtures/a.json", "packages/web/e2e/layout.spec.ts", "site/guideNumbers.test.ts"]) {
    assert.ok(TEST_SIDE.test(f), f);
  }
  for (const f of ["packages/web/src/state.ts", "site/build.ts", "scripts/test.ts", "docs/validation.md"]) assert.ok(!TEST_SIDE.test(f), f);
  assert.ok(RUNNABLE.test("packages/web/test/drafts.test.ts") && RUNNABLE.test("site/proof.test.ts"));
  for (const f of ["packages/web/test/cabinetChecks.ts", "packages/web/e2e/layout.spec.ts", "packages/engine/test/fixtures/a.test.ts"]) assert.ok(!RUNNABLE.test(f), f);
  assert.ok(TEST_FILE.test("file:///r/packages/web/test/x.test.ts") && TEST_FILE.test("file:///r/site/x.test.ts"));
  assert.ok(!TEST_FILE.test("file:///r/packages/web/src/state.ts") && !TEST_FILE.test("file:///r/site/build.ts"));
});

test("proof: named imports from repo modules become checked reads; others are left alone", () => {
  const src = [
    `import assert from "node:assert/strict";`,
    `import { test } from "node:test";`,
    `import { a, b as c, type T } from "../src/x.ts";`,
    `import {\n  FLARED_THROAT,\n} from "@sbg/engine";`,
    `import { readFileSync } from "node:fs";`,
  ].join("\n");
  const out = soften(src);
  assert.match(out, /import \* as __proofNs0 from "\.\.\/src\/x\.ts"; import \{ type T \} from "\.\.\/src\/x\.ts"; const a = __proofPick\(__proofNs0, "\.\.\/src\/x\.ts", "a"\), c = __proofPick\(__proofNs0, "\.\.\/src\/x\.ts", "b"\);/);
  assert.match(out, /const FLARED_THROAT = __proofPick\(__proofNs1, "@sbg\/engine", "FLARED_THROAT"\);/);
  assert.ok(out.includes(`import { test } from "node:test";`) && out.includes(`import { readFileSync } from "node:fs";`));
  assert.ok(out.includes("function __proofPick("));
  assert.equal(soften(`import { test } from "node:test";\n`), `import { test } from "node:test";\n`, "nothing to rewrite: no helper");
  // A default import before the braces (#1468, from #1392 nit 2): kept, the named ones rewritten.
  assert.match(
    soften(`import def, { a } from "../src/y.ts";\n`),
    /import def, \* as __proofNs0 from "\.\.\/src\/y\.ts"; const a = __proofPick\(__proofNs0, "\.\.\/src\/y\.ts", "a"\);/,
  );
});

test("proof: on a base without the new export, only the tests that use it fail, and say why", () => {
  const dir = mkdtempSync(join(tmpdir(), "proof-test-"));
  try {
    mkdirSync(join(dir, "src"));
    mkdirSync(join(dir, "test"));
    writeFileSync(join(dir, "package.json"), `{ "type": "module" }\n`);
    writeFileSync(join(dir, "src/m.ts"), "export const old = 2;\n");
    writeFileSync(
      join(dir, "test/m.test.ts"),
      [
        `import assert from "node:assert/strict";`,
        `import { test } from "node:test";`,
        `import { old, added } from "../src/m.ts";`,
        `test("old still works", () => assert.equal(old, 2));`,
        `test("the fix (#42)", () => assert.equal(old * 2, 5));`,
        `test("uses new code", () => assert.equal(added(), 1));`,
        `test("new constant in arithmetic", () => assert.equal(old * added, 4));`,
      ].join("\n"),
    );
    const r = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--import", join(SCRIPTS, "proof-hooks.ts"), "--test", `--test-reporter=${join(SCRIPTS, "proof-reporter.ts")}`, "test/m.test.ts"],
      { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    );
    const lines = r.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Line);
    const { results, missing } = collect(lines, dir, () => `test("old still works", () => {});`);
    const by = Object.fromEntries(results.map((x) => [x.name, x]));
    // Each result carries the line of its test() call (#1393).
    assert.equal(lines.find((l) => l.name === "old still works")?.line, 4);
    assert.equal(by["old still works"]?.onBase, "pass");
    assert.equal(by["old still works"]?.isNew, false);
    assert.equal(by["the fix (#42)"]?.why, "assertion");
    assert.deepEqual(by["the fix (#42)"]?.issues, ["#42"]);
    assert.equal(by["uses new code"]?.why, "needs new code");
    assert.equal(by["new constant in arithmetic"]?.why, "needs new code");
    assert.match(by["uses new code"]!.detail, /^added from \.\.\/src\/m\.ts is not on base$/);
    assert.deepEqual(missing.get("test/m.test.ts"), ["added"]);
    assert.deepEqual(verdict(results), { proven: 1, newCode: 2, passOnBase: 0, other: 0, ok: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("proof: failures are sorted into assertion, missing code, time limit and other errors", () => {
  const fail = (error: Line["error"], cause?: Line["cause"]): Line => ({ kind: "fail", error, cause });
  assert.equal(classify(fail({ code: "ERR_TEST_FAILURE" }, { code: "ERR_ASSERTION", message: "Expected 1\n\nto be 2" })).why, "assertion");
  assert.equal(classify(fail({ code: "ERR_TEST_FAILURE" }, { name: "AssertionError", message: "x" })).detail, "x");
  assert.equal(classify(fail({}, { message: "proof: added from ../src/m.ts is not on base" })).detail, "added from ../src/m.ts is not on base");
  assert.equal(classify(fail({ failureType: "testTimeoutFailure", message: "test timed out after 120000ms" })).why, "timeout");
  assert.deepEqual(classify(fail({}, { name: "TypeError", message: "x is not a function" })), { why: "error", detail: "TypeError: x is not a function" });
});

test("proof: a whole file that dies says so, and the table and verdict count only what proves the fix", () => {
  const lines: Line[] = [
    { kind: "stderr", file: "/w/packages/web/test/a.test.ts", message: "[proof-missing] MAX from ../src/state.ts\n" },
    { kind: "fail", name: "packages/web/test/a.test.ts", file: "/w/packages/web/test/a.test.ts", nesting: 0, error: { message: "test failed", failureType: "testCodeFailure" } },
    { kind: "pass", name: "3-way vs reference: sum within 0.03 dB", file: "/w/packages/web/test/b.test.ts", nesting: 0 },
    { kind: "fail", name: "guide numbers", file: "/w/site/g.test.ts", nesting: 0, error: {}, cause: { code: "ERR_ASSERTION", message: "Expected 3" } },
  ];
  const base = (f: string) => (f === "packages/web/test/b.test.ts" ? `test("3-way vs reference: sum within 0.05 dB", () => {});` : f === "site/g.test.ts" ? `test("guide numbers", () => {});` : undefined);
  const { results, missing } = collect(lines, "/w", base);
  const whole = results.find((r) => r.wholeFile)!;
  assert.equal(whole.why, "file failed");
  assert.match(whole.detail, /crashed, ran out of memory or was killed/);
  assert.equal(results.find((r) => r.file.endsWith("b.test.ts"))?.renamed, true);
  assert.deepEqual(missing.get("packages/web/test/a.test.ts"), ["MAX"]);
  const v = verdict(results);
  assert.deepEqual(v, { proven: 1, newCode: 0, passOnBase: 0, other: 1, ok: true }, "a renamed test passing on base isn't a warning; the changed guide number counts");
  const md = table(results, missing, { base: "0123456789abcdef", files: 3, skipped: ["site/build.test.ts"] });
  assert.match(md, /^## Regression proof\n\nBase `01234567`/);
  assert.match(md, /\| \(whole file\) \| web\/test\/a\.test\.ts \| file failed to run \|/);
  assert.match(md, /sum within 0\.03 dB \(renamed\?\) \| web\/test\/b\.test\.ts \| passes \|/);
  assert.match(md, /\| guide numbers \(existing\) \| site\/g\.test\.ts \| fails: assertion \| Expected 3 \|/);
  assert.match(md, /Not on base \(stand-ins in web\/test\/a\.test\.ts\): `MAX`\./);
  assert.match(md, /Not run: site\/build\.test\.ts\./);
  assert.match(md, /\*\*Proven:\*\* 1 test/);
  assert.match(md, /expectation changed/);
  assert.equal(verdict(results.filter((r) => r.file.endsWith("b.test.ts"))).ok, false);
});

test("proof: test names, issue numbers and renames", () => {
  assert.equal(isNewTest("#1318: a full store", `test("#1318: a full store", () => {})`), false);
  assert.equal(isNewTest("\\#1318: a full store", `test("#1318: a full store", () => {})`), false, "TAP escapes #");
  assert.equal(isNewTest(`it's "quoted"`, `test("it's \\"quoted\\"", () => {})`), false);
  assert.equal(isNewTest("brand new", `test("old", () => {})`), true);
  assert.equal(isNewTest("anything", undefined), true, "a new file's tests are all new");
  assert.deepEqual(issuesIn("Rg (#1228) and #1227 A, again #1228; not #1"), ["#1228", "#1227"]);
  assert.equal(likelyRenamed("MTM, woofers in series vs VituixCAD: sum within 0.03 dB", `test("MTM, woofers in series vs VituixCAD: sum within 0.05 dB", …)`), true);
  assert.equal(likelyRenamed("a short one", `test("a short one!", …)`), false, "too short to guess");
  assert.equal(likelyRenamed("completely different test name", `test("MTM, woofers…", …)`), false);
});

test("proof: a generated test name is matched by its source line (#1393)", () => {
  const head = ["for (const c of CASES) {", "  test(`${c.name} vs VituixCAD: sum within 0.03 dB`, () => {});", "}"].join("\n");
  const at = sourceLine(head, 2);
  assert.equal(at, "  test(`${c.name} vs VituixCAD: sum within 0.03 dB`, () => {});");
  // The base has the same line: an old test whose name is built at run time.
  assert.equal(isNewTest("MTM vs VituixCAD: sum within 0.03 dB", head, at), false);
  // The line changed (a new tolerance) or isn't a template: still new.
  assert.equal(isNewTest("MTM vs VituixCAD: sum within 0.03 dB", head.replace("0.03", "0.05"), at), true);
  assert.equal(isNewTest("other", `test("plain", () => {});`, `test("other", () => {});`), true);
  assert.equal(sourceLine(head, undefined), undefined);
  // Through collect: the line comes from the reporter, the source from the head's copy.
  const lines: Line[] = [{ kind: "pass", name: "MTM vs VituixCAD: sum within 0.03 dB", file: "/w/packages/web/test/v.test.ts", line: 2, nesting: 0 }];
  const { results } = collect(lines, "/w", () => head, () => head);
  assert.equal(results[0]!.isNew, false);
  assert.equal(collect(lines, "/w", () => head).results[0]!.isNew, true, "without the head's source, by name only");
});

test("proof: the reverse run lists tests the head may have loosened (#1393)", () => {
  assert.equal(reverseName("packages/web/test/a.test.ts"), "packages/web/test/a.proof-base.test.ts");
  assert.equal(assertCount("assert.equal(a, 1); assert(b); expect(c).toBe(2); await expect.poll(f).toBe(1); // assertion"), 4);
  const r = (name: string, why: Result["why"], onBase: Result["onBase"] = "fail"): Result => ({ file: "packages/web/test/a.test.ts", name, wholeFile: false, onBase, why, detail: "Expected 1 to be 2", isNew: false, issues: [] });
  const base = `test("keeps the limit", () => { assert.equal(x, 1); assert.equal(y, 2); });\ntest("gone", () => { assert.ok(z); });`;
  const head = `test("keeps the limit", () => { assert.equal(x, 1); });`;
  const out = loosened([r("keeps the limit", "assertion"), r("gone", "assertion"), r("uses an old export", "needs new code"), r("passes", "", "pass")], [{ file: "packages/web/test/a.test.ts", base, head }]);
  // The base's "keeps the limit" fails on the head, which kept the name: listed. A test the head
  // removed, missing code and a pass aren't; the file's asserts fell from 3 to 1.
  assert.deepEqual(out, [
    { file: "packages/web/test/a.test.ts", name: "keeps the limit", detail: "the base's version fails on the head: Expected 1 to be 2" },
    { file: "packages/web/test/a.test.ts", name: "", detail: "asserts 3 → 1" },
  ]);
  // The head's own copy fails in the same run too: the test can't run there, nothing was loosened.
  const same = { file: "packages/web/test/a.test.ts", base, head: base };
  assert.deepEqual(loosened([r("keeps the limit", "assertion")], [same], [r("keeps the limit", "error")]), []);
  assert.equal(loosened([r("keeps the limit", "assertion")], [same], [r("keeps the limit", "", "pass")]).length, 1);
  const md = table([], new Map(), { base: "0123456789abcdef", files: 1, skipped: [] }, out);
  assert.match(md, /### Loosened\?/);
  assert.match(md, /- web\/test\/a\.test\.ts › keeps the limit: the base's version fails on the head: Expected 1 to be 2/);
  assert.match(md, /- web\/test\/a\.test\.ts: asserts 3 → 1/);
  assert.doesNotMatch(table([], new Map(), { base: "0123456789abcdef", files: 1, skipped: [] }), /Loosened/);
});

test("proof: test-side files reach the base byte for byte (binary fixtures, trailing newlines)", () => {
  const root = resolve(import.meta.dirname, "..");
  for (const f of ["packages/engine/test/fixtures/hornresp-boxes/b1-sealed/hornresp-impulse.wav", "CONTRIBUTING.md"]) {
    const bytes = readFileSync(join(root, f));
    assert.deepEqual(headContent(f, undefined), bytes, f);
    // At HEAD: against git's own blob id, so an uncommitted local edit of the file doesn't fail it.
    const atHead = headContent(f, "HEAD")!;
    const blob = createHash("sha1").update(`blob ${atHead.length}\0`).update(atHead).digest("hex");
    assert.equal(blob, execFileSync("git", ["rev-parse", `HEAD:${f}`], { cwd: root, encoding: "utf8" }).trim(), f + " at HEAD");
  }
});
