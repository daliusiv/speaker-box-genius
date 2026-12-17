// #874 D6: a mid's chamber in a transmission line cabinet sits above the fold; the line itself doesn't change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";
import { addWay, newWay } from "../src/speaker.ts";
import { setChamber } from "../src/cabinet.ts";
import { foldOf, tlCabinet } from "../src/buildKind.ts";
import { foldPanelSet } from "../src/preview3d.ts";

const line = { ...(newDesign("line", []) as LineDesign), id: "tl", fold: { width_cm: 30, folds: 2 }, driverAt_cm: 20 };
function tlWithMid(vb = 15): AppState {
  const s0 = { ...DEFAULT_STATE, designs: [line], volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 230 } };
  const s = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "tl" } : w)) } };
  const r = addWay(s, "mid", newWay({ designs: [{ ...newDesign("sealed", []), vb_l: vb }] }));
  assert.ok(typeof r !== "string");
  const c = setChamber(r.state, 1, 0, "shelf");
  assert.ok(typeof c !== "string");
  return c;
}

test("the chamber holds its volume above the line, one board under it; the fold is unchanged", () => {
  const s = tlWithMid(15);
  const f = foldOf(s, line)!;
  const cab = tlCabinet(s, line)!;
  assert.equal(cab.chambers.length, 1);
  const ch = cab.chambers[0]!;
  assert.ok(Math.abs((ch.h * f.inside.width * f.inside.depth) / 1e6 - 15) < 1e-6);
  assert.equal(cab.top, ch.h + s.volume.wall_mm);
  assert.equal(cab.outside.height, f.outside.height + cab.top);
  assert.deepEqual(cab.fold.inside, f.inside);
  const front = cab.cut.panels.find((p) => p.name === "Front (baffle)")!;
  assert.ok(Math.abs(Math.max(front.a, front.b) - cab.outside.height) < 1e-6);
  assert.ok(cab.cut.panels.some((p) => /^Board under the mid chamber/.test(p.name)));
  assert.ok(cab.cut.holes.some((h) => h.name === "Mid cutout" && /into the mid chamber/.test(h.where)));
  const drv = cab.cut.holes.find((h) => h.name === "Driver cutout")!;
  assert.match(drv.where, new RegExp(`centre ${Math.round(f.driverFromTop! + cab.top)} mm`));
});

test("3D: taller box, the chamber's board, the mid's cutout on the front", () => {
  const s = tlWithMid(15);
  const cab = tlCabinet(s, line)!;
  const set = foldPanelSet(s)!;
  assert.ok(set.panels.some((p) => p.id === "tl-chamber-1"));
  const baffle = set.panels.find((p) => p.id === "baffle")!;
  assert.equal(Math.max(...baffle.profile.map((v) => v[1])), cab.outside.height);
  assert.equal(baffle.holes!.filter((h) => h.kind === "driver").length, 2);
});

test("no chamber: the cabinet is the fold", () => {
  const s0 = { ...DEFAULT_STATE, designs: [line] };
  const s = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "tl" } : w)) } };
  const cab = tlCabinet(s, line)!;
  assert.equal(cab.top, 0);
  assert.equal(cab.cut, cab.fold.cut);
});
