/**
 * Deletes branches nobody needs any more, so the branch list stays readable without anyone
 * cleaning it by hand. Run weekly by .github/workflows/prune-branches.yml (private dev repo only).
 *
 * A branch goes when nothing open uses it and one of these holds:
 *  - its last pull request is closed or merged and the branch has no commit since (head = that PR's head);
 *  - it has no commits that main lacks (fully merged), and is older than a week.
 * Kept always: main, the long-lived branches below, any branch with an open pull request, any
 * branch with a commit in the last 7 days. Everything else is listed as "left alone".
 *
 *   prune-branches.ts [--dry]   needs GITHUB_TOKEN and GITHUB_REPOSITORY; --dry lists only.
 */
export const KEEP = new Set(["main", "gh-pages", "cla-signatures", "walkthrough/tours"]);
export const MIN_AGE_DAYS = 7;

export interface Branch { name: string; sha: string; committedAt: string; aheadOfMain: number }
export interface Pr { head: string; sha: string; state: "open" | "closed"; updatedAt: string }

export type Verdict = { name: string; action: "delete" | "keep"; why: string };

/** Pure, for tests. */
export function judge(branches: Branch[], prs: Pr[], now: number): Verdict[] {
  const byHead = new Map<string, Pr[]>();
  for (const p of prs) byHead.set(p.head, [...(byHead.get(p.head) ?? []), p]);
  return branches.map((b): Verdict => {
    if (KEEP.has(b.name)) return { name: b.name, action: "keep", why: "long-lived" };
    const own = (byHead.get(b.name) ?? []).sort((x, y) => Date.parse(y.updatedAt) - Date.parse(x.updatedAt));
    if (own.some((p) => p.state === "open")) return { name: b.name, action: "keep", why: "open pull request" };
    const ageDays = (now - Date.parse(b.committedAt)) / 86400e3;
    if (ageDays < MIN_AGE_DAYS) return { name: b.name, action: "keep", why: "commit in the last week" };
    const last = own[0];
    if (last && last.sha === b.sha) return { name: b.name, action: "delete", why: "its pull request is closed" };
    if (b.aheadOfMain === 0) return { name: b.name, action: "delete", why: "fully merged into main" };
    return { name: b.name, action: "keep", why: last ? "commits after its pull request closed" : "unmerged work, no pull request" };
  });
}

async function gh(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", ...(init.headers ?? {}) },
  });
  if (!res.ok && res.status !== 204) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function all(path: string): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; ; page++) {
    const batch = await gh(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

if (import.meta.main) {
  const dry = process.argv.includes("--dry");
  const raw = await all("/branches");
  const prs: Pr[] = (await all("/pulls?state=all")).map((p) => ({ head: p.head.ref, sha: p.head.sha, state: p.state, updatedAt: p.updated_at }));
  const branches: Branch[] = [];
  for (const b of raw) {
    if (KEEP.has(b.name)) { branches.push({ name: b.name, sha: b.commit.sha, committedAt: new Date().toISOString(), aheadOfMain: 0 }); continue; }
    // An orphan branch (e.g. fetch-data/*) shares no history with main: never "fully merged".
    const ahead = await gh(`/compare/main...${encodeURIComponent(b.name)}`).then((c) => c.ahead_by as number, () => Infinity);
    const commit = await gh(`/commits/${b.commit.sha}`);
    branches.push({ name: b.name, sha: b.commit.sha, committedAt: commit.commit.committer.date, aheadOfMain: ahead });
  }
  const verdicts = judge(branches, prs, Date.now());
  for (const v of verdicts.filter((x) => x.action === "delete")) {
    if (!dry) await gh(`/git/refs/heads/${v.name.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" });
    console.log(`${dry ? "would delete" : "deleted"} ${v.name} (${v.why})`);
  }
  for (const v of verdicts.filter((x) => x.action === "keep" && !KEEP.has(x.name))) console.log(`left alone ${v.name} (${v.why})`);
  const n = verdicts.filter((x) => x.action === "delete").length;
  console.log(`\n${dry ? "Would delete" : "Deleted"} ${n} of ${raw.length} branches.`);
}
