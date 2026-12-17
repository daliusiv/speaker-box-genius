// #776: Build folds a slot longer than the cabinet is deep, and every view agrees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldDisplacement } from "@sbg/engine";
import { DEFAULT_STATE, type AppState, type VentedDesign } from "../src/state.ts";
import { dimensionsFor, volumeFor } from "../src/sim.ts";
import { linkedSlotFold, slotFoldOf } from "../src/slotFold.ts";
import { boxCutSet, boxInsidePieces } from "../src/preview3d.ts";

/** The 29 Nov session's sub: 167 L, a 35.3 × 10 cm slot 114.8 cm long, the cabinet sized for it. */
function session(length_cm = 114.8): AppState {
  const designs = DEFAULT_STATE.designs.map((d) =>
    d.kind === "vented" ? ({ ...(d as VentedDesign), vb_l: 167, shape: "slot", slotWidth_cm: 35.3, slotHeight_cm: 10, length_cm, count: 1, flare_cm: 0, targetFb: 22 } as VentedDesign) : d,
  );
  const ported = designs.find((d) => d.kind === "vented")!;
  let s: AppState = { ...DEFAULT_STATE, designs };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: ported.id } : w)) } };
  return { ...s, volume: { ...dimensionsFor(s, ported, 167, "keep")!, link: ported.id } };
}
const portedOf = (s: AppState) => s.designs.find((d) => d.kind === "vented")!;

test("the session's slot folds in its cabinet; a short one or a round port doesn't", () => {
  const s = session();
  assert.equal(slotFoldOf(s, portedOf(s))?.kind, "L-top");
  assert.equal(linkedSlotFold(s)?.kind, "L-top");
  assert.equal(slotFoldOf(session(30), portedOf(session(30))), null);
  const round = { ...s, designs: s.designs.map((d) => (d.kind === "vented" ? { ...d, shape: "round" as const } : d)) };
  assert.equal(slotFoldOf(round, portedOf(round)), null);
});

test("Inside parts takes the folded slot's air and boards, not a slot with four walls", () => {
  const s = session();
  const f = slotFoldOf(s, portedOf(s))!;
  const port = volumeFor(s, portedOf(s)).deductions.find((x) => /^Slot port/.test(x.label))!;
  assert.equal(port.label, "Slot port, folded along the walls");
  assert.ok(Math.abs(port.litres - foldDisplacement(f)) < 1e-9);
});

test("3D and FreeCAD: the slot opens against the floor and its two walls are drawn", () => {
  const s = session();
  const { set, notes } = boxCutSet(s);
  const front = set.panels.find((p) => (p.holes ?? []).some((h) => h.slot))!;
  const hole = front.holes!.find((h) => h.slot)!;
  // Centre one slot height's half above the inside floor (mm, up from the outside bottom).
  assert.ok(Math.abs(hole.center[1] - (s.volume.wall_mm + 50)) < 0.5, `${hole.center[1]}`);
  const walls = boxInsidePieces(s).filter((p) => p.id.startsWith("slot-wall-"));
  assert.deepEqual(walls.map((p) => p.name), ["Slot wall 1", "Slot wall 2"]);
  assert.ok(!notes.some((n) => /drawn .* long \(straight\)/.test(n)), notes.join(" | "));
});
