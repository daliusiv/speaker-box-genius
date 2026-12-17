// #775: PRs that fit neither beside the driver nor on the back go on the sides, in every view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutList } from "@sbg/engine";
import { DEFAULT_STATE, decodeState, encodeState, type AppState, type PrDesign } from "../src/state.ts";
import { askedWallOf, ventDistanceOf } from "../src/sim.ts";
import { boxCutOf, boxCutSet, sideHolesOf } from "../src/preview3d.ts";
import { freecadFor } from "../src/freecadExport.ts";

/** The 29 Nov session's PR box: 54 × 67 × 60 cm outside, 18 mm walls, a 15" driver and two RSS390-PR. */
function session(ventAt?: "back" | "side"): AppState {
  const designs = DEFAULT_STATE.designs.map((d) =>
    d.kind === "pr" ? ({ ...(d as PrDesign), vb_l: 167, count: 2, extra: [], params: { ...(d as PrDesign).params, sd_cm2: 829.6 }, ...(ventAt ? { vent: { wall: ventAt === "side" ? ("sides" as const) : ("back" as const) } } : {}) } as PrDesign) : d,
  );
  const pr = designs.find((d) => d.kind === "pr")!;
  let s: AppState = { ...DEFAULT_STATE, designs };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 53.6, height_cm: 67.1, depth_cm: 60.3, wall_mm: 18, driverCutout_mm: 356, prCutout_mm: 355.8, link: pr.id } };
}
const prOf = (s: AppState) => s.designs.find((d) => d.kind === "pr") as PrDesign;

test("3D: one PR cut in each side, nothing drawn overlapping", () => {
  const s = session();
  const { set, notes, decided } = boxCutSet(s);
  const left = set.panels.find((p) => p.id === "side-left")!.holes ?? [];
  const right = set.panels.find((p) => p.id === "side-right")!.holes ?? [];
  assert.deepEqual([left.length, right.length], [1, 1]);
  assert.equal(left[0]!.kind, "pr");
  assert.deepEqual(left[0]!.normal, [0, 0, -1]);
  assert.ok(!notes.some((n) => /overlapping/.test(n)), notes.join(" | "));
  // What the cut list decided is said, but isn't a problem: a note, not a Checks issue (#900).
  assert.ok(decided.includes("The passive radiators don't fit beside the driver: one on each side."), decided.join(" | "));
  assert.ok(!notes.some((n) => /fit beside the driver/.test(n)), notes.join(" | "));
  assert.equal((set.panels.find((p) => p.id === "back")!.holes ?? []).length, 0);
});

test("Side view and FreeCAD show the same holes", () => {
  const s = session();
  const holes = sideHolesOf(s);
  assert.equal(holes.length, 1);
  assert.ok(Math.abs(holes[0]!.x_cm - (1.8 + 56.7 / 2)) < 0.1 && Math.abs(holes[0]!.y_cm - (1.8 + 63.5 / 2)) < 0.1, JSON.stringify(holes));
  const cut = boxCutOf(s)!;
  const m = freecadFor(s.volume, cut, "PR box", null, []);
  assert.equal(typeof m, "object");
  const text = (m as { text: string }).text;
  // The driver on the front and a PR in each side.
  assert.equal(text.split("Part.makeCylinder(").length - 1, 3);
  assert.ok(!/not cut in the model/.test(text), "nothing left out");
});

test("Both sides: asked for, simulated from where Build cuts them (#1065), kept in a link", () => {
  const s = session("side");
  assert.equal(askedWallOf(prOf(s)), "sides");
  // On axis: round the front edge to their centre, 22.5 cm from the front as the cut list has it (sideHolesOf).
  const fromFront = sideHolesOf(s)[0]!.x_cm;
  assert.ok(Math.abs(ventDistanceOf(prOf(s), s.volume, s) - fromFront) < 0.06, `${ventDistanceOf(prOf(s), s.volume, s)} vs ${fromFront}`);
  // With the volume alone (a box that isn't built): the asked wall's estimate, as before.
  assert.equal(ventDistanceOf(prOf(s), s.volume), 60.3 / 2);
  assert.equal(ventDistanceOf(prOf(session("back")), s.volume), 60.3);
  const back = decodeState(encodeState(s))!;
  assert.deepEqual((back.designs.find((d) => d.kind === "pr") as PrDesign).vent, { wall: "sides" });
  // A big enough front still honours the sides when asked.
  const c = cutList({ width: 600, height: 1400, depth: 600, wall: 18, drivers: { count: 1, cutout: 356 }, prs: { count: 2, cutout: 356, on: askedWallOf(prOf(s)) } });
  assert.deepEqual(c.holes.filter((h) => /Passive/.test(h.name)).map((h) => h.wall), ["left", "right"]);
});

// #901: the box card's Position line comes from the same cut list.
test("ventMoveOf: the session's PRs move to the sides; asking for the sides clears it; a shared cabinet says nothing", async () => {
  const { ventMoveOf } = await import("../src/preview3d.ts");
  assert.deepEqual(ventMoveOf(session()), { to: "side", from: "beside the driver", where: "one on each side", count: 2 });
  assert.equal(ventMoveOf(session("side")), null);
  const s = session();
  assert.equal(ventMoveOf({ ...s, volume: { ...s.volume, shape: "cylinder" } as AppState["volume"] }), null);
});
