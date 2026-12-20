// `pnpm proof`: do the branch's new and changed tests fail without its changes?
//
// A bug fix's regression test should fail on the code before the fix and pass after it. CI shows
// the "pass after"; this shows the "fail before". It makes a scratch worktree at the base (default:
// the merge base with origin/main), copies the branch's test-side files onto it (anything under a
// package's test/ or e2e/ folder, and site/*.test.ts; deleted ones are deleted), and runs the changed
// test files there with `node --test`, through two helpers:
// - scripts/proof-hooks.ts: an import the base doesn't have becomes a stand-in that throws
//   "… is not on base" when used, so one new export doesn't fail the whole file;
// - scripts/proof-reporter.ts: one JSON line per test.
// Then it prints a Markdown table: every new test, and every existing test that fails on base, with
// why it failed (an assertion, only new code missing, another error, a time limit).
//
// Options:
//   --base <ref>     compare against this commit (default: merge base of origin/main and the head)
//   --head <ref>     take the tests from this commit (default: the working tree, uncommitted included)
//   --timeout <s>    per-test time limit (default 120); the whole run stops at 10× that
//   --slow           also run site/build.test.ts (~5 min)
//   --json           print the results as JSON instead of the table
//   --no-reverse     skip the reverse run (below)
// Reverse run: the base's copy of each changed existing test file is also run on the head. A test
// of it that fails there (while the head's own copy keeps the name), or a file with fewer asserts
// than on base, is listed under "Loosened?": the head may have weakened a test to pass.
// A test whose head copy fails in that run too can't run under these hooks, so it isn't listed.
// Exit code: 0 when at least one new or changed test fails on base for a reason other than missing
// code or a time limit (or when no test file changed), 1 when none does, 2 on a setup error.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SLOW } from "./test.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Test-side files: copied onto the base. */
export const TEST_SIDE = /^packages\/[^/]+\/(test|e2e)\/|^site\/[^/]+\.test\.ts$/;
/** Test files `node --test` can run (the e2e Playwright specs need a browser and a build: not here). */
export const RUNNABLE = /^(packages\/[^/]+\/test\/[^/]+|site\/[^/]+)\.test\.ts$/;

export type Why = "assertion" | "needs new code" | "error" | "timeout" | "file failed" | "";

export interface Result {
  file: string;
  name: string;
  /** The whole file, when it failed before any test ran. */
  wholeFile: boolean;
  onBase: "pass" | "fail";
  why: Why;
  detail: string;
  /** The test name isn't in the base's copy of its file. */
  isNew: boolean;
  /** New by name, but the base's copy has a test name starting the same way: likely renamed. */
  renamed?: boolean;
  issues: string[];
}

export interface Line {
  kind: "pass" | "fail" | "stderr";
  name?: string;
  file?: string;
  line?: number;
  nesting?: number;
  message?: string;
  error?: { message?: string; code?: string; name?: string; failureType?: string };
  cause?: { message?: string; code?: string; name?: string; failureType?: string };
}

const firstLine = (s = "") => s.split("\n").find((l) => l.trim())?.trim() ?? "";

/** Why a test failed, from the reporter's error and its cause. */
export function classify(l: Line): { why: Why; detail: string } {
  const e = l.cause?.message !== undefined ? l.cause : l.error;
  const msg = e?.message ?? l.error?.message ?? "";
  if (/ is not on base\b/.test(msg)) return { why: "needs new code", detail: firstLine(msg).replace(/^proof: /, "") };
  if (l.error?.failureType === "testTimeoutFailure" || l.cause?.failureType === "testTimeoutFailure") return { why: "timeout", detail: firstLine(l.error?.message) };
  if (e?.code === "ERR_ASSERTION" || e?.name === "AssertionError") return { why: "assertion", detail: firstLine(msg) };
  return { why: "error", detail: `${e?.name && e.name !== "Error" ? `${e.name}: ` : ""}${firstLine(msg)}` };
}

/** Issue numbers a test names (`#1318`, `\#1318` in TAP). */
export function issuesIn(name: string): string[] {
  return [...new Set([...name.matchAll(/#(\d{2,6})\b/g)].map((m) => `#${m[1]}`))];
}

/** Turn the reporter's lines into results; `baseSource(file)` is the base's copy of a test file, if any. */
export function collect(
  lines: Line[],
  root: string,
  baseSource: (file: string) => string | undefined,
  /** The head's copy of a test file: a generated (template-literal) name is matched by its source line. */
  headSource: (file: string) => string | undefined = () => undefined,
): { results: Result[]; missing: Map<string, string[]> } {
  const rel = (f = "") => (f.startsWith("/") ? relative(root, f) : f);
  const missing = new Map<string, string[]>();
  const stderr = new Map<string, string[]>();
  const results: Result[] = [];
  for (const l of lines) {
    if (l.kind === "stderr") {
      const file = rel(l.file);
      const m = /^\[proof-missing\] (\S+)/.exec(l.message ?? "");
      if (m) missing.set(file, [...new Set([...(missing.get(file) ?? []), m[1]!])]);
      else stderr.set(file, [...(stderr.get(file) ?? []), l.message ?? ""]);
      continue;
    }
    const file = rel(l.file);
    const name = l.name ?? "";
    const wholeFile = (l.nesting ?? 0) === 0 && (name === l.file || rel(name) === file);
    const at = sourceLine(headSource(file), l.line);
    if (l.kind === "pass") {
      if (wholeFile) continue;
      const isNew = isNewTest(name, baseSource(file), at);
      results.push({ file, name, wholeFile, onBase: "pass", why: "", detail: "", isNew, renamed: isNew && likelyRenamed(name, baseSource(file)), issues: issuesIn(name) });
      continue;
    }
    let { why, detail } = classify(l);
    if (wholeFile) {
      // Only a file that failed on its own (a load error, a crash), not one whose tests failed.
      if (results.some((r) => r.file === file && r.onBase === "fail")) continue;
      why = "file failed";
      const err = (stderr.get(file) ?? []).join("").split("\n").find((s) => /\b\w*Error\b|ERR_/.test(s));
      detail = err ? firstLine(err) : "no result: the test process crashed, ran out of memory or was killed";
    }
    const isNew = wholeFile || isNewTest(name, baseSource(file), at);
    results.push({ file, name: wholeFile ? "(whole file)" : name, wholeFile, onBase: "fail", why, detail, isNew, renamed: !wholeFile && isNew && likelyRenamed(name, baseSource(file)), issues: issuesIn(name) });
  }
  return { results, missing };
}

/** Line `n` (1-based) of a source, if there is one. */
export function sourceLine(src: string | undefined, n: number | undefined): string | undefined {
  return src === undefined || !n ? undefined : src.split("\n")[n - 1];
}

/**
 * A test is new when its name isn't in the base's copy of the file. A name built from a template
 * literal (`${name} vs VituixCAD`) never appears as written: it is matched by its source line
 * instead (`at`, the head's line with the test() call), which the base has when the test is old (#1393).
 */
export function isNewTest(name: string, base: string | undefined, at?: string): boolean {
  if (base === undefined) return true;
  const plain = name.replace(/\\#/g, "#");
  if (base.includes(JSON.stringify(plain).slice(1, -1)) || base.includes(plain)) return false;
  const line = at?.trim();
  return !(line && line.includes("${") && /\b(test|it)\s*\(/.test(line) && base.split("\n").some((l) => l.trim() === line));
}

/** Asserts in a test file: `assert…(` and `expect(` calls. */
export function assertCount(src: string): number {
  return (src.match(/\bassert(?:\.\w+)?\s*\(|\bexpect(?:\.\w+)?\s*\(/g) ?? []).length;
}

export interface Loosened {
  file: string;
  /** A test of the base's copy that fails on the head while the head's copy keeps its name; or "" for the file's assert count. */
  name: string;
  detail: string;
}

/**
 * The reverse run's findings: tests of the base's copy that fail on the head (an assertion or an
 * error, not missing code) and that the head's copy still has by name, and files whose assert count fell.
 * `headRun`: the head's own copy in the same run. A test that fails there too fails for another reason
 * than its wording (it can't run under proof's hooks), so it isn't listed.
 */
export function loosened(reverse: Result[], files: { file: string; base: string; head: string }[], headRun: Result[] = []): Loosened[] {
  const out: Loosened[] = [];
  for (const f of files) {
    for (const r of reverse) {
      if (r.file !== f.file || !proves(r) || r.wholeFile || isNewTest(r.name, f.head)) continue;
      if (headRun.some((h) => h.file === r.file && h.name === r.name && h.onBase === "fail")) continue;
      out.push({ file: f.file, name: r.name, detail: `the base's version fails on the head: ${r.detail}` });
    }
    const [b, h] = [assertCount(f.base), assertCount(f.head)];
    if (h < b) out.push({ file: f.file, name: "", detail: `asserts ${b} → ${h}` });
  }
  return out;
}

/** Where the reverse run writes the base's copy of a test file: beside it, so its imports resolve. */
export const reverseName = (file: string) => file.replace(/\.test\.ts$/, ".proof-base.test.ts");

/** The base's copy has a test whose name starts with the same 24 characters. */
export function likelyRenamed(name: string, base: string | undefined): boolean {
  const head = name.replace(/\\#/g, "#").slice(0, 24);
  return base !== undefined && head.length >= 12 && new RegExp(`\\btest\\(\\s*["'\`]${head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(base);
}

/** "Proven": a test fails on base for a reason other than missing code or a time limit. */
export const proves = (r: Result) => r.onBase === "fail" && (r.why === "assertion" || r.why === "error");

export function verdict(results: Result[]): { proven: number; newCode: number; passOnBase: number; other: number; ok: boolean } {
  const fresh = results.filter((r) => r.isNew || r.onBase === "fail");
  const proven = fresh.filter(proves).length;
  return {
    proven,
    newCode: fresh.filter((r) => r.why === "needs new code").length,
    passOnBase: fresh.filter((r) => r.onBase === "pass" && !r.renamed).length,
    other: fresh.filter((r) => r.why === "timeout" || r.why === "file failed").length,
    ok: proven > 0,
  };
}

const ON_BASE: Record<Why, string> = {
  assertion: "fails: assertion",
  "needs new code": "fails: needs new code",
  error: "fails: error",
  timeout: "fails: time limit",
  "file failed": "file failed to run",
  "": "passes",
};

const cell = (s: string, max = 110) => {
  const t = s.replace(/\\#/g, "#").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export function table(results: Result[], missing: Map<string, string[]>, head: { base: string; files: number; skipped: string[] }, loose: Loosened[] = []): string {
  const rows = results.filter((r) => r.isNew || r.onBase === "fail").sort((a, b) => a.file.localeCompare(b.file));
  const existingPass = results.filter((r) => !r.isNew && r.onBase === "pass").length;
  const v = verdict(results);
  const out = [
    "## Regression proof",
    "",
    `Base \`${head.base.slice(0, 8)}\` · ${head.files} test file(s) run · \`pnpm proof\``,
    "",
  ];
  if (rows.length) {
    out.push("| Test | File | On base | Why | Issues |", "|---|---|---|---|---|");
    for (const r of rows) {
      const name = `${cell(r.name, 90)}${r.isNew ? (r.renamed ? " (renamed?)" : "") : " (existing)"}`;
      out.push(`| ${name} | ${r.file.replace(/^packages\//, "")} | ${ON_BASE[r.why]} | ${cell(r.detail)} | ${r.issues.join(" ")} |`);
    }
    out.push("");
  }
  if (existingPass) out.push(`Existing tests in these files that pass on base: ${existingPass}.`);
  for (const [file, names] of missing) out.push(`Not on base (stand-ins in ${file.replace(/^packages\//, "")}): ${names.map((n) => `\`${n}\``).join(", ")}.`);
  if (head.skipped.length) out.push(`Not run: ${head.skipped.join(", ")}.`);
  out.push(
    "",
    `**${v.ok ? "Proven" : "Not proven"}:** ${v.proven} test(s) fail on base for an assertion or error; ${v.newCode} fail only because new code is missing; ${v.passOnBase} new test(s) pass on base${v.other ? `; ${v.other} hit a time limit or didn't run` : ""}.`,
  );
  if (rows.some((r) => !r.isNew && r.onBase === "fail")) out.push("An existing test that fails on base had its expectation changed: check the new value is right, not just different.");
  if (loose.length) {
    out.push("", "### Loosened?", "", "The base's copy of these test files, run on the head (`--no-reverse` skips it):", "");
    for (const l of loose) out.push(`- ${l.file.replace(/^packages\//, "")}${l.name ? ` › ${cell(l.name, 90)}` : ""}: ${cell(l.detail)}`);
  }
  return out.join("\n");
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 }).trim();
}
const list = (s: string) => s.split("\n").filter(Boolean);

function changed(base: string, head: string | undefined): string[] {
  const files = new Set(list(git(ROOT, "diff", "--name-only", base, head ?? "HEAD")));
  if (!head) {
    list(git(ROOT, "diff", "--name-only", "HEAD")).forEach((f) => files.add(f));
    list(git(ROOT, "ls-files", "--others", "--exclude-standard")).forEach((f) => files.add(f));
  }
  return [...files].filter((f) => TEST_SIDE.test(f)).sort();
}

// Bytes as they are (binary fixtures, trailing newlines): never decoded or trimmed.
export function headContent(file: string, head: string | undefined): Buffer | undefined {
  if (!head) return existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file)) : undefined;
  try {
    return execFileSync("git", ["show", `${head}:${file}`], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 << 20 });
  } catch {
    return undefined;
  }
}

function run(cwd: string, files: string[], timeoutS: number): Promise<{ lines: Line[]; killed: boolean }> {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-strip-types",
        "--disable-warning=ExperimentalWarning",
        "--import",
        join(ROOT, "scripts/proof-hooks.ts"),
        "--test",
        `--test-timeout=${timeoutS * 1000}`,
        `--test-reporter=${join(ROOT, "scripts/proof-reporter.ts")}`,
        ...files,
      ],
      // Without NODE_TEST_CONTEXT: inside another `node --test` it would report to that runner instead.
      { cwd, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    );
    let out = "";
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGKILL");
    }, timeoutS * 10_000);
    child.stdout.on("data", (b: Buffer) => (out += b.toString()));
    child.on("close", () => {
      clearTimeout(timer);
      const lines = list(out).flatMap((l) => {
        try {
          return [JSON.parse(l) as Line];
        } catch {
          return [];
        }
      });
      done({ lines, killed });
    });
  });
}

/**
 * The reverse run: the base's copy of each changed existing test file, run on the head (the working
 * tree, or a worktree at `--head`), written beside the head's copy so its imports resolve.
 */
async function reverseRun(
  files: string[],
  head: string | undefined,
  timeoutS: number,
  baseSource: (f: string) => string | undefined,
  headSource: (f: string) => string | undefined,
): Promise<Loosened[]> {
  const pairs = files.flatMap((file) => {
    const [b, h] = [baseSource(file), headSource(file)];
    return b !== undefined && h !== undefined && b !== h ? [{ file, base: b, head: h }] : [];
  });
  if (!pairs.length) return [];
  const dir = head ? mkdtempSync(join(tmpdir(), "sbg-proof-head-")) : ROOT;
  const written: string[] = [];
  try {
    if (head) {
      git(ROOT, "worktree", "add", "--detach", dir, head);
      execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: dir, stdio: "ignore" });
    }
    for (const p of pairs) {
      const to = join(dir, reverseName(p.file));
      writeFileSync(to, p.base);
      written.push(to);
    }
    console.error(`[proof] Reverse run: the base's copy of ${pairs.length} changed test file(s) on the head.`);
    const { lines } = await run(dir, pairs.flatMap((p) => [reverseName(p.file), p.file]), timeoutS);
    // Results name the copies: map them back to the test files they stand for.
    const { results } = collect(lines, dir, () => undefined);
    const copy = /\.proof-base\.test\.ts$/;
    const back = results.filter((r) => copy.test(r.file)).map((r) => ({ ...r, file: r.file.replace(copy, ".test.ts") }));
    return loosened(back, pairs, results.filter((r) => !copy.test(r.file)));
  } finally {
    for (const f of written) rmSync(f, { force: true });
    if (head) {
      try {
        git(ROOT, "worktree", "remove", "--force", dir);
      } catch {
        rmSync(dir, { recursive: true, force: true });
        git(ROOT, "worktree", "prune");
      }
    }
  }
}

async function main(argv: string[]): Promise<number> {
  const opt = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const head = opt("--head");
  const timeoutS = Number(opt("--timeout") ?? 120);
  const slow = argv.includes("--slow");
  let base = opt("--base");
  try {
    base = git(ROOT, "merge-base", base ?? "origin/main", head ?? "HEAD");
  } catch {
    if (!base) {
      console.error("[proof] No merge base with origin/main (shallow clone?): using origin/main. Pass --base <ref> to choose.");
      base = "origin/main";
    }
    base = git(ROOT, "rev-parse", base);
  }

  const files = changed(base, head);
  const runnable = files.filter((f) => RUNNABLE.test(f) && headContent(f, head) !== undefined);
  const skipped = runnable.filter((f) => SLOW.includes(f) && !slow);
  const toRun = runnable.filter((f) => !skipped.includes(f));
  if (!toRun.length) {
    console.log(files.length ? `No runnable test file changed (${files.join(", ")}): nothing to prove.` : "No test file changed: nothing to prove.");
    return 0;
  }

  const wt = mkdtempSync(join(tmpdir(), "sbg-proof-"));
  try {
    git(ROOT, "worktree", "add", "--detach", wt, base);
    for (const f of files) {
      const bytes = headContent(f, head);
      if (bytes === undefined) rmSync(join(wt, f), { force: true });
      else {
        mkdirSync(dirname(join(wt, f)), { recursive: true });
        writeFileSync(join(wt, f), bytes);
      }
    }
    console.error(`[proof] Base ${base.slice(0, 8)}: ${files.length} test-side file(s) copied, running ${toRun.length}.`);
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: wt, stdio: "ignore" });
    const { lines, killed } = await run(wt, toRun, timeoutS);
    const baseSource = (f: string) => {
      try {
        return git(ROOT, "show", `${base}:${f}`);
      } catch {
        return undefined;
      }
    };
    const headSource = (f: string) => headContent(f, head)?.toString("utf8");
    const { results, missing } = collect(lines, wt, baseSource, headSource);
    if (killed) console.error(`[proof] Stopped after ${timeoutS * 10} s: results are partial.`);
    const loose = argv.includes("--no-reverse") ? [] : await reverseRun(toRun, head, timeoutS, baseSource, headSource);
    if (argv.includes("--json")) console.log(JSON.stringify({ base, results, missing: Object.fromEntries(missing), loosened: loose }, null, 2));
    else console.log(table(results, missing, { base, files: toRun.length, skipped }, loose));
    return verdict(results).ok ? 0 : 1;
  } finally {
    try {
      git(ROOT, "worktree", "remove", "--force", wt);
    } catch {
      rmSync(wt, { recursive: true, force: true });
      git(ROOT, "worktree", "prune");
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    console.error(`[proof] ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 2;
  }
}
