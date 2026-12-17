// `pnpm test`: the test suite.
//
// - Full suite (every packages/*/test/*.test.ts and site/*.test.ts): the default, and always in CI.
// - `pnpm test:affected`: only the test files the changed files can reach. A test is affected when
//   a changed file is in its import graph (relative imports and `@sbg/*` workspace imports), or by
//   the path rules in `affectedTests` below for files no import reaches (fixtures, data, docs).
//   Changes to dependencies, TS config, CI or this script run everything.
// - Inside a Claude Code session (CLAUDECODE set, not CI), `pnpm test` runs the affected files: the
//   full suite takes ~10 min on the agent's machine and runs in CI before merge anyway. FULL=1
//   forces the full suite.
//
// - Slow files (SLOW below) run in a `node --test` of their own, started alongside the rest, so
//   they don't start last and run alone at the end; their output is printed after the rest's.
//
// Options: --affected, --base <ref> (what to diff against; default the merge base with
// origin/main, plus uncommitted and untracked files), --list (print the files, run nothing).
// Anything after `--` goes to `node --test` (e.g. -- --test-concurrency=4).
import { execFileSync, spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Changed paths that can affect any test: run the full suite. */
const FULL_SUITE = [
  /^package\.json$/,
  /^pnpm-(lock|workspace)\.yaml$/,
  /^\.nvmrc$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^packages\/[^/]+\/package\.json$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/test\.ts$/,
];

export function allTestFiles(root = ROOT): string[] {
  const out: string[] = [];
  for (const pkg of readdirSync(join(root, "packages"))) {
    const dir = join("packages", pkg, "test");
    if (!existsSync(join(root, dir))) continue;
    for (const f of readdirSync(join(root, dir))) if (f.endsWith(".test.ts")) out.push(`${dir}/${f}`);
  }
  for (const f of readdirSync(join(root, "site"))) if (f.endsWith(".test.ts")) out.push(`site/${f}`);
  return out.sort();
}

const IMPORT_RE =
  /(?:\bimport|\bexport)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*[,)]/g;

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function resolveFile(base: string): string | undefined {
  const tries = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")];
  if (base.endsWith(".js")) tries.push(base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx"));
  return tries.find(isFile);
}

/** `@sbg/<name>[/<sub>]` → the file its package.json `exports` points at. */
function workspaceResolver(root: string): (spec: string) => string | undefined {
  const pkgs = new Map<string, { dir: string; exports: Record<string, string> }>();
  for (const d of readdirSync(join(root, "packages"))) {
    const pj = join(root, "packages", d, "package.json");
    if (!isFile(pj)) continue;
    const j = JSON.parse(readFileSync(pj, "utf8"));
    const ex = typeof j.exports === "string" ? { ".": j.exports } : (j.exports ?? (j.main ? { ".": j.main } : {}));
    pkgs.set(j.name, { dir: join(root, "packages", d), exports: ex });
  }
  return (spec) => {
    const m = /^(@sbg\/[^/]+)(\/.*)?$/.exec(spec);
    const p = m && pkgs.get(m[1]!);
    if (!p) return undefined;
    const key = m[2] ? `.${m[2]}` : ".";
    const target = p.exports[key];
    return target ? resolveFile(join(p.dir, target)) : resolveFile(join(p.dir, m[2] ?? "src/index"));
  };
}

/** Every repo file each test file imports, directly or not (repo-relative paths). */
export function importClosures(tests: string[], root = ROOT): Map<string, Set<string>> {
  const ws = workspaceResolver(root);
  const deps = new Map<string, string[]>();
  const depsOf = (abs: string): string[] => {
    let d = deps.get(abs);
    if (d) return d;
    d = [];
    deps.set(abs, d);
    if (!/\.(ts|tsx|mts)$/.test(abs)) return d;
    const src = readFileSync(abs, "utf8");
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (!spec) continue;
      const hit = spec.startsWith(".") ? resolveFile(resolve(dirname(abs), spec)) : ws(spec);
      if (hit && !hit.includes("node_modules")) d.push(hit);
    }
    return d;
  };
  const out = new Map<string, Set<string>>();
  for (const t of tests) {
    const seen = new Set<string>();
    const stack = [join(root, t)];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      stack.push(...depsOf(f));
    }
    out.set(t, new Set([...seen].map((f) => relative(root, f))));
  }
  return out;
}

/**
 * The test files to run for these changed paths, or "all".
 * 1. A full-suite path → "all".
 * 2. A test whose import closure holds a changed file.
 * 3. Tests that name the changed file (its basename appears in the test's source).
 * 4. Each changed file has a scope: packages/<p>/** → that package's tests; drivers/ and
 *    passive-radiators/ → packages/db-tools tests; anything else (site, docs, root docs, plugin,
 *    workflows) → the site tests. Tests in that scope that read the disk (they check source or
 *    fixture files as text) run too, and when no test imports the file (fixtures, data, deleted
 *    files, scripts run as processes) the whole scope runs.
 */
export function affectedTests(
  changed: string[],
  closures: Map<string, Set<string>>,
  sources: Map<string, string> = new Map(),
): string[] | "all" {
  if (changed.some((f) => FULL_SUITE.some((re) => re.test(f)))) return "all";
  const tests = [...closures.keys()];
  const readsDisk = (t: string) => DISK_RE.test(sources.get(t) ?? "");
  const hit = new Set<string>();
  for (const f of changed) {
    const name = f.slice(f.lastIndexOf("/") + 1);
    const importers = tests.filter((t) => closures.get(t)!.has(f));
    importers.forEach((t) => hit.add(t));
    tests.filter((t) => sources.get(t)?.includes(name)).forEach((t) => hit.add(t));
    const pkg = /^packages\/([^/]+)\//.exec(f)?.[1];
    const prefix = pkg
      ? `packages/${pkg}/test/`
      : /^(drivers|passive-radiators)\//.test(f)
        ? "packages/db-tools/test/"
        : "site/";
    const scope = tests.filter((t) => t.startsWith(prefix));
    (importers.length ? scope.filter(readsDisk) : scope).forEach((t) => hit.add(t));
  }
  return [...hit].sort();
}

const DISK_RE = /\b(readFileSync|readdirSync|readFile|readdir|globSync|spawnSync|spawn|execFileSync|execFile|execSync)\(/;

export function testSources(tests: string[], root = ROOT): Map<string, string> {
  return new Map(tests.map((t) => [t, readFileSync(join(root, t), "utf8")]));
}

/**
 * Test files that take minutes on their own: site/build.test.ts builds the whole site (a page per
 * driver, ~3 min in CI); the app matrix runs 271 generated speakers (~2.5 min) and its action
 * sequences (~1.75 min). `node --test` sorts its files, so it would start among the last and run
 * alone at the end while the other cores sit idle.
 */
export const SLOW = ["site/build.test.ts", "packages/web/test/appMatrix.test.ts", "packages/web/test/appMatrixSequences.test.ts"];

export interface Run {
  args: string[];
  files: string[];
  /** Hold the output and print it after the other run's (no interleaved TAP). */
  buffered?: boolean;
}

/**
 * How to run `files`: one `node --test`, or, when SLOW files are among others, a run for the slow
 * ones started alongside a run for the rest, splitting the concurrency (`--test-concurrency=N` in
 * `nodeArgs`, else node's default: one fewer than the cores) between them.
 */
export function runs(files: string[], nodeArgs: string[], cores = availableParallelism()): Run[] {
  const slow = files.filter((f) => SLOW.includes(f));
  const rest = files.filter((f) => !SLOW.includes(f));
  if (!slow.length || !rest.length) return [{ args: nodeArgs, files }];
  let n = Math.max(1, cores - 1);
  const args: string[] = [];
  for (let i = 0; i < nodeArgs.length; i++) {
    const m = /^--test-concurrency(?:=(.*))?$/.exec(nodeArgs[i]!);
    if (!m) args.push(nodeArgs[i]!);
    else n = Number(m[1] ?? nodeArgs[++i]) || n;
  }
  return [
    { args: [...args, `--test-concurrency=${slow.length}`], files: slow, buffered: true },
    { args: [...args, `--test-concurrency=${Math.max(1, n - slow.length)}`], files: rest },
  ];
}

function runTests(r: Run): Promise<{ status: number; output: Buffer[] }> {
  return new Promise((done) => {
    const output: Buffer[] = [];
    const child = spawn(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", ...r.args, ...r.files], {
      cwd: ROOT,
      stdio: r.buffered ? ["ignore", "pipe", "pipe"] : "inherit",
    });
    child.stdout?.on("data", (b: Buffer) => output.push(b));
    child.stderr?.on("data", (b: Buffer) => output.push(b));
    child.on("close", (code) => done({ status: code ?? 1, output }));
  });
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function lines(s: string): string[] {
  return s.split("\n").filter(Boolean);
}

/** Changed paths vs `base` (default: merge base with origin/main), plus uncommitted and untracked. */
export function changedFiles(base?: string): string[] {
  let from = base;
  if (!from) {
    try {
      from = git("merge-base", "origin/main", "HEAD");
    } catch {
      from = "origin/main"; // shallow clone without the merge base: a superset, still safe
    }
  }
  const files = new Set(lines(git("diff", "--name-only", from, "HEAD")));
  if (!base) {
    lines(git("diff", "--name-only", "HEAD")).forEach((f) => files.add(f));
    lines(git("ls-files", "--others", "--exclude-standard")).forEach((f) => files.add(f));
  }
  return [...files].sort();
}

async function main(argv: string[]): Promise<number> {
  const dash = argv.indexOf("--");
  const own = dash < 0 ? argv : argv.slice(0, dash);
  const nodeArgs = dash < 0 ? [] : argv.slice(dash + 1);
  // `pnpm test --test-concurrency=4` without `--` still works: unknown flags go to node --test.
  const known = new Set(["--affected", "--list"]);
  const baseAt = own.indexOf("--base");
  const base = baseAt >= 0 ? own[baseAt + 1] : undefined;
  const explicit: string[] = [];
  own.forEach((a, i) => {
    if (known.has(a) || (baseAt >= 0 && (i === baseAt || i === baseAt + 1))) return;
    if (!a.startsWith("-") && a.endsWith(".ts")) explicit.push(a);
    else nodeArgs.push(a);
  });

  const agent = !!process.env.CLAUDECODE && !process.env.CI && !process.env.FULL;
  const affected = !explicit.length && (own.includes("--affected") || agent);
  const all = allTestFiles();
  let files: string[] = explicit.length ? explicit : all;
  if (affected) {
    const changed = changedFiles(base);
    const pick = affectedTests(changed, importClosures(all), testSources(all));
    files = pick === "all" ? all : pick;
    const why = pick === "all" ? "a dependency, config or CI file changed" : `${changed.length} changed file(s)`;
    console.error(`[test] ${files.length}/${all.length} test files (${why}).${agent ? " Agent session: FULL=1 pnpm test runs all; CI runs all before merge." : ""}`);
  }
  if (own.includes("--list")) {
    console.log(files.join("\n"));
    return 0;
  }
  if (!files.length) {
    console.error("[test] No test file is affected by the changes.");
    return 0;
  }
  const plan = runs(files, nodeArgs);
  if (plan.length > 1) console.error(`[test] ${plan[0]!.files.join(", ")}: started alongside the rest, output after theirs.`);
  const results = await Promise.all(plan.map(runTests));
  for (const r of results) for (const b of r.output) process.stdout.write(b);
  return results.find((r) => r.status !== 0)?.status ?? 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
