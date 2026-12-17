import { test } from "node:test";
import assert from "node:assert/strict";
import { cutList } from "@sbg/engine";
import { cutoutCells, panelOfHole } from "../src/cutoutCells.ts";

const mm = { len: (x: number) => String(Math.round(x)), unit: " mm" };

test("Cutouts column: each hole on its part, with where to mark it (#997)", () => {
  const c = cutList({ width: 371, height: 464, depth: 417, wall: 18, drivers: { count: 1, cutout: 230, at: [{ x: 185, y: 153 }] }, prs: { count: 2, cutout: 230 } });
  const { cells, loose } = cutoutCells(c, mm);
  assert.equal(loose.length, 0);
  const at = (name: string) => cells[c.panels.findIndex((p) => p.name === name)]!;
  assert.deepEqual(at("Front (baffle)").map((e) => [e.text, e.where]), [["⌀230 driver", "centre 153 mm from the top"]]);
  // The PRs don't fit beside the driver in this box: one on each side, joined into one entry.
  const sides = at("Sides");
  assert.equal(sides.length, 1);
  assert.match(sides[0]!.text, /^⌀230 PR, one per side$/);
  assert.match(sides[0]!.where!, /^centre \d+ mm from the top, \d+ mm from the front$/);
  assert.deepEqual(at("Back"), []);
});

test("Cutouts column: other ways, chambers, unknown sizes, dividers, mouths and boards find their part", () => {
  const panels = [{ name: "Front (baffle)" }, { name: "Back" }, { name: "Sides" }, { name: "Divider 1 (from the top)" }, { name: "Divider 2 (from the bottom)" }, { name: "Mounting board" }];
  const hole = (where: string, extra = {}) => ({ name: "X cutout", qty: 1, diameter: 100, where, ...extra });
  assert.equal(panelOfHole(hole("Front, into the Mid chamber"), panels), 0);
  assert.equal(panelOfHole(hole("Back, at the bottom"), panels), 1);
  assert.equal(panelOfHole(hole("Left side", { wall: "left" }), panels), 2);
  assert.equal(panelOfHole(hole("Divider 2, centre 300 mm from the top of the box"), panels), 4);
  assert.equal(panelOfHole(hole("Board, centre 125 mm from its left edge, 153 mm from the top"), panels), 5);
  assert.equal(panelOfHole(hole("Motor board, centred"), panels), -1);
  const { cells } = cutoutCells(
    {
      panels: panels.map((p) => ({ ...p, qty: 1, a: 1, b: 1 })),
      holes: [
        { name: "Mid cutout", qty: 1, diameter: 124, where: "Front, into the mid chamber", at: [{ x: 195, y: 191 }] },
        { name: "Tweeter cutout", qty: 1, diameter: 0, where: "Front", at: [{ x: 195, y: 43 }] },
        { name: "Mouth opening", qty: 1, width: 300, height: 44, where: "Back, at the bottom" },
        { name: "Woofer cutout", qty: 1, diameter: 230, where: "Board, centre 125 mm from its left edge, 153 mm from the top", wall: "front", at: [{ x: 125, y: 153 }] },
      ],
    },
    mm,
  );
  assert.deepEqual(cells[0]!.map((e) => [e.text, e.where]), [
    ["⌀124 mid", "into the mid chamber · centre 191 mm from the top"],
    ["⌀ ? tweeter · type it from the datasheet", "centre 43 mm from the top"],
  ]);
  assert.deepEqual(cells[1]!.map((e) => [e.text, e.where]), [["300 × 44 mm mouth", "at the bottom"]]);
  assert.deepEqual(cells[5]!.map((e) => [e.text, e.where]), [["⌀230 woofer", "centre 125 mm from its left edge, 153 mm from the top"]]);
});
