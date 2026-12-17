// #776: a slot longer than the box is deep folds along the floor, the back and the top.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxInsidePanels, cutList, foldDisplacement, slotFold, type SlotFold } from "../src/index.ts";

// The 29 Nov usability session's cabinet: outside 570 × 713 × 642 mm, 18 mm walls.
const inside = { width: 534, height: 677, depth: 606 };
const slot = { width: 353, height: 100 };
const T = 18;
const D = inside.depth, H = inside.height, h = slot.height;

/** The slot's centre line from the fold's boards: back along the floor, up the back, forward under the top. */
function centreLine(f: SlotFold): number {
  const [shelf, riser, top] = f.boards;
  if (f.kind === "straight") return shelf!.length;
  const leg1 = D - h / 2;
  if (f.kind === "L") return leg1 + (riser!.v1 - h / 2);
  if (f.kind === "L-top") return leg1 + (H - h) + h / 2 + T;
  return leg1 + (H - h) + (D - h / 2 - top!.u0);
}

test("straight, L, L-top and U at their limits; past a U nothing fits", () => {
  assert.equal(slotFold(inside, slot, D - h, T)!.kind, "straight");
  assert.equal(slotFold(inside, slot, D - h + 1, T)!.kind, "L");
  assert.equal(slotFold(inside, slot, D + H - 2 * h, T)!.kind, "L");
  assert.equal(slotFold(inside, slot, D + H - 2 * h + 1, T)!.kind, "L-top");
  assert.equal(slotFold(inside, slot, D + H - h + T, T)!.kind, "U");
  assert.equal(slotFold(inside, slot, 2 * D + H - 3 * h, T)!.kind, "U");
  assert.equal(slotFold(inside, slot, 2 * D + H - 3 * h + 1, T), null);
});

test("the boards give the centre line asked for (L-top: at most one slot height longer)", () => {
  for (const L of [400, 700, 900, 1083, 1100, 1148, 1190, 1300, 1500, 1589]) {
    const f = slotFold(inside, slot, L, T)!;
    assert.ok(f, `${L}`);
    assert.ok(Math.abs(centreLine(f) - f.path) < 0.5, `${L} ${f.kind}: boards ${centreLine(f)} vs path ${f.path}`);
    if (f.kind === "L-top") assert.ok(f.path >= L && f.path - L <= h + T, `${L}: ${f.path}`);
    else assert.ok(Math.abs(f.path - L) < 0.5, `${L} ${f.kind}`);
    for (const b of f.boards) assert.ok(b.length >= 0 && b.u1 >= b.u0 && b.v1 > b.v0, `${L} ${b.name}`);
  }
});

test("the session's slot (1148 mm) folds along the floor and up the back, opening under the top", () => {
  const f = slotFold(inside, slot, 1148, T)!;
  assert.equal(f.kind, "L-top");
  assert.deepEqual(f.boards.map((b) => Math.round(b.length)), [D - h - T, H - 2 * h]);
  // Room left: the open end turns forward under the top, one slot height below it.
  assert.equal(f.boards[1]!.v1, H - h);
});

test("air and boards: the slot's own air plus one board per leg, not four walls", () => {
  const f = slotFold(inside, slot, 1300, T)!;
  const boards = f.boards.reduce((s, b) => s + b.length, 0);
  assert.ok(Math.abs(f.air_l - (353 * 100 * 1300) / 1e6) < 1e-9);
  assert.ok(Math.abs(f.boards_l - (boards * 353 * T) / 1e6) < 1e-9);
  assert.equal(foldDisplacement(f), f.air_l + f.boards_l);
});

test("a slot wider than the box, or too tall for three legs, doesn't fold", () => {
  assert.equal(slotFold(inside, { width: 600, height: 100 }, 1000, T), null);
  assert.equal(slotFold({ width: 534, height: 300, depth: 606 }, slot, 1000, T), null);
});

test("cut list: the fold's boards replace the one straight wall, no 'longer than any inside dimension' warning", () => {
  const c = cutList({ width: 570, height: 713, depth: 642, wall: T, ports: { count: 1, length: 1148, slot } });
  assert.equal(c.fold?.kind, "L-top");
  assert.ok(!c.panels.some((p) => p.name === "Slot port wall"));
  assert.deepEqual(c.panels.filter((p) => /^Slot wall/.test(p.name)).map((p) => [p.name, Math.round(p.a), Math.round(p.b)]), [["Slot wall 1", 488, 353], ["Slot wall 2", 477, 353]]);
  assert.equal(c.warnings.filter((w) => /slot/i.test(w)).length, 0);
  assert.equal(c.holes.find((x) => x.name === "Slot port opening")!.where, "Front, against the floor");
  // Two slots, and a wedge's sloped walls: as before (one straight wall each, and the warning).
  const two = cutList({ width: 570, height: 713, depth: 642, wall: T, ports: { count: 2, length: 1148, slot } });
  assert.equal(two.fold, undefined);
  assert.ok(two.panels.some((p) => p.name === "Slot port wall"));
  assert.ok(two.warnings.some((w) => /longer than any inside dimension/.test(w)));
});

test("3D: the fold's boards sit on the floor and against the back, behind a slot on the baffle", () => {
  const box = { width: 570, height: 713, depth: 642, wall: T };
  const f = slotFold(inside, slot, 1300, T)!;
  const { panels, notes } = boxInsidePanels(box, [{ y: T + h / 2, z: 285, width: 353, height: 100, length: 1300, fold: f }]);
  assert.equal(panels.length, 3);
  assert.equal(notes.length, 0);
  const ys = panels.map((p) => p.profile.map((q) => q[1]));
  const xs = panels.map((p) => p.profile.map((q) => q[0]));
  // Shelf: h above the floor, from the baffle's inner face back.
  assert.equal(Math.min(...ys[0]!), T + h);
  assert.equal(Math.max(...xs[0]!), 642 - T);
  // Riser: h in front of the back's inner face.
  assert.equal(Math.min(...xs[1]!), T + h);
  // Top board: h under the top.
  assert.equal(Math.max(...ys[2]!), 713 - T - h);
});
