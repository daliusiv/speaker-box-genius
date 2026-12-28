// Build's Front and Side views draw the passive radiators cut in the front or back (not only the sides, #775).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState, type PrDesign } from "../src/state.ts";
import { boxCutSet, faceHolesOf } from "../src/preview3d.ts";
import { prShape } from "../src/driverMechanics.ts";

/** A 10" woofer with PRs in a 35 × 43 × 39 cm box (the screenshot's), the PRs where the cut list puts them or where asked. */
function box(ventAt?: "back" | "side", count = 1, height_cm = 43): AppState {
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "pr" ? ({ ...(d as PrDesign), count, extra: [], ...(ventAt ? { vent: { wall: ventAt === "side" ? ("sides" as const) : ("back" as const) } } : {}) } as PrDesign) : d));
  const pr = designs.find((d) => d.kind === "pr")!;
  let s: AppState = { ...DEFAULT_STATE, designs };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  return { ...s, volume: { ...s.volume, shape: "box", width_cm: 35, height_cm, depth_cm: 39, wall_mm: 18, driverCutout_mm: 230, prCutout_mm: 230, link: pr.id } };
}

/** The PR holes the 3D/cut-list panels carry, on the front and back. */
const panelPrs = (s: AppState) => boxCutSet(s).set.panels.filter((p) => p.id === "front" || p.id === "back" || p.id === "baffle").flatMap((p) => (p.holes ?? []).filter((h) => h.kind === "pr").map(() => p.id));

test("every PR the cut list puts in the front or back is drawn", () => {
  for (const at of [undefined, "back"] as const) {
    const s = box(at);
    const prs = faceHolesOf(s).filter((h) => h.kind === "pr");
    assert.equal(prs.length, panelPrs(s).length, JSON.stringify(prs));
    assert.ok(prs.length > 0, `no PR drawn (${at ?? "default"})`);
    for (const h of prs) {
      assert.ok(h.x_cm > 0 && h.x_cm < 35 && h.y_cm > 0 && h.y_cm < 43, JSON.stringify(h));
      assert.equal(h.d_cm, 23);
    }
    if (at === "back") assert.ok(prs.every((h) => h.on === "back"));
  }
  // A tall enough front takes the PR beside the driver, where the cut list and 3D cut it.
  const s = box(undefined, 1, 70);
  const tall = faceHolesOf(s).filter((h) => h.kind === "pr");
  assert.deepEqual(tall.map((h) => h.on), ["front"]);
  const hole = boxCutSet(s).set.panels.find((p) => p.id === "baffle")!.holes!.find((h) => h.kind === "pr")!;
  assert.ok(Math.abs(70 - hole.center[1] / 10 - tall[0]!.y_cm) < 0.01, JSON.stringify([tall, hole.center]));
});

test("a PR on the sides is left to the side holes", () => {
  assert.equal(faceHolesOf(box("side", 2)).filter((h) => h.kind === "pr").length, 0);
});

test("#2014: a PR or a port in the top or the bottom isn't drawn on the front or the back", () => {
  for (const wall of ["top", "bottom"] as const) {
    const pr = box(undefined, 1, 70);
    const onWall = { ...pr, designs: pr.designs.map((d) => (d.kind === "pr" ? { ...d, vent: { wall } } : d)) };
    assert.ok(boxCutSet(onWall).set.panels.find((p) => p.id === wall)?.holes?.some((h) => h.kind === "pr"), `cut in the ${wall}`);
    assert.deepEqual(faceHolesOf(onWall), []);
  }
});

test("a PR is drawn shallow, flange in front of the baffle, basket behind it", () => {
  const p = prShape(230, 18);
  assert.ok(p.frame > 230 && p.depth > 18 && p.depth < 230, JSON.stringify(p));
  assert.ok(p.secs[0]!.z0 < 0 && p.secs[1]!.z0 === 18);
  assert.ok(p.secs.every((x) => x.estimated));
});
