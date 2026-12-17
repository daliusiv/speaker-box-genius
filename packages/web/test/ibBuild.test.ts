// #874 D2: an infinite baffle's Build is a mounting board — Layout's baffle size, the wall thickness, the cutouts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type IbDesign } from "../src/state.ts";
import { buildKind, builtSizeText, ibBuildOf, ibCutOf, ibPlaces } from "../src/buildKind.ts";
import { meshForState } from "../src/preview3d.ts";

function withIb(rear: IbDesign["rear"] = "space"): AppState {
  const ib = { ...(newDesign("ib", []) as IbDesign), id: "ib", rear };
  const s0 = { ...DEFAULT_STATE, designs: [ib], baffle: { ...DEFAULT_STATE.baffle, width_cm: 30, height_cm: 45 } };
  return { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ib", x_cm: 15, y_cm: 20 } : w)) } };
}

test("a mounting board the size of Layout's baffle, the driver where Layout puts it", () => {
  const s = withIb();
  assert.equal(buildKind(s).kind, "ib");
  assert.equal(builtSizeText(s), "Mounting board 30 × 45 cm");
  assert.deepEqual(ibPlaces(s)[0], { x: 15, y: 20 });
  const b = ibBuildOf(s);
  assert.deepEqual([b.frame, b.width, b.height, b.thickness], ["flat", 300, 450, s.volume.wall_mm]);
  assert.deepEqual([b.holes[0]!.x, b.holes[0]!.y], [150, 200]);
});

test("cut list: one mounting board; 3D: the board alone", () => {
  const s = withIb("open");
  const c = ibCutOf(s)!;
  assert.deepEqual(c.panels.map((p) => [p.name, p.a, p.b]), [["Mounting board", 450, 300]]);
  assert.match(c.holes[0]!.where, /150 mm from its left edge, 200 mm from the top/);
  assert.deepEqual(meshForState(s).parts.map((p) => p.id), ["ob-board"]);
});
