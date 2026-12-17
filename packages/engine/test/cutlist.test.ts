import { test } from "node:test";
import assert from "node:assert/strict";
import { boxInsidePanels, cutList, layoutSheets, piecesOf } from "../src/cutlist.ts";
import { grossVolume } from "../src/volume.ts";

const BOX = { width: 400, height: 500, depth: 450, wall: 18 };

test("panels rebuild the outside size and the inside volume exactly", () => {
  const c = cutList(BOX);
  const byName = Object.fromEntries(c.panels.map((p) => [p.name, p]));
  assert.deepEqual([byName["Front (baffle)"]!.a, byName["Front (baffle)"]!.b], [500, 400]);
  assert.deepEqual([byName["Top and bottom"]!.a, byName["Top and bottom"]!.b], [414, 400]);
  assert.deepEqual([byName["Sides"]!.a, byName["Sides"]!.b], [464, 414]);
  assert.deepEqual(c.inside, { width: 364, height: 464, depth: 414 });
  // Inside volume from the cut list equals the calculator's gross volume.
  const litres = (c.inside.width * c.inside.height * c.inside.depth) / 1e6;
  assert.ok(Math.abs(litres - grossVolume({ kind: "box", width_cm: 40, height_cm: 50, depth_cm: 45 }, 18)) < 1e-9);
  // Wood: 2 × (W·H) + 2 × (W·Di) + 2 × (Hi·Di)
  assert.ok(Math.abs(c.area_m2 - (2 * 0.4 * 0.5 + 2 * 0.4 * 0.414 + 2 * 0.464 * 0.414)) < 1e-9);
});

test("a driver that fits stays quiet; one that doesn't is flagged", () => {
  assert.deepEqual(cutList({ ...BOX, drivers: { count: 1, cutout: 282 } }).warnings, []);
  const w = cutList({ ...BOX, drivers: { count: 1, cutout: 380 } }).warnings;
  // Both numbers and the difference (#1106): 380 + 2 × 15 = 410 mm across, 400 − 2 × 18 = 364 mm inside.
  assert.ok(w.includes("A 380 mm driver cutout needs 410 mm across (15 mm of wood each side); the baffle is 364 mm inside: make the box 46 mm wider."), w.join(" | "));
});

test("PRs that don't fit on the baffle or the back move to the sides", () => {
  const c = cutList({ ...BOX, drivers: { count: 1, cutout: 282 }, prs: { count: 2, cutout: 282 } });
  const prs = c.holes.filter((h) => h.name.startsWith("Passive"));
  assert.deepEqual(prs.map((h) => [h.where, h.qty]), [["Left side", 1], ["Right side", 1]]);
  const one = cutList({ ...BOX, height: 800, drivers: { count: 1, cutout: 230 }, prs: { count: 1, cutout: 230 } });
  assert.equal(one.holes.find((h) => h.name.startsWith("Passive"))!.where, "Front");
});

test("a port longer than the box is deep is flagged", () => {
  assert.ok(cutList({ ...BOX, ports: { count: 1, length: 500, holeDiameter: 106 } }).warnings.some((x) => /port/.test(x)));
  assert.deepEqual(cutList({ ...BOX, ports: { count: 1, length: 250, holeDiameter: 106 } }).warnings, []);
});

test("sheet layout: every piece placed once, inside the sheet, without overlaps", () => {
  const c = cutList({ width: 400, height: 900, depth: 450, wall: 18 });
  const pieces = piecesOf(c);
  const l = layoutSheets(pieces, 2440, 1220, 3);
  assert.equal(l.tooBig.length, 0);
  assert.equal(l.sheets.flat().length, pieces.length);
  for (const s of l.sheets) {
    for (const p of s) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= 2440 && p.y + p.h <= 1220, p.name);
    for (let i = 0; i < s.length; i++)
      for (let j = i + 1; j < s.length; j++) {
        const a = s[i]!, b = s[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.ok(!overlap, `${a.name} overlaps ${b.name}`);
      }
  }
  assert.equal(l.sheets.length, 1);
  assert.deepEqual(layoutSheets([{ name: "huge", a: 3000, b: 100 }], 2440, 1220, 3).tooBig, ["huge"]);
});

test("inside pieces: the slot port wall lines up with its opening", () => {
  const box = { width: 600, height: 400, depth: 450, wall: 18 };
  const c = cutList({ ...box, ports: { count: 1, length: 300, slot: { width: 200, height: 50 } } });
  const { panels, notes } = boxInsidePanels(box, [{ y: 60, z: 300, width: 200, height: 50, length: 300 }]);
  const wall = panels.find((p) => p.name === "Slot port wall")!;
  const cutWall = c.panels.find((p) => p.name === "Slot port wall")!;
  assert.deepEqual(wall.blank, { a: cutWall.a, b: cutWall.b });
  // Low slot: the wall sits on its top edge (60 + 25), from the front's inside face back 300 mm, as wide as the slot.
  const ys = wall.profile.map((q) => q[1]), xs = wall.profile.map((q) => q[0]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [85, 103]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [132, 432]);
  assert.deepEqual([wall.z0, wall.z1], [200, 400]);
  assert.ok(wall.inside);
  assert.deepEqual(notes, []);
  // Nothing else inside a plain box: the slot wall is the only piece.
  assert.equal(panels.length, 1);
});

test("inside pieces: a slot longer than the inside depth is drawn straight to the back, with a note", () => {
  const { panels, notes } = boxInsidePanels({ width: 400, height: 400, depth: 300, wall: 18 }, [{ y: 300, z: 200, width: 150, height: 40, length: 600 }]);
  const wall = panels.find((p) => p.name === "Slot port wall")!;
  const xs = wall.profile.map((q) => q[0]);
  assert.ok(Math.min(...xs) >= 18 && Math.max(...xs) === 282);
  // High slot: the wall is under it.
  assert.equal(Math.max(...wall.profile.map((q) => q[1])), 280);
  assert.match(notes[0]!, /drawn 244 mm long .* 600 mm/);
});

// #1065: PRs and ports on any wall, at a typed centre.
test("a port row asked for a side, the top or the bottom goes there, centred on a typed point and kept on the face", () => {
  const base = { width: 400, height: 500, depth: 450, wall: 18, drivers: { count: 1, cutout: 230 } };
  const port = { count: 1, length: 215, holeDiameter: 121 };
  const left = cutList({ ...base, ports: { ...port, on: "left", at: { x: 100, y: 400 } } });
  const h = left.holes.find((x) => /Port/.test(x.name))!;
  assert.equal(h.wall, "left");
  assert.equal(h.where, "Left side");
  assert.deepEqual(h.at, [{ x: 100, y: 400 }]);
  const top = cutList({ ...base, ports: { ...port, on: "top" } });
  assert.deepEqual(top.holes.find((x) => /Port/.test(x.name))!.at, [{ x: 200, y: 225 }]);
  // A centre too close to an edge is moved in until the hole (with its margin) is on the face.
  const edge = cutList({ ...base, ports: { ...port, on: "bottom", at: { x: 5, y: 5 } } });
  const at = edge.holes.find((x) => /Port/.test(x.name))!.at![0]!;
  assert.ok(at.x >= 18 + 121 / 2 + 15 - 1 && at.y >= 18 + 121 / 2 + 15 - 1, JSON.stringify(at));
  // A slot goes on the front or the back only; a tube longer than the inside width can't go in a side.
  const slot = cutList({ ...base, ports: { count: 1, length: 200, slot: { width: 150, height: 30 }, on: "left" } });
  assert.equal(slot.holes.find((x) => /Slot/.test(x.name))!.wall, "front");
  // A tube longer than the inside width stays on the side asked for, with a warning (D14).
  const long = cutList({ ...base, ports: { ...port, length: 380, on: "left" } });
  assert.equal(long.holes.find((x) => /Port/.test(x.name))!.wall, "left");
  assert.ok(long.warnings.some((w) => /longer than the 364 mm inside width behind the left side/.test(w)), long.warnings.join(" | "));
});

test("each PR group goes on its own wall (#994)", () => {
  const c = cutList({ width: 400, height: 500, depth: 450, wall: 18, drivers: { count: 1, cutout: 230 }, prs: { count: 3, cutout: 200, groups: [{ count: 2, cutout: 200, on: "sides" }, { count: 1, cutout: 150, on: "back" }] } });
  const prs = c.holes.filter((h) => /Passive/.test(h.name));
  assert.deepEqual(prs.map((h) => [h.group, h.wall]).sort(), [[0, "left"], [0, "right"], [1, "back"]]);
  assert.equal(c.moved, undefined);
});
