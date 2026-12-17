import { test } from "node:test";
import assert from "node:assert/strict";
import { closedIssues, pendingTicks, readWatermark, reasons, writeWatermark, type Snapshot } from "../scripts/pm-gate.ts";

const W = { start: "2026-12-06T16:51:00Z", end: "2026-12-06T17:15:00Z" };
const empty = (): Snapshot => ({ now: "2026-12-06T18:51:00Z", decisionsBody: "", decisionsComments: [], prs: [], urgentBugs: [], mainRuns: [], lockedIssues: [] });
const pr = (over: Partial<Snapshot["prs"][number]> = {}) => ({
  number: 1, labels: [], body: "", headCommittedAt: "2026-12-06T10:00:00Z", checkCompletedAt: null, labelEvents: [], comments: [], ...over,
});

test("watermark: read the new and the old form, write in place or at the end", () => {
  assert.deepEqual(readWatermark("x\n<!-- pm-watermark:start=A1;end=B2 -->\n"), { start: "A1", end: "B2" });
  assert.deepEqual(readWatermark("<!-- pm-watermark:2026-12-06T17:15:14Z -->"), { start: "2026-12-06T17:15:14Z", end: "2026-12-06T17:15:14Z" });
  assert.equal(readWatermark("no marker"), null);
  assert.equal(writeWatermark("a\n<!-- pm-watermark:old -->\nb", W), `a\n<!-- pm-watermark:start=${W.start};end=${W.end} -->\nb`);
  assert.match(writeWatermark("a", W), /a\n\n<!-- pm-watermark:start=/);
});

test("nothing happened → no reasons", () => {
  assert.deepEqual(reasons(empty(), W), []);
});

test("Decisions: an unapplied tick is work; a struck (applied) entry or an unticked box isn't", () => {
  const s = empty();
  s.decisionsBody = "### ~~1. x~~ ✓ A\n- ~~[x] Hold~~ ✓ held\n- [ ] **A** — y";
  assert.equal(pendingTicks(s.decisionsBody), 0);
  s.decisionsBody += "\n- [x] **Merge** (recommended)";
  assert.deepEqual(reasons(s, W), ["Decisions: 1 ticked box(es) not applied"]);
});

test("PR events: wip / chat-locked PRs never count; the PM's own comments don't either", () => {
  const s = empty();
  s.prs = [
    pr({ number: 2, labels: ["wip"], headCommittedAt: "2026-12-06T18:00:00Z" }),
    pr({ number: 3, comments: [{ at: "2026-12-06T18:00:00Z", author: "daliusiv", body: "**[PR review] abc** ✓" }] }),
    pr({ number: 8, comments: [{ at: "2026-12-06T18:00:00Z", author: "daliusiv", body: "Dalius ticked **Merge** on entry 7 → `merge-ok`." }] }),
  ];
  assert.deepEqual(reasons(s, W), []);
  s.prs.push(pr({ number: 4, checkCompletedAt: "2026-12-06T17:00:00Z" }));
  s.prs.push(pr({ number: 5, comments: [{ at: "2026-12-06T18:00:00Z", author: "someone", body: "Handed to PM: wait for CI" }] }));
  s.prs.push(pr({ number: 6, labelEvents: [{ at: "2026-12-06T18:00:00Z", event: "unlabeled", label: "wip" }] }));
  assert.deepEqual(reasons(s, W), ["#4: check finished", "#5: comment", "#6: label"]);
});

test("a check that finished before the run started doesn't count twice", () => {
  const s = empty();
  s.prs = [pr({ checkCompletedAt: "2026-12-06T16:00:00Z" })];
  assert.deepEqual(reasons(s, W), []);
});

test("a priority-high bug touched since the run started is work", () => {
  const s = empty();
  s.urgentBugs = [{ number: 7, updatedAt: "2026-12-06T17:30:00Z" }];
  assert.deepEqual(reasons(s, W), ["#7: priority-high bug"]);
});

test("main: a push run that finished red after the run started is work (#1342)", () => {
  const s = empty();
  s.mainRuns = [
    { sha: "aaaaaaa1111", conclusion: "success", completedAt: "2026-12-06T18:00:00Z" },
    { sha: "bbbbbbb2222", conclusion: "cancelled", completedAt: "2026-12-06T17:40:00Z" },
    { sha: "ccccccc3333", conclusion: null, completedAt: null },
    { sha: "ddddddd4444", conclusion: "failure", completedAt: "2026-12-06T16:00:00Z" },
  ];
  assert.deepEqual(reasons(s, W), []);
  s.mainRuns.unshift({ sha: "eeeeeee5555", conclusion: "failure", completedAt: "2026-12-06T17:30:00Z" });
  assert.deepEqual(reasons(s, W), ["main: check red on eeeeeee"]);
});

test("a PR that closes an issue under `working: chat` is locked like one with `wip` (#1342)", () => {
  assert.deepEqual(closedIssues("Closes #12, fixes #13\nResolved: #14 and #15"), [12, 13, 14]);
  const s = empty();
  s.lockedIssues = [12];
  s.prs = [pr({ number: 2, body: "Fix.\n\nCloses #12", checkCompletedAt: "2026-12-06T17:00:00Z" })];
  assert.deepEqual(reasons(s, W), []);
  s.lockedIssues = [];
  assert.deepEqual(reasons(s, W), ["#2: check finished"]);
});
