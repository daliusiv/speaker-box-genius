import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTabOf, isLayoutWarning } from "../src/layoutWarnings.ts";

test("layout warnings go to Views, cut-list ones stay in the Cut list (#996)", () => {
  for (const t of [
    "The passive radiators don't fit beside the driver: one on each side.",
    "No room for the passive radiators below the drivers and the chamber: on the back.",
    "The drivers don't fit on the baffle side by side: make the box taller or wider.",
    "A 351 mm driver cutout needs 381 mm across (15 mm of wood each side); the baffle is 364 mm inside: make the box 17 mm wider.",
    "The driver can't sit right at the closed end: it's drawn and cut with its centre 12 cm along the line.",
    "The port is longer than the box is tall: bend it or use a wider, shorter port.",
    "The 2 drivers don't fit on the divider (300 × 280 mm inside): make the box wider or deeper.",
    "The Mid chamber (21 × 21 cm) doesn't fit inside the cabinet.",
  ])
    assert.equal(isLayoutWarning(t), true, t);
  for (const t of [
    "The bottom miter needs a 47.0° saw tilt: past most saws' 45°.",
    "The walls are thicker than half the box: check the outside size and wall thickness.",
  ])
    assert.equal(isLayoutWarning(t), false, t);
});

test("Checks › Show in Build lands on the phone tab that shows the problem (D17)", () => {
  assert.equal(buildTabOf({ kind: "cut_list", detail: "The passive radiators don't fit on any wall: make the box bigger." }), "views");
  assert.equal(buildTabOf({ kind: "cut_list", detail: "The bottom miter needs a 47.0° saw tilt: past most saws' 45°." }), "cut");
  assert.equal(buildTabOf({ kind: "box_3d", detail: "x" }), "views");
  assert.equal(buildTabOf({ kind: "cutout_off", detail: "x" }), "cabinet");
});
