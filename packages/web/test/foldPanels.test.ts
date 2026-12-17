// #874/#876: a folded line's 3D is the fold as built — its outside, the dividers inside, the driver and mouth openings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";
import { foldOf } from "../src/buildKind.ts";
import { foldPanelSet, meshForState } from "../src/preview3d.ts";

function tl(patch: Partial<LineDesign> = {}): { s: AppState; d: LineDesign } {
  const d = { ...(newDesign("line", []) as LineDesign), id: "tl", fold: { width_cm: 30, folds: 2 }, driverAt_cm: 20, ...patch };
  const s0 = { ...DEFAULT_STATE, designs: [d] };
  const s = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "tl" } : w)) } };
  return { s, d };
}

test("the fold's box, its dividers inside, the driver where the line puts it and the mouth on the back", () => {
  const { s, d } = tl();
  const f = foldOf(s, d)!;
  const set = foldPanelSet(s)!;
  const baffle = set.panels.find((p) => p.id === "baffle")!;
  const xs = baffle.profile.map((v) => v[0]), ys = set.outer.map((v) => v[1]);
  assert.equal(Math.max(...xs), f.outside.depth);
  assert.equal(Math.max(...ys), f.outside.height);
  const dividers = set.panels.filter((p) => p.id.startsWith("fold-divider-"));
  assert.equal(dividers.length, f.runs.length - 1);
  for (const p of dividers) for (const [x, y] of p.profile) assert.ok(x >= 0 && x <= f.outside.depth && y >= 0 && y <= f.outside.height, `${p.id} inside the box`);
  const drv = baffle.holes!.find((h) => h.kind === "driver")!;
  assert.ok(Math.abs(f.outside.height - drv.center[1] - f.driverFromTop!) < 1e-6);
  const mouth = set.panels.find((p) => p.id === "back")!.holes!.find((h) => h.slot)!;
  assert.ok(Math.abs(mouth.slot!.height - f.mouth.height) < 1e-6);
});

test("3D shows the fold, not the calculator's box; a box is unchanged", () => {
  const { s } = tl();
  const m = meshForState(s);
  assert.ok(m.parts.some((p) => p.id.startsWith("fold-divider-")));
  assert.equal(foldPanelSet(DEFAULT_STATE), null);
  assert.ok(!meshForState(DEFAULT_STATE).parts.some((p) => p.id.startsWith("fold-divider-")));
});
