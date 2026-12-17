/**
 * Walkthroughs (walkthroughs/*.walk.ts): scripted tours of the built app that screenshot each
 * step with what it should show, for review by eye instead of clicking through the preview.
 *
 *   pnpm build:db && pnpm --filter @sbg/web build     first (the tours run on dist)
 *   pnpm walkthrough                                  every tour, desktop + phone
 *   pnpm walkthrough multi-way                        tours whose file name matches
 *   pnpm walkthrough --project desktop                one layout
 *   pnpm walkthrough --chrome <path>                  use this Chrome
 *   pnpm walkthrough --report                         only rebuild the page from the last run
 *   pnpm walkthrough --previous <report.json>         mark each step new / changed / unchanged against an
 *                                                     earlier run (same label, line and picture bytes)
 *
 * Output: packages/web/walkthrough-out/index.html (every step: picture, label, what it should
 * show, errors and checks) and report.json (the same, for a reviewer to read). Not committed.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { markSeen } from "./walkthroughCompare.ts";

const web = fileURLToPath(new URL("..", import.meta.url));
const out = join(web, "walkthrough-out");
const args = process.argv.slice(2);
const take = (flag: string) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args.splice(at, 2)[1] : undefined;
};
const chrome = take("--chrome");
const project = take("--project");
const previousPath = take("--previous");
// Read before the run clears the output folder (the previous report may live there).
const previous = previousPath && existsSync(previousPath) ? (JSON.parse(readFileSync(previousPath, "utf8")) as Run[]) : null;
const reportOnly = args.includes("--report");
const filters = args.filter((a) => !a.startsWith("--"));

let status = 0;
if (!reportOnly) {
  if (!existsSync(join(web, "dist", "app"))) {
    console.error("No build: run `pnpm build:db && pnpm --filter @sbg/web build` first.");
    process.exit(1);
  }
  rmSync(out, { recursive: true, force: true });
  const pw = ["exec", "playwright", "test", "-c", "walkthroughs/walkthrough.config.ts", ...filters, ...(project ? ["--project", project] : [])];
  const env = { ...process.env, ...(chrome ? { WALK_CHROME: chrome } : {}) };
  status = spawnSync("pnpm", pw, { cwd: web, stdio: "inherit", env }).status ?? 1;
}

interface Step {
  n: number;
  label: string;
  expect: string;
  item?: string;
  shot: string;
  errors: string[];
  checks?: string[];
  sha?: string;
  seen?: "new" | "changed" | "unchanged";
}
interface Run {
  tour: string;
  test: string;
  project: string;
  dir: string;
  status: string;
  error?: string;
  stopped: boolean;
  steps: Step[];
}

const runs: Run[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === ".pw") continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (name === "steps.json") {
      const [tour, test, project] = relative(out, dir).split("/") as [string, string, string];
      const data = JSON.parse(readFileSync(p, "utf8")) as { status: string; error?: string; steps: Step[] };
      runs.push({ tour, test, project, dir: relative(out, dir), status: data.status, error: data.error, stopped: existsSync(join(dir, "zz-stopped-here.png")), steps: data.steps });
    }
  }
};
if (existsSync(out)) walk(out);
runs.sort((a, b) => `${a.tour}/${a.test}/${a.project}`.localeCompare(`${b.tour}/${b.test}/${b.project}`));
for (const r of runs) for (const s of r.steps) if (s.shot && existsSync(join(out, r.dir, s.shot))) s.sha = createHash("sha256").update(readFileSync(join(out, r.dir, s.shot))).digest("hex").slice(0, 16);
const seen = previous ? markSeen(runs, previous) : null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const errorCount = runs.reduce((n, r) => n + r.steps.reduce((m, s) => m + s.errors.length, 0), 0);
const checkCount = runs.reduce((n, r) => n + r.steps.filter((s) => s.checks?.length).length, 0);
const stoppedCount = runs.filter((r) => r.status !== "passed" && r.status !== "skipped").length;

const html = `<!doctype html><meta charset="utf-8"><title>Walkthrough ${new Date().toISOString().slice(0, 16)}</title>
<style>
body{background:#11141A;color:#e6e8ec;font:14px/1.45 system-ui,sans-serif;margin:24px}
h1{font-size:20px}h2{font-size:16px;margin:32px 0 4px}.meta{color:#9aa3b2}
.bad{color:#ff8a7a}.ok{color:#7ee0a1}
.steps{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px;margin-top:12px}
.step{background:#1A1E26;border-radius:8px;padding:10px}.step img{width:100%;border-radius:4px;cursor:zoom-in}
.step.same{opacity:.45}.seen{font-size:12px;color:#9aa3b2}
.step b{display:block}.exp{color:#9aa3b2}.item{color:#4ED7E9;font-size:12px}.err{color:#ff8a7a;font:12px ui-monospace,monospace;white-space:pre-wrap}
</style>
<h1>Walkthrough</h1>
<p class="meta">${seen ? `${seen.new} new · ${seen.changed} changed · ${seen.unchanged} unchanged since the previous run · ` : ""}${runs.length} runs · <span class="${stoppedCount ? "bad" : "ok"}">${stoppedCount} stopped early</span> · <span class="${errorCount ? "bad" : "ok"}">${errorCount} errors</span> · <span class="${checkCount ? "bad" : "ok"}">${checkCount} steps with checks</span> · judge each picture against its line</p>
${runs
  .filter((r) => r.status !== "skipped")
  .map(
    (r) => `<h2>${esc(r.tour)} › ${esc(r.test)} · ${r.project}</h2>
<p class="${r.status === "passed" ? "ok" : "bad"}">${r.status === "passed" ? "Ran to the end" : `Stopped: ${esc(r.error ?? r.status)}`}</p>
<div class="steps">${r.steps
      .map(
        (s) => `<div class="step${s.seen === "unchanged" ? " same" : ""}">${s.seen ? `<div class="seen">${s.seen}</div>` : ""}${s.shot ? `<a href="${r.dir}/${s.shot}"><img loading="lazy" src="${r.dir}/${s.shot}"></a>` : ""}
<b>${s.n}. ${esc(s.label)}</b><div class="exp">Should show: ${esc(s.expect)}</div>${s.item ? `<div class="item">${esc(s.item)}</div>` : ""}${s.errors.length || s.checks?.length ? `<div class="err">${[...s.errors, ...(s.checks ?? [])].map(esc).join("\n")}</div>` : ""}</div>`,
      )
      .join("")}${r.stopped ? `<div class="step"><a href="${r.dir}/zz-stopped-here.png"><img src="${r.dir}/zz-stopped-here.png"></a><b>Where it stopped</b></div>` : ""}</div>`,
  )
  .join("\n")}`;

writeFileSync(join(out, "index.html"), html);
writeFileSync(join(out, "report.json"), JSON.stringify(runs, null, 2));
console.log(`\n${runs.length} runs, ${stoppedCount} stopped early, ${errorCount} errors, ${checkCount} steps with checks${seen ? `; ${seen.new} new, ${seen.changed} changed, ${seen.unchanged} unchanged steps` : ""}\nPage: ${join(out, "index.html")}`);
process.exit(reportOnly ? 0 : status);
