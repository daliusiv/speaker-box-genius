// #874: an open baffle as built — the board, the frame's side walls, the cutouts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { obBoardAt, obCutList, obPanels, panelSetMesh, type ObBuild } from "../src/index.ts";

const ob = (frame: ObBuild["frame"]): ObBuild => ({ frame, width: 450, height: 1000, depth: 300, thickness: 18, holes: [{ name: "Woofer", diameter: 235, x: 225, y: 600 }] });

test("flat: one board, its own thickness deep, the cutout on its front face", () => {
  const set = obPanels(ob("flat"));
  assert.equal(set.panels.length, 1);
  const b = set.panels[0]!;
  assert.deepEqual([b.z0, b.z1], [0, 450]);
  assert.deepEqual(b.blank, { a: 1000, b: 450 });
  assert.deepEqual(b.holes![0]!.center, [18, 400, 225]);
  assert.equal(obBoardAt(ob("flat")).depth, 18);
});

test("U: board at the front between two side walls; H: board mid-way", () => {
  const u = obPanels(ob("u"));
  assert.deepEqual(u.panels.map((p) => p.id), ["ob-board", "ob-side-left", "ob-side-right"]);
  assert.deepEqual([u.panels[0]!.z0, u.panels[0]!.z1], [18, 432]);
  assert.deepEqual(obBoardAt(ob("u")), { x0: 282, x1: 300, depth: 300 });
  assert.deepEqual(obBoardAt(ob("h")), { x0: 141, x1: 159, depth: 300 });
  assert.deepEqual(u.panels[1]!.blank, { a: 1000, b: 300 });
  assert.ok(panelSetMesh(u).parts.length >= 3);
});

test("cut list: board between the walls, two walls, the cutout from the board's own edge; off the board is a warning", () => {
  const c = obCutList(ob("h"));
  assert.deepEqual(c.panels.map((p) => [p.name, p.qty, p.a, p.b]), [["Board (between the side walls)", 1, 1000, 414], ["Side walls", 2, 1000, 300]]);
  assert.match(c.holes[0]!.where, /207 mm from its left edge, 600 mm from the top/);
  assert.equal(c.warnings.length, 0);
  const off = obCutList({ ...ob("flat"), holes: [{ name: "Woofer", diameter: 235, x: 60, y: 600 }] });
  assert.match(off.warnings[0]!, /runs off the board/);
  assert.throws(() => obPanels({ ...ob("u"), width: 30 }), RangeError);
});
