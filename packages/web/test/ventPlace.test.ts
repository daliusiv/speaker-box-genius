// #1065: the simulation's distance from the cone comes from where Build cuts the port or PRs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState, type PrDesign, type VentedDesign } from "../src/state.ts";
import { apartPath, onAxisPath, positionChoiceOf, positionPatch, ventDistancesOf, placedVentsOf } from "../src/ventPlace.ts";
import { enclosureOf, enclosureOptsOf } from "../src/sim.ts";

const box = { W: 400, H: 500, D: 450 };
const cone = { x: 200, y: 153 };

test("on axis: the front is 0; a side, the top or the bottom from the front edge; the back from its nearest edge plus the depth", () => {
  assert.equal(onAxisPath({ wall: "front", x: 200, y: 375, z: 0 }, box), 0);
  assert.equal(onAxisPath({ wall: "left", x: 0, y: 250, z: 225 }, box), 225);
  assert.equal(onAxisPath({ wall: "bottom", x: 200, y: 500, z: 120 }, box), 120);
  // The mockup's port: 12 cm from the left seen from behind = 28 cm from the left seen from the front; nearest edge 12 cm.
  assert.equal(onAxisPath({ wall: "back", x: 280, y: 375, z: 450 }, box), 450 + 120);
});

test("apart: the shortest way over the outside, unfolded over one edge (or round the back)", () => {
  assert.equal(apartPath(cone, { wall: "front", x: 200, y: 375, z: 0 }, box), 222);
  assert.ok(Math.abs(apartPath(cone, { wall: "left", x: 0, y: 153, z: 100 }, box) - 300) < 1e-9);
  assert.ok(Math.abs(apartPath(cone, { wall: "top", x: 200, y: 0, z: 100 }, box) - 253) < 1e-9);
  // Back, 28 cm from the left seen from the front: round the right side is shortest (20 + 45 + 12 across, 22.2 down).
  assert.ok(Math.abs(apartPath(cone, { wall: "back", x: 280, y: 375, z: 450 }, box) - Math.hypot(200 + 450 + 120, 222)) < 1e-9);
});

/** A 1-way ported box in Build: 40 × 50 × 45 cm, the port asked for on `wall`. */
function ported(vent?: VentedDesign["vent"], lineSpl: "on-axis" | "power" = "on-axis"): { s: AppState; d: VentedDesign } {
  const d0 = DEFAULT_STATE.designs.find((d) => d.kind === "vented") as VentedDesign;
  const d = { ...d0, ...(vent ? { vent } : {}) };
  let s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === d.id ? d : x)), settings: { ...DEFAULT_STATE.settings, lineSpl } };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: d.id } };
  return { s, d };
}

test("a built box: front port 0 on axis (WinISD's), its spacing from the cone with SPL from radiated power", () => {
  const a = ported();
  assert.deepEqual(ventDistancesOf(a.s, a.d), [0]);
  const g = placedVentsOf(a.s, a.d)!;
  assert.deepEqual(g[0]!.walls, ["front"]);
  const p = ported(undefined, "power");
  assert.ok(ventDistancesOf(p.s, p.d)![0]! > 10, String(ventDistancesOf(p.s, p.d)));
});

test("a built box: a port on the back is heard round its nearest edge plus the depth; the engine gets it", () => {
  const { s, d } = ported({ wall: "back" });
  const [dist] = ventDistancesOf(s, d)!;
  const g = placedVentsOf(s, d)![0]!;
  assert.deepEqual(g.walls, ["back"]);
  const sp = g.spots[0]!;
  const edge = Math.min(sp.x, 400 - sp.x, sp.y, 500 - sp.y) / 10;
  assert.ok(Math.abs(dist! - (45 + edge)) < 0.06, `${dist} vs ${45 + edge}`);
  const e = enclosureOf(d, 50, s.settings.losses, 18, s.volume, enclosureOptsOf(s));
  assert.equal(e.kind === "vented" && e.ventDistance_cm, dist);
});

test("a typed distance wins over the place (D9); a box that isn't built uses its wall's estimate", () => {
  const { s, d } = ported({ wall: "back" });
  assert.deepEqual(ventDistancesOf(s, { ...d, ventAt: "custom", ventDistance_cm: 30 }), [30]);
  const un = { ...s, volume: { ...s.volume, link: "none" } };
  assert.deepEqual(ventDistancesOf(un, d), [0]);
});

test("PR groups each get their own distance (#994), and the engine gets them only when they differ", () => {
  const pr0 = DEFAULT_STATE.designs.find((x) => x.kind === "pr") as PrDesign;
  const d: PrDesign = { ...pr0, ventAt: "custom", ventDistance_cm: 20, extra: [{ prName: "B", count: 1, addedMass_g: 0, params: pr0.params }] };
  const s = DEFAULT_STATE;
  const same = enclosureOf(d, 50, s.settings.losses, 18, s.volume, { ventDistances: () => [20, 20] });
  assert.equal(same.kind === "passive-radiator" && same.extraPrs![0]!.ventDistance_cm, undefined);
  const two = enclosureOf(d, 50, s.settings.losses, 18, s.volume, { ventDistances: () => [20, 55] });
  assert.equal(two.kind === "passive-radiator" && two.ventDistance_cm, 20);
  assert.equal(two.kind === "passive-radiator" && two.extraPrs![0]!.ventDistance_cm, 55);
});

test("Position choices write the wall; a new wall drops a typed centre (U4); Further away by… keeps the place", () => {
  const { d } = ported({ wall: "back", x_cm: 12, y_cm: 37.5 });
  assert.equal(positionChoiceOf(d), "back");
  assert.deepEqual(positionPatch(d, "back"), { vent: { wall: "back", x_cm: 12, y_cm: 37.5 }, ventAt: undefined });
  assert.deepEqual(positionPatch(d, "sides"), { vent: { wall: "sides" }, ventAt: undefined });
  assert.deepEqual(positionPatch(d, "front"), { vent: undefined, ventAt: undefined });
  assert.deepEqual(positionPatch(d, "custom", 30), { vent: { wall: "back", x_cm: 12, y_cm: 37.5 }, ventAt: "custom", ventDistance_cm: 30 });
  assert.equal(positionChoiceOf({ ...d, vent: { wall: "left" } }), "sides");
});

test("every entry that simulates loads ventPlace.ts, so the placement's distances are registered", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["../src/main.tsx", "../src/designsWorker.ts", "../src/transientsWorker.ts", "../../headless/src/run.ts"]) {
    assert.match(readFileSync(new URL(f, import.meta.url), "utf8"), /import "(\.\/|\.\.\/\.\.\/web\/src\/)ventPlace\.ts";/, f);
  }
});
