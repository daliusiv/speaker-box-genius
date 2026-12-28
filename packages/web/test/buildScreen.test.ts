// Build and its Checks rows: passive radiators set by their frames (#1967), an infinite baffle's board that carries its drivers (#1968), titles that end at a whole phrase (#2008), lengths typed in the shown units (#1970 line 8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardOf, boardTyped, builtSizeText, ibCutOf } from "../src/buildKind.ts";
import { buildCutOf } from "../src/buildCut.ts";
import { prFrameMm } from "../src/chamber.ts";
import { reportedIssues, titleOf } from "../src/checks.ts";
import { prShape } from "../src/driverMechanics.ts";
import { faceHolesOf } from "../src/preview3d.ts";
import { DEFAULT_STATE, newDesign, type AppState, type IbDesign, type PrDesign } from "../src/state.ts";
import { lengthBox } from "../src/units.ts";
import { ventIssues } from "../src/ventChecks.ts";

const none = new Map();

/** A 12″ driver in a box with `count` PRs of ⌀ 235 mm on the back, and `more` in a second group on the sides. */
function prBox(size: [number, number, number], count: number, wall: "front" | "back" | "sides" = "back", more = 0): AppState {
  const base = DEFAULT_STATE.designs.find((d): d is PrDesign => d.kind === "pr")!;
  const pr: PrDesign = { ...base, count, vent: { wall }, extra: more ? [{ prName: base.prName, count: more, params: base.params, vent: { wall: "sides" } } as PrDesign["extra"][number]] : [] };
  const s = { ...DEFAULT_STATE, designs: [pr] };
  return {
    ...s,
    speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) },
    volume: { ...s.volume, shape: "box", width_cm: size[0], height_cm: size[1], depth_cm: size[2], wall_mm: 18, driverCutout_mm: 282, prCutout_mm: 235, prs: more ? [{ cutout_mm: 235 }, { cutout_mm: 235 }] : undefined, link: pr.id },
  };
}
const cutOf = (s: AppState) => {
  const cut = buildCutOf(s, "box", none, none, 500);
  assert.equal(cut.kind, "cut");
  return (cut as Extract<typeof cut, { kind: "cut" }>).c;
};
const backPrs = (s: AppState) => faceHolesOf(s).filter((h) => h.kind === "pr" && h.on === "back");
const framesClear = (hs: { x_cm: number; y_cm: number; d_cm: number }[], W: number, H: number) => {
  const r = prFrameMm(hs[0]!.d_cm * 10) / 20;
  for (const [k, a] of hs.entries()) {
    assert.ok(a.x_cm - r >= 0 && a.x_cm + r <= W && a.y_cm - r >= 0 && a.y_cm + r <= H, `on the panel: ${JSON.stringify(a)}`);
    for (const b of hs.slice(k + 1)) assert.ok(Math.hypot(a.x_cm - b.x_cm, a.y_cm - b.y_cm) >= 2 * r, "frames apart");
  }
};

test("#1967: the frame counted for a PR is the one the views draw", () => {
  assert.ok(Math.abs(prFrameMm(235) - prShape(235, 18).frame) < 0.1);
});

test("#1967: two PRs on the back are apart by their frames: side by side with the room, else one above the other", () => {
  const wide = prBox([60.1, 60, 40], 2);
  assert.equal(new Set(backPrs(wide).map((h) => h.y_cm)).size, 1);
  framesClear(backPrs(wide), 60.1, 60);
  const narrow = prBox([48, 66, 45], 2);
  assert.deepEqual(backPrs(narrow).map((h) => h.x_cm), [24, 24]);
  framesClear(backPrs(narrow), 48, 66);
  for (const s of [wide, narrow]) {
    assert.deepEqual(cutOf(s).warnings.filter((w) => /passive radiator/.test(w)), []);
    // The cut list's centres are the drawing's, the back's from its left seen from behind.
    const at = cutOf(s).holes.find((h) => /^Passive/.test(h.name))!.at!;
    assert.deepEqual(at.map((p) => p.y), backPrs(s).map((h) => Math.round(h.y_cm * 10)));
  }
});

test("#1967: frames that can't clear each other are a row in Checks", () => {
  // Two cutouts fit the back's 56 cm (15 mm round each), their frames don't.
  const s = prBox([40, 56, 60], 2);
  assert.ok(cutOf(s).warnings.some((w) => /^The passive radiators' frames don't fit on the back: they/.test(w)), JSON.stringify(cutOf(s).warnings));
});

test("#1967: two groups, one on the front and one on the back: each has its own wall and places in the cut list", () => {
  const s0 = prBox([34, 62, 38], 2, "back", 1);
  const d = s0.designs[0] as PrDesign;
  const s = { ...s0, designs: [{ ...d, extra: [{ ...d.extra[0]!, vent: { wall: "front" as const } }] }], volume: { ...s0.volume, driverCutout_mm: 140 } } as AppState;
  const c = cutOf(s);
  assert.deepEqual(c.holes.filter((h) => /^Passive/.test(h.name)).map((h) => [h.group, h.wall, h.at!.length]), [[0, "back", 2], [1, "front", 1]]);
  assert.deepEqual(c.warnings, []);
  assert.deepEqual(faceHolesOf(s).filter((h) => h.kind === "pr").map((h) => [h.group, h.on]), [[0, "back"], [0, "back"], [1, "front"]]);
});

test("#1967: a pair typed near the top of the back stays on it, side by side", () => {
  const s0 = prBox([56, 90, 40], 2);
  const at = (y_cm: number) => {
    const s = { ...s0, designs: [{ ...s0.designs[0]!, vent: { wall: "back", y_cm } }] } as AppState;
    return { ys: backPrs(s).map((h) => Math.round(h.y_cm * 10) / 10), warnings: cutOf(s).warnings };
  };
  assert.deepEqual(at(15).ys, [15, 15]);
  assert.equal(at(15).warnings.length, 1, "their frames overlap there");
  assert.equal(new Set(at(40).ys).size, 2, "one above the other where that stays on the back");
  assert.deepEqual(at(40).warnings, []);
});

test("#1967: PRs with no wall that carries them: the cut list gives no centres off the panel", () => {
  const s = prBox([44.6, 50, 40], 4);
  const c = cutOf(s);
  assert.ok(c.warnings.some((w) => /fit on any wall/.test(w)));
  assert.ok(!c.warnings.some((w) => /frames don't/.test(w)), "said once");
  assert.equal(c.holes.find((h) => /^Passive/.test(h.name))!.at, undefined);
});

test("#1967: one PR moved to a side is on the left side, not on both", () => {
  // The back is taken by the first group, so the one more goes on a side.
  const s = prBox([40, 60, 45], 2, "back", 1);
  const rows = ventIssues(s).filter((i) => i.kind === "vent_moved" && /passive radiator/.test(i.title));
  assert.ok(!rows.some((i) => i.where === "on both sides"), JSON.stringify(rows));
  // Too narrow for its cutout on the front and the back.
  const moved = ventIssues(prBox([28, 60, 45], 1, "front")).find((i) => i.kind === "vent_moved")!;
  assert.equal(moved.where, "on the left side");
});

/** An infinite baffle with this cutout, its board as given (default: nobody sized it). */
function wallMounted(cutout_mm: number, baffle: Partial<AppState["baffle"]> = {}, way: { x_cm?: number; y_cm?: number } = {}): AppState {
  const ib = { ...(newDesign("ib", []) as IbDesign), id: "ib" };
  const s = { ...DEFAULT_STATE, designs: [ib], baffle: { ...DEFAULT_STATE.baffle, ...baffle }, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: cutout_mm } };
  return { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: "ib", ...way })) } };
}

test("#1968: a board nobody has sized carries a 12″ and an 18″; typed sizes and small drivers keep theirs", () => {
  for (const cutout of [282, 422]) {
    const s = wallMounted(cutout);
    const { width_cm, height_cm } = boardOf(s);
    assert.ok(width_cm * 10 > cutout + 30, `${width_cm} cm for ⌀ ${cutout}`);
    const c = ibCutOf(s)!;
    const board = c.panels[0]!;
    assert.deepEqual([board.a, board.b].sort(), [width_cm * 10, height_cm * 10].sort());
    assert.equal(builtSizeText(s), `Mounting board ${width_cm} × ${height_cm} cm`);
    // Dragging the driver doesn't size the board.
    assert.deepEqual(boardOf(wallMounted(cutout, {}, { x_cm: width_cm - 1, y_cm: 5 })), { width_cm, height_cm });
  }
  assert.deepEqual(boardOf(wallMounted(282, { width_cm: 28 })), { width_cm: 28, height_cm: 40 });
  for (const cutout of [150, 182]) assert.deepEqual(boardOf(wallMounted(cutout)), { width_cm: 25, height_cm: 40 });
  // Typed at the size nobody has set, also on the way to 25.5: as typed.
  const tall = boardOf(wallMounted(282)).height_cm;
  assert.equal(tall, 40);
  assert.deepEqual(boardOf(wallMounted(282, boardTyped(wallMounted(282), { width_cm: 25 }))), { width_cm: 25, height_cm: 40 });
});

test("#2008: a title ends at a whole phrase; the details keep the whole text", () => {
  const text = "The front chamber has to be 136 mm tall (the port needs 136 mm of front), so it holds 15.2 L, not the 1.0 L simulated: make the box narrower or shallower, or the front chamber bigger in the design.";
  assert.equal(titleOf(text), "The front chamber has to be 136 mm tall");
  const [row] = reportedIssues("cut_list", [text], "Build · Cut list");
  assert.deepEqual([row!.title, row!.detail], ["The front chamber has to be 136 mm tall", text]);
  // As before where a title fits.
  assert.equal(titleOf("The passive radiators don't fit on any wall: make the box bigger."), "The passive radiators don't fit on any wall");
  // A decimal point ends nothing.
  assert.equal(titleOf("A shelf is 12.5 L, where the mid's box is 6.0 L. More."), "A shelf is 12.5 L, where the mid's box is 6.0 L");
  assert.equal(titleOf("The driver's rear (run 2) and the front tap (run 4) must be in neighbouring runs, so the driver can sit on the divider between them: change it."), "The driver's rear and the front tap must be in neighbouring runs");
  // No phrase short enough: whole words.
  const long = titleOf("word ".repeat(30));
  assert.ok(long.length <= 80 && /word…$/.test(long), long);
});

test("#1970: a place typed in inches is stored in cm, and shows as typed", () => {
  const inch = lengthBox("imperial");
  assert.equal(inch.unit, "in");
  for (const typed of [0, 4.72, 10.12, 33.33]) assert.equal(inch.of(inch.cm(typed)), typed);
  assert.equal(inch.of(12), 4.72);
  const cm = lengthBox("metric");
  assert.deepEqual([cm.unit, cm.of(12.34), cm.cm(12.34)], ["cm", 12.34, 12.34]);
});
