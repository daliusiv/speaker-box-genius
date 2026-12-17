/**
 * The PM's day-run gate: is there anything for a day run to do? Run before cloning (fetch this one
 * file through the API), so a run with nothing to do costs a few REST calls and no model reasoning.
 *
 *   pm-gate.ts check          prints one JSON line {work, reasons, start}; with no work it also
 *                             moves the watermark itself. Exit 0 = work, 3 = nothing to do.
 *   pm-gate.ts check --dry    the same, but never writes the watermark (to try it).
 *   pm-gate.ts done <start>   at the end of a run that did work (and of every night run): moves the
 *                             watermark to start=<start> end=now.
 *
 * The watermark is `<!-- pm-watermark:start=<ISO>;end=<ISO> -->` in the log issue's body (#267).
 * Events the PM itself may cause during a run (pushes, labels, finished checks) count from the run's
 * start, so the next run picks up what they lead to; comments count from its end, because the PM
 * comments under the same account as Dalius. Ticks in the Decisions issue need no clock: an unstruck
 * entry with a ticked box is an answer the PM hasn't applied yet. A push to main whose CI finished red
 * after the run's start is work too (a chat's batch merge broke main, #1342). A PR is locked by `wip`,
 * by `working: chat` on itself, or by `working: chat` on an issue its body closes.
 *
 * Uses only `gh api` (REST; GraphQL is blocked in sessions) and node built-ins.
 */
import { execFileSync } from "node:child_process";

export const REPO = "repos/daliusiv/speaker-box-genius-dev";
export const LOG_ISSUE = 267;
export const DECISIONS_ISSUE = 1157;
const MARK = /<!-- pm-watermark:([^>]*?) -->/;

export interface Watermark { start: string; end: string }

/** Read the watermark from the log issue's body (the old one-time form counts as both). */
export function readWatermark(body: string): Watermark | null {
  const m = MARK.exec(body);
  if (!m) return null;
  const v = m[1]!.trim();
  const kv = Object.fromEntries(v.split(";").map((p) => p.split("=") as [string, string]).filter((p) => p.length === 2));
  if (kv.start && kv.end) return { start: kv.start, end: kv.end };
  return /^\d{4}-/.test(v) ? { start: v, end: v } : null;
}

export function writeWatermark(body: string, w: Watermark): string {
  const mark = `<!-- pm-watermark:start=${w.start};end=${w.end} -->`;
  return MARK.test(body) ? body.replace(MARK, mark) : `${body.trimEnd()}\n\n${mark}\n`;
}

/** An unstruck Decisions entry with a ticked box (applied entries lose their option lines). */
export function pendingTicks(body: string): number {
  return body.split("\n").filter((l) => /^\s*- \[x\]/i.test(l) && !l.includes("~~")).length;
}

/** A comment by the account that is a human answer, not the PM's own log, review or note. */
export function isHumanComment(body: string): boolean {
  const t = body.trimStart();
  return !(t.startsWith("**[") || t.startsWith("<!--") || t.startsWith("Decided ") || t.startsWith("Checked against main") || t.startsWith("Auto-merged") || t.startsWith("Merged ") || t.startsWith("Dalius ") || t.startsWith("No answer in 7 days"));
}

export interface PrSnapshot {
  number: number;
  labels: string[];
  body: string;
  headCommittedAt: string;
  checkCompletedAt: string | null;
  labelEvents: { at: string; event: "labeled" | "unlabeled"; label: string }[];
  comments: { at: string; author: string; body: string }[];
}

export interface Snapshot {
  now: string;
  decisionsBody: string;
  decisionsComments: { at: string; author: string; body: string }[];
  prs: PrSnapshot[];
  urgentBugs: { number: number; updatedAt: string }[];
  /** CI runs of pushes to main, newest first. */
  mainRuns: { sha: string; conclusion: string | null; completedAt: string | null }[];
  /** Open issues labelled `working: chat`. */
  lockedIssues: number[];
}

/** The issues a PR body closes (`Closes #n`, `Fixes #n`, `Resolves #n`, any tense). */
export function closedIssues(body: string): number[] {
  return [...body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)].map((m) => Number(m[1]));
}

/** Locked for the PM: `wip` or `working: chat` on the PR, or `working: chat` on an issue it closes. */
export function isLocked(pr: { labels: string[]; body: string }, lockedIssues: number[]): boolean {
  if (pr.labels.includes("wip") || pr.labels.includes("working: chat")) return true;
  return closedIssues(pr.body).some((n) => lockedIssues.includes(n));
}

const OWNER = "daliusiv";
const after = (a: string, b: string) => Date.parse(a) > Date.parse(b);

/** The reasons there is work since the watermark; empty = nothing to do. Pure, for tests. */
export function reasons(s: Snapshot, w: Watermark): string[] {
  const out: string[] = [];
  const ticks = pendingTicks(s.decisionsBody);
  if (ticks) out.push(`Decisions: ${ticks} ticked box(es) not applied`);
  if (s.decisionsComments.some((c) => c.author === OWNER && after(c.at, w.end) && isHumanComment(c.body))) out.push("Decisions: new comment");
  const red = s.mainRuns.find((r) => r.conclusion === "failure" && r.completedAt && after(r.completedAt, w.start));
  if (red) out.push(`main: check red on ${red.sha.slice(0, 7)}`);
  for (const pr of s.prs) {
    if (isLocked(pr, s.lockedIssues)) continue;
    const why: string[] = [];
    if (after(pr.headCommittedAt, w.start)) why.push("new head");
    if (pr.checkCompletedAt && after(pr.checkCompletedAt, w.start)) why.push("check finished");
    if (pr.labelEvents.some((e) => after(e.at, w.start) && ((e.event === "labeled" && (e.label === "merge-ok" || e.label === "hold")) || (e.event === "unlabeled" && e.label === "wip")))) why.push("label");
    if (pr.comments.some((c) => after(c.at, w.end) && (c.body.trimStart().startsWith("Handed to PM:") || (c.author === OWNER && isHumanComment(c.body))))) why.push("comment");
    if (why.length) out.push(`#${pr.number}: ${why.join(", ")}`);
  }
  for (const b of s.urgentBugs) if (after(b.updatedAt, w.start)) out.push(`#${b.number}: priority-high bug`);
  return out;
}

function api<T>(path: string, paginate = false): T {
  const args = ["api", ...(paginate ? ["--paginate", "--slurp"] : []), path];
  const out = JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
  return (paginate ? (out as unknown[][]).flat() : out) as T;
}

type Gh = Record<string, any>;

function snapshot(w: Watermark, now: string): Snapshot {
  const decisions = api<Gh>(`${REPO}/issues/${DECISIONS_ISSUE}`);
  const since = (t: string) => encodeURIComponent(t);
  const dc = api<Gh[]>(`${REPO}/issues/${DECISIONS_ISSUE}/comments?per_page=100&since=${since(w.end)}`, true);
  const open = api<Gh[]>(`${REPO}/pulls?state=open&per_page=100`, true);
  const lockedIssues = api<Gh[]>(`${REPO}/issues?state=open&labels=${encodeURIComponent("working: chat")}&per_page=100`, true)
    .filter((i) => !i.pull_request)
    .map((i) => i.number as number);
  const prs: PrSnapshot[] = [];
  for (const pr of open) {
    const labels = (pr.labels as Gh[]).map((l) => l.name as string);
    const body = (pr.body as string | null) ?? "";
    if (isLocked({ labels, body }, lockedIssues)) continue;
    if (!after(pr.updated_at, w.start)) continue; // nothing at all happened on it
    const commit = api<Gh>(`${REPO}/commits/${pr.head.sha}`);
    const runs = api<Gh>(`${REPO}/commits/${pr.head.sha}/check-runs?check_name=check&per_page=10`);
    const done = (runs.check_runs as Gh[]).filter((r) => r.completed_at).map((r) => r.completed_at as string).sort().pop() ?? null;
    const events = api<Gh[]>(`${REPO}/issues/${pr.number}/events?per_page=100`, true).filter((e) => e.event === "labeled" || e.event === "unlabeled");
    const comments = api<Gh[]>(`${REPO}/issues/${pr.number}/comments?per_page=100&since=${since(w.end)}`, true);
    prs.push({
      number: pr.number,
      labels,
      body,
      headCommittedAt: commit.commit.committer.date,
      checkCompletedAt: done,
      labelEvents: events.map((e) => ({ at: e.created_at, event: e.event, label: e.label?.name ?? "" })),
      comments: comments.map((c) => ({ at: c.created_at, author: c.user.login, body: c.body ?? "" })),
    });
  }
  const bugs = api<Gh[]>(`${REPO}/issues?state=open&labels=${encodeURIComponent("bug,priority: high")}&since=${since(w.start)}&per_page=100`, true)
    .filter((i) => !i.pull_request)
    .map((i) => ({ number: i.number as number, updatedAt: i.updated_at as string }));
  const runs = api<Gh>(`${REPO}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=20`);
  const mainRuns = (runs.workflow_runs as Gh[]).map((r) => ({
    sha: r.head_sha as string,
    conclusion: (r.status === "completed" ? r.conclusion : null) as string | null,
    completedAt: (r.status === "completed" ? r.updated_at : null) as string | null,
  }));
  return {
    now,
    decisionsBody: decisions.body ?? "",
    decisionsComments: dc.map((c) => ({ at: c.created_at, author: c.user.login, body: c.body ?? "" })),
    prs,
    urgentBugs: bugs,
    mainRuns,
    lockedIssues,
  };
}

function logBody(): string {
  return api<Gh>(`${REPO}/issues/${LOG_ISSUE}`).body ?? "";
}

function saveWatermark(w: Watermark): void {
  const body = writeWatermark(logBody(), w);
  execFileSync("gh", ["api", "-X", "PATCH", `${REPO}/issues/${LOG_ISSUE}`, "--input", "-"], { input: JSON.stringify({ body }), encoding: "utf8" });
}

if (import.meta.main) {
  const [cmd, arg] = process.argv.slice(2);
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  if (cmd === "check") {
    const w = readWatermark(logBody()) ?? { start: new Date(Date.now() - 2 * 3600e3).toISOString(), end: new Date(Date.now() - 2 * 3600e3).toISOString() };
    const r = reasons(snapshot(w, now), w);
    if (!r.length && arg !== "--dry") saveWatermark({ start: now, end: now });
    console.log(JSON.stringify({ work: r.length > 0, reasons: r, start: now }));
    process.exit(r.length ? 0 : 3);
  } else if (cmd === "done" && arg) {
    saveWatermark({ start: arg, end: now });
    console.log(JSON.stringify({ start: arg, end: now }));
  } else {
    console.error("usage: pm-gate.ts check | done <start ISO>");
    process.exit(2);
  }
}
