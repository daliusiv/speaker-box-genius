// A one-way speaker's 3D, cut list and drawings follow Layout's driver position (#727 for one driver).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState, type PrDesign } from "../src/state.ts";
import { boxCutSet, faceHolesOf, sideHolesOf } from "../src/preview3d.ts";
import { cabinetFront } from "../src/chamber.ts";

/** The default PR box as the speaker's woofer box, W × H × 39 cm; the woofer moved on Layout when `at` is given. */
function box(height_cm: number, at?: { x_cm: number; y_cm: number }, ventAt?: "back" | "side"): AppState {
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "pr" ? ({ ...(d as PrDesign), count: 1, extra: [], ...(ventAt ? { vent: { wall: ventAt === "side" ? ("sides" as const) : ("back" as const) } } : {}) } as PrDesign) : d));
  const pr = designs.find((d) => d.kind === "pr")!;
  let s: AppState = { ...DEFAULT_STATE, designs };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id, ...(at ?? {}) } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 35, height_cm, depth_cm: 39, wall_mm: 18, driverCutout_mm: 230, prCutout_mm: 230, link: pr.id } };
}
const baffle = (s: AppState) => boxCutSet(s).set.panels.find((p) => p.id === "baffle")!.holes ?? [];
/** cm from the left and top, from a 3D hole centre ([depth, height from the bottom, across]). */
const cmOf = (s: AppState, c: readonly number[]) => ({ x: c[2]! / 10, y: s.volume.height_cm - c[1]! / 10 });

test("3D: the driver is cut where Layout puts it, and moves with it", () => {
  for (const at of [undefined, { x_cm: 15, y_cm: 30 }]) {
    const s = box(70, at);
    const own = cabinetFront(s).own[0]!;
    const want = { x_cm: own.x / 10, y_cm: own.y / 10 };
    if (at) assert.deepEqual(want, at);
    const d = baffle(s).find((h) => h.kind === "driver")!;
    const got = cmOf(s, d.center);
    assert.ok(Math.abs(got.x - want.x_cm) < 0.11 && Math.abs(got.y - want.y_cm) < 0.11, JSON.stringify({ got, want }));
  }
});

test("a PR that fits goes below the driver on the front, clear of it", () => {
  const s = box(70);
  const own = cabinetFront(s).own[0]!;
  const p = { y_cm: own.y / 10 };
  const prs = faceHolesOf(s).filter((h) => h.kind === "pr");
  assert.deepEqual(prs.map((h) => h.on), ["front"]);
  assert.ok(prs[0]!.y_cm - 23 / 2 >= p.y_cm + 23 / 2, JSON.stringify({ prs, p }));
});

test("no room below the driver, or asked for the back: on the back; asked for the sides: still on the sides", () => {
  assert.deepEqual(faceHolesOf(box(43)).filter((h) => h.kind === "pr").map((h) => h.on), ["back"]);
  assert.deepEqual(faceHolesOf(box(70, undefined, "back")).filter((h) => h.kind === "pr").map((h) => h.on), ["back"]);
  const side = box(70, undefined, "side");
  assert.equal(faceHolesOf(side).filter((h) => h.kind === "pr").length, 0);
  assert.equal(sideHolesOf(side).length, 1);
});
