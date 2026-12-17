import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { sizeAllForDriver } from "../src/presets.ts";
import { alignOf, sealedPlans, ventedPlans } from "../src/calculators/subwooferMath.ts";
import { flatVolumeAt, isExamplePr, prVdRatio, sizeAllForGoal } from "../src/sizeGoals.ts";
import type { QuickPr } from "../src/quickStart.ts";
import type { PrDesign, PrParams } from "../src/state.ts";

const s: AppState = { ...DEFAULT_STATE, designs: [...DEFAULT_STATE.designs, newDesign("bandpass", DEFAULT_STATE.designs)] };
const byKind = (st: AppState, k: string) => st.designs.find((d) => d.kind === k)!;

test("Size all › Balanced is Size all as before", () => {
  const { notes, ...r } = sizeAllForGoal(s, "balanced");
  assert.deepEqual(r, sizeAllForDriver(s));
  assert.deepEqual(notes, []);
});

test("Size all › Compact and Deep give the subwoofer calculator's boxes; bandpass is left as it is (#750)", () => {
  const a = alignOf(s)!;
  for (const goal of ["compact", "deep"] as const) {
    const r = sizeAllForGoal(s, goal);
    const sealed = sealedPlans(a, s.drivers).find((p) => p.key === goal)!;
    const vented = ventedPlans(s, a, s.drivers).find((p) => p.key === goal)!;
    assert.ok("box" in sealed && "box" in vented, goal);
    assert.equal(byKind(r.state, "sealed").vb_l, Math.round(sealed.box.vb_l * 10) / 10, `${goal} sealed`);
    const v = byKind(r.state, "vented") as { vb_l: number; targetFb: number };
    assert.equal(v.targetFb, Math.round(vented.box.fb! * 10) / 10, `${goal} ported Fb`);
    const pr = byKind(r.state, "pr") as { targetFb: number };
    assert.equal(pr.targetFb, v.targetFb, `${goal} PR Fb`);
    assert.deepEqual(byKind(r.state, "bandpass"), byKind(s, "bandpass"));
    assert.ok(r.skipped.some((x) => /bandpass box is sized for its band/.test(x)));
  }
  // Deep is bigger and lower than Balanced; Compact smaller.
  const vb = (g: "compact" | "balanced" | "deep") => byKind(sizeAllForGoal(s, g).state, "vented").vb_l;
  assert.ok(vb("compact") < vb("balanced") && vb("balanced") < vb("deep"));
});

test("Size all › To a tuning: ported and PR boxes get the biggest flat box at that Fb; sealed boxes are left (#750)", () => {
  const vb = flatVolumeAt(s, 24)!;
  assert.ok(vb > 0);
  const r = sizeAllForGoal(s, { fb: 24 });
  const v = byKind(r.state, "vented") as { vb_l: number; targetFb: number };
  assert.equal(v.targetFb, 24);
  assert.equal((byKind(r.state, "pr") as { targetFb: number }).targetFb, 24);
  assert.deepEqual(byKind(r.state, "sealed"), byKind(s, "sealed"));
  assert.ok(r.skipped.some((x) => /sealed box has no tuning/.test(x)));
  // Lower tuning, bigger box.
  assert.ok(flatVolumeAt(s, 20)! > vb && vb > flatVolumeAt(s, 28)!);
});

// #774: Size all gives a PR box still holding the example PR a real one, and flags PRs too small.
const cand = (id: string, name: string, params: PrParams): QuickPr => ({ id, name, pr: params, params, cutout_mm: 300, displacement_l: 1 });
const prs: QuickPr[] = [
  cand("test/small", "Test Small-PR", { mms_g: 40, sd_cm2: 130, xmax_mm: 8, qms: 6, vas_l: 20 }),
  cand("test/big", "Test Big-PR", { mms_g: 160, sd_cm2: 480, xmax_mm: 26, qms: 6, vas_l: 150 }),
];

test("Size all › a PR box with the example PR gets the PR finder's pick for the goal's box (#774)", () => {
  const pr0 = byKind(s, "pr") as PrDesign;
  assert.ok(isExamplePr(pr0));
  const r = sizeAllForGoal(s, "balanced", prs);
  const pr = byKind(r.state, "pr") as PrDesign;
  assert.equal(pr.prId, "test/big");
  assert.equal(pr.prName, "Test Big-PR");
  assert.equal(pr.extra.length, 0);
  assert.ok(!isExamplePr(pr));
  assert.ok(r.notes.some((x) => /Test Big-PR \(the best match in the database for this box\)/.test(x)), r.notes.join(" | "));
  // Sized after the pick: the goal's tuning is reached with the new PR.
  assert.equal(pr.targetFb, (byKind(r.state, "vented") as { targetFb: number }).targetFb);
  // The sized boxes count is unchanged: the pick is a note.
  assert.equal(r.changed.length, sizeAllForDriver(s).changed.length);
});

test("Size all › a PR picked by hand is kept, with a note when it moves less air than the drivers (#774)", () => {
  const small = { ...(byKind(s, "pr") as PrDesign), prName: "Test Small-PR", prId: "test/small", params: prs[0]!.params, count: 1 };
  const st = { ...s, designs: s.designs.map((d) => (d.kind === "pr" ? small : d)) };
  assert.ok(prVdRatio(st, small)! < 1);
  const r = sizeAllForGoal(st, "balanced", prs);
  assert.equal((byKind(r.state, "pr") as PrDesign).prId, "test/small");
  assert.ok(r.notes.some((x) => /move \d+ % of the drivers' air/.test(x)), r.notes.join(" | "));
  // Without the database (offline), the example PR stays.
  assert.equal((byKind(sizeAllForGoal(s, "balanced", null).state, "pr") as PrDesign).prName, (byKind(s, "pr") as PrDesign).prName);
});
