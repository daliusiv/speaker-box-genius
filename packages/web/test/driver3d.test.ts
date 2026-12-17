import { test } from "node:test";
import assert from "node:assert/strict";
import { driverMeshParts, driverShape, shapeSections, type MeshPart } from "@sbg/engine";
import { cabinetFront } from "../src/chamber.ts";
import { withDrivers } from "../src/driver3d.ts";
import { linkVolume } from "../src/sim.ts";
import { addWay, newWay } from "../src/speaker.ts";
import { wayFrameCm } from "../src/placement.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { meshForState } from "../src/preview3d.ts";
import { frame, prepareScene } from "../src/render3d.ts";

// Spike for #833: a round driver inside the box keeps its pieces in the right drawing order.
const EX10 = { cutout_mm: 232, depth_mm: 135, frame_od_mm: 260, flange_mm: 8, magnet_od_mm: 156, magnet_h_mm: 62 };

function sceneWithDriver() {
  const mesh = meshForState(DEFAULT_STATE);
  const front = mesh.parts.find((p) => p.holes.some((h) => h.kind === "driver"))!;
  const hole = front.holes.find((h) => h.kind === "driver")!;
  const s = driverShape({ physical: EX10, sd_cm2: 330 });
  const parts = driverMeshParts(shapeSections(s, { baffle_mm: front.thickness ?? 18 }), { center: hole.center, normal: hole.normal, explode: front.explode, id: "w", name: "Woofer" });
  const first = mesh.parts.length;
  return { scene: prepareScene({ ...mesh, parts: [...mesh.parts, ...parts] }), first, ids: parts.map((p) => p.id) };
}

/** Index of the last polygon drawn for each part. */
function lastDrawn(items: { part: number }[]) {
  const last = new Map<number, number>();
  items.forEach((it, k) => last.set(it.part, k));
  return last;
}

for (const [label, view, t] of [
  ["front 3/4, assembled", { yaw: 35, pitch: 22, zoom: 1 }, 0],
  ["front 3/4, taken apart", { yaw: 35, pitch: 22, zoom: 1 }, 0.9],
  ["from behind, taken apart", { yaw: 135, pitch: 25, zoom: 1 }, 0.9],
  ["from behind, low", { yaw: 160, pitch: 5, zoom: 1 }, 0.9],
  ["side, taken apart", { yaw: 90, pitch: 0, zoom: 1 }, 0.9],
] as const) {
  test(`driver in 3D: pieces drawn in depth order (${label})`, () => {
    const { scene, first, ids } = sceneWithDriver();
    const items = frame(scene, view, t, 800, 360, { ghost: true });
    const last = lastDrawn(items);
    const idx = (id: string) => first + ids.indexOf(id);
    const flange = last.get(idx("w-flange")) ?? -1, basket = last.get(idx("w-basket")) ?? -1, magnet = last.get(idx("w-magnet")) ?? -1;
    const fromBehind = view.yaw > 90;
    if (fromBehind) {
      // The motor is nearest: drawn after the basket, which is drawn after the flange.
      if (magnet >= 0 && basket >= 0) assert.ok(magnet > basket, `magnet ${magnet} after basket ${basket}`);
      if (basket >= 0 && flange >= 0) assert.ok(basket > flange, `basket ${basket} after flange ${flange}`);
    } else if (view.yaw < 90) {
      if (flange >= 0 && basket >= 0) assert.ok(flange > basket, `flange ${flange} after basket ${basket}`);
      if (basket >= 0 && magnet >= 0) assert.ok(basket > magnet, `basket ${basket} after magnet ${magnet}`);
    }
  });
}

// #1128: a way whose cutout isn't known (a dome tweeter with none in the database) has no hole cut,
// but 3D still draws its driver where Layout puts it, at the frame size Front draws.
function wooferAndTweeter(cutout_mm: number): AppState {
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const base: AppState = { ...DEFAULT_STATE, volume: linkVolume(DEFAULT_STATE, vented.id) };
  const r = addWay(base, "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 7 }, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: cutout_mm }, designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}
/** The largest distance of a part's points from an axis through `c` along x (the baffle's normal). */
const radiusAbout = (p: MeshPart, c: readonly number[]) => Math.max(...p.faces.flatMap((f) => f.v.map((v) => Math.hypot(v[1] - c[1]!, v[2] - c[2]!))));

test("3D: a driver whose cutout isn't known is drawn at its frame size, as Front does, with no hole cut (#1128)", () => {
  const s = wooferAndTweeter(0);
  const mesh = meshForState(s);
  const baffle = mesh.parts.find((p) => p.id === "baffle")!;
  assert.equal(baffle.holes.filter((h) => h.kind === "driver").length, 1, "only the woofer's hole is cut");
  assert.equal(mesh.bare?.length, 1);
  const drawn = withDrivers(mesh, s, new Map());
  const flange = drawn.parts.find((p) => p.id === "baffle-frame-0-flange");
  assert.ok(flange, "the tweeter is drawn");
  assert.equal(flange.role, "driver");
  // Front's frame (SpeakerBuild frontOf): wayFrameCm from the role, the (unknown) cutout and Sd; a 7 cm dome faceplate here.
  const r = (wayFrameCm("tweeter", 0, 7) * 10) / 2;
  assert.equal(r, 35);
  assert.ok(Math.abs(radiusAbout(flange, mesh.bare![0]!.center) - r) < 0.5, `${radiusAbout(flange, mesh.bare![0]!.center)} vs ${r}`);
  // Where Front puts it: its centre on the baffle's face, at Layout's place.
  const hole = cabinetFront(s).holes.find((h) => h.cutout_mm === 0)!;
  assert.equal(mesh.bare![0]!.way, hole.way);
  const at = hole.at[0]!;
  assert.deepEqual(mesh.bare![0]!.center, [s.volume.depth_cm * 10, s.volume.height_cm * 10 - at.y, at.x]);
  // The woofer's driver is still in its hole.
  assert.ok(drawn.parts.some((p) => p.id === "baffle-driver-0-flange"));
});

test("3D: a driver with a known cutout is unchanged: its hole is cut and its driver drawn in it (#1128)", () => {
  const s = wooferAndTweeter(72);
  const mesh = meshForState(s);
  assert.equal(mesh.bare, undefined);
  const baffle = mesh.parts.find((p) => p.id === "baffle")!;
  assert.equal(baffle.holes.filter((h) => h.kind === "driver").length, 2);
  const drawn = withDrivers(mesh, s, new Map());
  assert.ok(!drawn.parts.some((p) => p.id.startsWith("baffle-frame-")));
  assert.equal(drawn.parts.filter((p) => p.id.endsWith("-flange")).length, 2);
});
