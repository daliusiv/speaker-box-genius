// #874: an open baffle's Build follows the open baffle itself (D3, D4): board, frame, the woofer at its own place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type ObDesign } from "../src/state.ts";
import { buildKind, builtSizeText, obBuildOf, obCutOf, obPlaces } from "../src/buildKind.ts";
import { meshForState } from "../src/preview3d.ts";

function withOb(patch: Partial<ObDesign> = {}): { s: AppState; ob: ObDesign } {
  const ob = { ...(newDesign("ob", []) as ObDesign), id: "ob", ...patch };
  const s0 = { ...DEFAULT_STATE, designs: [ob] };
  return { s: { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ob" } : w)) } }, ob };
}

test("Build builds the open baffle: its own size, the woofer at the open baffle's place", () => {
  const { s, ob } = withOb({ frame: "h", w_cm: 45, h_cm: 100, depth_cm: 30, x_cm: 20, y_cm: 35 });
  assert.equal(buildKind(s).kind, "ob");
  assert.equal(builtSizeText(s), "H-frame 45 × 100 × 30 cm");
  assert.deepEqual(obPlaces(s, ob)[0], { x: 20, y: 65 });
  const b = obBuildOf(s, ob);
  assert.deepEqual([b.width, b.height, b.depth, b.frame], [450, 1000, 300, "h"]);
  assert.deepEqual([b.holes[0]!.x, b.holes[0]!.y], [200, 650]);
  assert.equal(builtSizeText(withOb({ frame: "flat", w_cm: 60, h_cm: 90 }).s), "Board 60 × 90 cm");
});

test("cut list and 3D come from the board, not the calculator's box", () => {
  const { s } = withOb({ frame: "u", w_cm: 45, h_cm: 100, depth_cm: 25, t_cm: 1.8 });
  const c = obCutOf(s)!;
  assert.deepEqual(c.panels.map((p) => p.name), ["Board (between the side walls)", "Side walls"]);
  const ids = meshForState(s).parts.map((p) => p.id);
  assert.ok(ids.includes("ob-board") && ids.includes("ob-side-left") && !ids.includes("baffle"), ids.join(","));
  assert.equal(obCutOf(DEFAULT_STATE), null);
});
