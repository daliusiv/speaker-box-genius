import { test } from "node:test";
import assert from "node:assert/strict";
import { retuned } from "../src/chartEdit.ts";
import { accept, acceptedFrom, applyAccepted, badgeOf, limitIssues, scopeIssues, scopeOf, sectionIssues, sectionOf, lowerDrive, MAX_ACCEPTED, reopens, unaccept, withAccepted, type Issue, type LimitInput } from "../src/checks.ts";
import { airLimitOf, limitsOf, portLimitOf, runDesigns, solveDriver } from "../src/sim.ts";
import { viewOf } from "../src/speaker.ts";
import { compactState, decodeState, DEFAULT_STATE, encodeState, type AppState, type DesignState } from "../src/state.ts";

const issue = (id: string, now: number | null, tone: Issue["tone"] = "over"): Issue => ({
  id,
  kind: "xmax",
  tone,
  group: { kind: "box", id: id.split(":").slice(1).join(":"), label: id },
  title: id,
  detail: "",
  ...(now === null ? {} : { value: { now, worse: "up" as const, text: `${now}`, show: (v: number) => `${v}` } }),
  actions: [],
});

test("an accepted issue re-opens only past 10 % worse than accepted", () => {
  assert.equal(reopens(121.5, 110, "up"), true);
  assert.equal(reopens(121, 110.1, "up"), false);
  assert.equal(reopens(90, 100, "down"), true);
  assert.equal(reopens(91, 100, "down"), false);
  const list = accept([], issue("xmax:w0:d1", 110));
  assert.deepEqual(list, [{ id: "xmax:w0:d1", at: 110 }]);
  assert.equal(applyAccepted([issue("xmax:w0:d1", 115)], list)[0]!.state, "accepted");
  const re = applyAccepted([issue("xmax:w0:d1", 122)], list)[0]!;
  assert.equal(re.state, "reopened");
  assert.equal(re.acceptedAt, 110);
  // Accepting again moves the mark to the value now.
  assert.deepEqual(accept(list, issue("xmax:w0:d1", 120)), [{ id: "xmax:w0:d1", at: 120 }]);
  // No value: accepted stays accepted.
  assert.equal(applyAccepted([issue("gap:w1", null)], accept([], issue("gap:w1", null)))[0]!.state, "accepted");
  assert.deepEqual(unaccept(list, "xmax:w0:d1"), []);
});

test("the badge counts open and re-opened issues, coloured by the worst", () => {
  const list = accept([], issue("a", 110));
  const checked = applyAccepted([issue("a", 111), issue("b", null, "warn"), issue("c", null, "missing")], list);
  assert.deepEqual(badgeOf(checked), { count: 2, tone: "warn" });
  assert.deepEqual(badgeOf(applyAccepted([issue("a", 200)], list)), { count: 1, tone: "over" });
  assert.deepEqual(badgeOf([]), { count: 0, tone: null });
});

test("acceptances read from a link: bad entries dropped, one per id, capped", () => {
  assert.deepEqual(acceptedFrom([{ id: "a", at: 1 }, { id: "", at: 2 }, { at: 3 }, null, "x", { id: "b", at: "no" }, { id: "a", at: 4 }]), [
    { id: "b", at: 0 },
    { id: "a", at: 4 },
  ]);
  assert.deepEqual(acceptedFrom({ id: "a" }), []);
  const many = Array.from({ length: MAX_ACCEPTED + 5 }, (_, i) => ({ id: `k${i}`, at: i }));
  const got = acceptedFrom(many);
  assert.equal(got.length, MAX_ACCEPTED);
  assert.equal(got[0]!.id, "k5");
});

test("acceptances survive a link, a short link and a way view; none leaves no key", () => {
  const s = withAccepted(DEFAULT_STATE, [{ id: "port:w0:d2", at: 144.1 }]);
  assert.deepEqual(decodeState(encodeState(s))!.speaker.accepted, [{ id: "port:w0:d2", at: 144.1 }]);
  assert.deepEqual((compactState(s).speaker as { accepted?: unknown }).accepted, [{ id: "port:w0:d2", at: 144.1 }]);
  assert.equal("accepted" in (compactState(DEFAULT_STATE).speaker as object), false);
  assert.equal("accepted" in withAccepted(s, []).speaker, false);
  assert.equal(decodeState(encodeState(DEFAULT_STATE))!.speaker.accepted, undefined);
  assert.deepEqual(viewOf(s, 0).speaker.accepted, s.speaker.accepted);
});

/** The default driver in a ported box at 200 W, no filter: over Xmax, cone free below 20 Hz. */
function hotPorted(): { s: AppState; input: LimitInput } {
  const v = DEFAULT_STATE.designs.find((d) => d.kind === "vented")! as Extract<DesignState, { kind: "vented" }>;
  const base: AppState = { ...DEFAULT_STATE, power: 200, highPass: { ...DEFAULT_STATE.highPass, on: false }, designs: [{ ...v, vb_l: 60 }] };
  const s: AppState = { ...base, designs: [retuned(base, base.designs[0]!, 30)!] };
  const d = runDesigns(s, solveDriver(s))[0]!;
  return { s, input: { way: { id: "w0", label: "Woofer" }, boxes: [{ id: d.design.id, name: "Ported", color: d.color, result: d.result }], state: s, portLimit: portLimitOf(s), airLimit: airLimitOf(s) } };
}

test("limit issues: one per limit the box is over, with stable ids, the kinds usage stats know", () => {
  const { s, input } = hotPorted();
  const box = input.boxes[0]!;
  const l = limitsOf(box.result, s.xmax_mm, false, input.portLimit, input.airLimit);
  const issues = limitIssues(input);
  const overIds = issues.filter((i) => i.group.kind === "box" && i.tone === "over").map((i) => i.kind);
  assert.deepEqual(overIds.sort(), [...l.over].sort());
  for (const i of issues.filter((x) => x.group.kind === "box")) assert.equal(i.id, `${i.kind}:w0:${box.id}`);
  assert.deepEqual(limitIssues(input).map((i) => i.id), issues.map((i) => i.id));
  if (l.below) {
    const below = issues.find((i) => i.kind === "xmax_below")!;
    assert.equal(below.id, "xmax_below:w0");
    assert.equal(below.actions[0]!.id, "highpass");
    assert.ok(below.actions[0]!.data! >= 10);
  }
  // A lower drive clears it.
  const quiet = { ...input, state: { ...s, power: 0.01 } };
  const q = runDesigns({ ...s, power: 0.01 }, solveDriver(s))[0]!;
  assert.deepEqual(limitIssues({ ...quiet, boxes: [{ ...box, result: q.result }] }), []);
});

test("Lower the drive rounds down to two figures, so it stays within", () => {
  assert.equal(lowerDrive({ ...DEFAULT_STATE, drive: "watts", power: 250 }, 0.6).power, 90);
  assert.equal(lowerDrive({ ...DEFAULT_STATE, drive: "watts", power: 250 }, 0.594).power, 88);
  assert.equal(lowerDrive({ ...DEFAULT_STATE, drive: "volts", volts: 20 }, 0.5).volts, 10);
  assert.equal(lowerDrive({ ...DEFAULT_STATE, drive: "volts", volts: 20 }, 0.4321).volts, 8.6);
});

test("what counts: the box picked for the speaker, or one merged row per kind while boxes are compared", () => {
  assert.deepEqual(scopeOf(["a", "b"], "b"), { mode: "picked", id: "b" });
  assert.deepEqual(scopeOf(["a"], null), { mode: "picked", id: "a" });
  assert.deepEqual(scopeOf(["a", "b"], null), { mode: "comparing" });
  // A picked box that's switched off no longer decides.
  assert.deepEqual(scopeOf(["a", "b"], "c"), { mode: "comparing" });
  const all = [issue("xmax:w0:a", 142), issue("xmax:w0:b", 192), { ...issue("pr:w0:b", 120), kind: "pr" as const }, { ...issue("xmax_below:w0", 150), group: { kind: "system" as const, id: "input", label: "System · Input" } }];
  const picked = scopeIssues(all, new Map([["w0", scopeOf(["a", "b"], "a")]]));
  assert.deepEqual(picked.map((i) => !!i.alt), [false, true, true, false]);
  assert.deepEqual(picked.map((i) => i.id), all.map((i) => i.id));
  assert.equal(badgeOf(applyAccepted(picked, [])).count, 2);
  const comparing = scopeIssues(all, new Map([["w0", scopeOf(["a", "b"], null)]]));
  assert.deepEqual(comparing.map((i) => i.mergeKey), ["xmax:w0", "xmax:w0", "pr:w0", undefined]);
  // Cone past Xmax on two boxes counts once.
  assert.equal(badgeOf(applyAccepted(comparing, [])).count, 3);
  // A way with no scope (not simulated yet) is left alone.
  assert.deepEqual(scopeIssues(all, new Map()), all);
});

test("sections: can't be built, over at the drive, build, to check, missing; furthest over first; other boxes left out", () => {
  const fit: Issue = { ...issue("port_fit:w0:a", 1002), kind: "port_fit" };
  const cut: Issue = { ...issue("cutout_off:w1", null), kind: "cutout_off" };
  const list = [issue("xmax:w0:a", 142), cut, issue("x:w0:a", null, "missing"), fit, issue("pr:w0:a", 204), issue("y:w0:a", null, "warn"), { ...issue("xmax:w0:b", 300), alt: true }];
  assert.deepEqual(sectionIssues(list).map((s) => [s.section, s.issues.map((i) => i.id)]), [
    ["cant", ["port_fit:w0:a"]],
    ["drive", ["pr:w0:a", "xmax:w0:a"]],
    ["build", ["cutout_off:w1"]],
    ["check", ["y:w0:a"]],
    ["missing", ["x:w0:a"]],
  ]);
  // A port that only needs folding is something to check, not unbuildable.
  assert.equal(sectionOf({ kind: "port_fit", tone: "warn" }), "check");
});

test("limit issues say where the peak is; with a box picked the input check is about that box", () => {
  const { s, input } = hotPorted();
  const box = input.boxes[0]!;
  const issues = limitIssues(input);
  for (const i of issues.filter((x) => x.group.kind === "box" && x.tone === "over")) {
    // A flared port graded at its throat says so (#1110): "at the throat, 28 Hz".
    assert.match(i.where ?? "", /^at (the throat, )?\d+ Hz$/, i.id);
    assert.ok(i.detail.includes(`at ${i.where!.replace(/^at (the throat, )?/, "")}`), i.detail);
  }
  const l = limitsOf(box.result, s.xmax_mm, false, input.portLimit, input.airLimit);
  if (l.below) {
    assert.ok(limitIssues({ ...input, counted: box.id }).some((i) => i.kind === "xmax_below"));
    assert.equal(limitIssues({ ...input, counted: "another" }).some((i) => i.kind === "xmax_below"), false);
  }
});

test("#1109: a drive above the rated power is one amber row that never blocks \"Nothing over a limit\"", async () => {
  const { ratedIssue } = await import("../src/checks.ts");
  const { s, input } = hotPorted();
  const box = input.boxes[0]!;
  const picked = { ...input, counted: box.id, rated: { watts: 800, rated: 400 } };
  const row = ratedIssue(picked)!;
  assert.equal(row.id, "rated:w0");
  assert.equal(row.tone, "warn");
  assert.equal(row.title, "Drive is above the driver's rated power");
  assert.equal(row.value!.text, "800 W · rated 400 W");
  assert.deepEqual(row.actions.map((a) => [a.id, a.label]), [["rated_drive", "Set the drive to 400 W (rated)"], ["show_maxspl", "Show on Max SPL"]]);
  assert.equal(row.actions[0]!.data, 400);
  assert.equal(row.group.label, `Woofer · ${box.name}`);
  assert.equal(limitIssues(picked).filter((i) => i.kind === "rated").length, 1);
  // At or below the rating, without a rating, or with no rating input: none.
  assert.equal(ratedIssue({ ...picked, rated: { watts: 300, rated: 400 } }), null);
  assert.equal(ratedIssue({ ...picked, rated: { watts: 400, rated: 400 } }), null);
  assert.equal(ratedIssue({ ...picked, rated: null }), null);
  assert.equal(ratedIssue({ ...picked, rated: { watts: 800, rated: 0 } }), null);
  // Accepted at 800 W, it comes back once the drive is 10 % worse.
  const at = row.value!.now;
  assert.equal(reopens(ratedIssue({ ...picked, rated: { watts: 870, rated: 400 } })!.value!.now, at, "up"), false);
  assert.equal(reopens(ratedIssue({ ...picked, rated: { watts: 900, rated: 400 } })!.value!.now, at, "up"), true);
  void s;
});

test("an open row leaves out only the fix that leads back to where Checks was opened from (#1466 nit 1)", async () => {
  const { shownActions } = await import("../src/checks.ts");
  const i = { actions: [{ id: "invert", label: "Invert the tweeter" }, { id: "show_system", label: "Show the response" }] } as Pick<Issue, "actions">;
  // Opened from System's Response chart: "Show the response" would only lead back there.
  assert.deepEqual(shownActions(i, "show_system").map((a) => a.label), ["Invert the tweeter"]);
  // Opened from anywhere else (no `back`, or another action's): every fix is listed.
  assert.deepEqual(shownActions(i).map((a) => a.label), ["Invert the tweeter", "Show the response"]);
  assert.deepEqual(shownActions(i, "chart").map((a) => a.label), ["Invert the tweeter", "Show the response"]);
});
