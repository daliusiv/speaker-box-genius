import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIssues, portIssues } from "../src/checksBuild.ts";
import { reportedIssues } from "../src/checks.ts";
import { DEFAULT_STATE, type DesignState } from "../src/state.ts";

const vented = () => structuredClone(DEFAULT_STATE.designs.find((d) => d.kind === "vented")!) as Extract<DesignState, { kind: "vented" }>;
const way = { id: "w0", label: "Woofer" };

test("a port longer than the box has room for is an issue, unless Build folds it", () => {
  const d = { ...vented(), shape: "round" as const, diameter_cm: 10, length_cm: 80, flare_cm: 0 };
  const [fit] = portIssues(way, d, "#f80", 40, { internalMax_cm: null, folds: false });
  assert.equal(fit!.id, `port_fit:w0:${d.id}`);
  assert.equal(fit!.kind, "port_fit");
  assert.equal(fit!.group.id, `w0:${d.id}`);
  assert.deepEqual(portIssues(way, d, "#f80", 40, { internalMax_cm: null, folds: true }), []);
  // A short one fits.
  assert.deepEqual(portIssues(way, { ...d, length_cm: 10 }, "#f80", 40, { internalMax_cm: null, folds: false }), []);
});

test("a round port shorter than its two flares is an issue", () => {
  const d = { ...vented(), shape: "round" as const, diameter_cm: 10, length_cm: 8, flare_cm: 5 };
  const ids = portIssues(way, d, "#f80", 40, { internalMax_cm: null, folds: false }).map((i) => i.kind);
  assert.deepEqual(ids, ["port_flare"]);
});

test("the default project's cabinet has nothing to check", () => {
  assert.deepEqual(buildIssues(DEFAULT_STATE), []);
});

test("a screen's own warnings get ids that hold across renders", () => {
  const a = reportedIssues("cut_list", ["The walls are thicker than half the box: check the outside size."], "Build · Cut list");
  const b = reportedIssues("cut_list", ["The walls are thicker than half the box: check the outside size."], "Build · Cut list");
  assert.equal(a[0]!.id, b[0]!.id);
  assert.match(a[0]!.id, /^cut_list:/);
  assert.equal(a[0]!.title, "The walls are thicker than half the box");
});

test("a port within folding is something to check; beyond it the box can't be built, with a refit when one exists", () => {
  const d = { ...vented(), shape: "slot" as const, slotHeight_cm: 3, slotWidth_cm: 20, length_cm: 60, flare_cm: 0 };
  const room = { internalMax_cm: null, folds: false };
  // 40 L cube: about 34 cm inside, 31 cm straight, about 93 cm folded.
  const [fold] = portIssues(way, d, "#f80", 40, room);
  assert.equal(fold!.tone, "warn");
  assert.match(fold!.title, /too long to fit/);
  assert.deepEqual(fold!.actions.map((a) => a.id), ["show_box"]);
  const [cant] = portIssues(way, { ...d, length_cm: 1002 }, "#f80", 40, { ...room, canRefit: () => true });
  assert.equal(cant!.id, fold!.id);
  assert.equal(cant!.tone, "over");
  assert.match(cant!.title, /can't fit/);
  assert.deepEqual(cant!.actions.map((a) => a.id), ["fit_port", "show_box"]);
  assert.match(cant!.where!, /^room for /);
  // No port fits: nothing to offer but showing it.
  assert.deepEqual(portIssues(way, { ...d, length_cm: 1002 }, "#f80", 40, { ...room, canRefit: () => false })[0]!.actions.map((a) => a.id), ["show_box"]);
});
