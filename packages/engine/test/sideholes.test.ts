// #775: PRs and ports that fit neither beside the driver nor on the back go on the sides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBoxCutPanels, cutList, sideFace, wedgeCutList } from "../src/index.ts";

// The 29 Nov usability session's PR box: outside 536 × 671 × 603 mm, 18 mm walls, one 15" driver, two RSS390-PR.
const BOX = { width: 536, height: 671, depth: 603, wall: 18 };
const T = 18;
const inside = { width: 500, height: 635, depth: 567 };
const prs = (c: ReturnType<typeof cutList>) => c.holes.filter((h) => h.name.startsWith("Passive"));

test("the session's box: one PR on each side, centred, with a note and no warning", () => {
  const c = cutList({ ...BOX, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 355.8 } });
  const p = prs(c);
  assert.deepEqual(p.map((h) => [h.where, h.wall, h.qty]), [["Left side", "left", 1], ["Right side", "right", 1]]);
  // Centred on the side's inside face: mm from the outside front and top.
  for (const h of p) assert.deepEqual(h.at, [{ x: Math.round(T + inside.depth / 2), y: Math.round(T + inside.height / 2) }]);
  assert.ok(!c.warnings.some((w) => /don't fit/.test(w)), c.warnings.join(" | "));
  assert.ok(c.notes.includes("The passive radiators don't fit beside the driver: one on each side."), c.notes.join(" | "));
});

test("front first, then the back, then the sides; the wall asked for comes first", () => {
  const big = { ...BOX, height: 1300 };
  assert.equal(prs(cutList({ ...big, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 356 } }))[0]!.wall, "front");
  const back = cutList({ ...BOX, height: 900, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 356 } });
  assert.deepEqual(prs(back).map((h) => [h.where, h.qty]), [["Back", 2]]);
  assert.ok(back.notes.includes("The passive radiators don't fit beside the driver: on the back."));
  const asked = cutList({ ...big, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 356, on: "back" } });
  assert.equal(prs(asked)[0]!.wall, "back");
  assert.deepEqual(asked.notes, []);
  const sides = cutList({ ...big, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 356, on: "sides" } });
  assert.deepEqual(prs(sides).map((h) => h.wall), ["left", "right"]);
  assert.deepEqual(sides.notes.filter((n) => /passive/.test(n)), []);
});

test("three PRs split 2 + 1 over the sides", () => {
  const c = cutList({ ...BOX, height: 1100, depth: 560, drivers: { count: 1, cutout: 356 }, prs: { count: 3, cutout: 356 } });
  assert.deepEqual(prs(c).map((h) => [h.wall, h.qty, h.at!.length]), [["left", 2, 2], ["right", 1, 1]]);
  assert.ok(c.notes.includes("The passive radiators don't fit beside the driver: 2 on the left side, 1 on the right."), c.notes.join(" | "));
  // Two in a line on the left, top first, apart.
  const [a, b] = prs(c)[0]!.at!;
  assert.ok(a!.y < b!.y && b!.y - a!.y >= 356);
});

test("nothing fits: front, drawn overlapping, with a warning", () => {
  const c = cutList({ width: 300, height: 300, depth: 300, wall: 18, drivers: { count: 1, cutout: 250 }, prs: { count: 2, cutout: 250 } });
  assert.equal(prs(c)[0]!.wall, "front");
  assert.ok(c.warnings.includes("The passive radiators don't fit on any wall: make the box bigger."), c.warnings.join(" | "));
});

test("a folded slot keeps the side's cutouts off its floor run, riser and top run", () => {
  const fold = { kind: "U" } as Parameters<typeof sideFace>[2];
  assert.deepEqual(sideFace(inside, T, fold, 100), { u0: 0, u1: inside.depth - 118, v0: 118, v1: inside.height - 118 });
  assert.deepEqual(sideFace(inside, T), { u0: 0, u1: inside.depth, v0: 0, v1: inside.height });
  // A slot opening never goes to a side; a round port only when its tube fits across.
  const slot = cutList({ ...BOX, width: 300, ports: { count: 3, length: 200, slot: { width: 200, height: 200 } } });
  assert.ok(!slot.holes.some((h) => /side/.test(h.where)));
});

test("a wedge keeps its holes off the sides; a side hole is cut in the side panel", () => {
  const w = wedgeCutList({ width: 536, height: 671, topDepth: 400, bottomDepth: 603, wall: 18, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 355.8 } } as Parameters<typeof wedgeCutList>[0]);
  assert.ok(!w.holes.some((h) => /side/.test(h.where)));
  const set = buildBoxCutPanels({ ...BOX, holes: [{ kind: "pr", diameter: 356, on: "right", x: 300, y: 335 }] });
  const hole = set.panels.find((p) => p.id === "side-right")!.holes![0]!;
  assert.deepEqual([hole.center, hole.normal], [[300, 335, 536], [0, 0, 1]]);
});

// #901: the same placement, as data, for the box card's Position line.
test("moved: what the cut list put on another wall, and none once that wall is asked for or the holes fit", () => {
  const box = { width: 536, height: 671, depth: 603, wall: 18, drivers: { count: 1, cutout: 356 } };
  const c = cutList({ ...box, prs: { count: 2, cutout: 355.8 } });
  assert.deepEqual(c.moved, [{ what: "prs", asked: "front", placed: "sides", count: 2, from: "beside the driver", to: "one on each side" }]);
  assert.equal(cutList({ ...box, prs: { count: 2, cutout: 355.8, on: "sides" } }).moved, undefined);
  // Fit boundary on the front: driver + one PR in a line along the inside height, 15 mm margins.
  const fits = (h: number) => cutList({ ...box, height: h, prs: { count: 1, cutout: 200 } }).moved === undefined;
  const need = 356 + 200 + 3 * 15 + 2 * 18;
  assert.equal(fits(need), true);
  assert.equal(fits(need - 1), false);
});
