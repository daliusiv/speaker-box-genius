/**
 * #1320: cabinet sizes from a link or project file are kept to a real-world range, so a crafted
 * link can't make the cut list, the 3D view or System's baffle grow without limit. Also the link
 * fuzz of 7 Dec carried on into System and Build, for every cabinet shape.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFindingsOf, defaultBuildWhat } from "../src/buildCut.ts";
import { meshForState } from "../src/preview3d.ts";
import { asBuilt } from "../src/sim.ts";
import { addWay, newWay, viewOf } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE, decodeState, encodeState, MAX_SIZE_CM, MAX_WALL_MM, newDesign, type AppState } from "../src/state.ts";

const none = new Map();

/** The default project with a tweeter: the 2-way the audit used. */
function twoWay(): AppState {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}

/** The project as a link with some volume fields replaced by raw values, read back. */
function viaLink(s: AppState, volume: Record<string, unknown>): AppState {
  const raw = JSON.parse(JSON.stringify(s)) as { volume: Record<string, unknown> };
  Object.assign(raw.volume, volume);
  // encodeState only packs what it's given: the raw fields reach decodeState as a crafted link's would.
  return decodeState(encodeState(raw as unknown as AppState))!;
}

const SIZES = ["width_cm", "height_cm", "depth_cm", "diameter_cm", "topWidth_cm", "topDepth_cm"] as const;

test("#1320: outside sizes from a link are kept to 1 cm – MAX_SIZE_CM, walls to MAX_WALL_MM; a non-number takes the default", () => {
  for (const k of SIZES) {
    assert.equal(viaLink(DEFAULT_STATE, { [k]: 1e9 }).volume[k], MAX_SIZE_CM, k);
    assert.equal(viaLink(DEFAULT_STATE, { [k]: -1 }).volume[k], k.startsWith("top") ? 0 : 1, k);
    assert.equal(viaLink(DEFAULT_STATE, { [k]: "40" }).volume[k], DEFAULT_STATE.volume[k], k);
  }
  const v = viaLink(DEFAULT_STATE, { wall_mm: 1e6, capWall_mm: -5, slopeWall_mm: 1e6, lip_cm: 1e9, sheetW_mm: 1, kerf_mm: 1e6, driverCutout_mm: 1e12 }).volume;
  assert.equal(v.wall_mm, MAX_WALL_MM);
  assert.equal(v.capWall_mm, 0);
  assert.equal(v.slopeWall_mm, MAX_WALL_MM);
  assert.equal(v.lip_cm, MAX_SIZE_CM);
  assert.equal(v.sheetW_mm, 100);
  assert.equal(v.kerf_mm, 20);
  assert.equal(v.driverCutout_mm, MAX_SIZE_CM * 10);
  assert.equal(viaLink(DEFAULT_STATE, { capWall_mm: "x" }).volume.capWall_mm, null, "no number: follows the wall");
  // A thick wall Build's fields allow on a big cabinet reopens as saved (the cap is the fields' own).
  const thick = viaLink(DEFAULT_STATE, { width_cm: 120, height_cm: 120, depth_cm: 120, wall_mm: 250, capWall_mm: 250, slopeWall_mm: 250 }).volume;
  assert.deepEqual([thick.wall_mm, thick.capWall_mm, thick.slopeWall_mm], [250, 250, 250]);
  // A pyramid (frustum) or a wedge with a 0 top reopens as saved: those fields allow 0.
  for (const shape of ["frustum", "wedge"] as const) {
    const top = viaLink(DEFAULT_STATE, { shape, topWidth_cm: 0, topDepth_cm: 0 }).volume;
    assert.deepEqual([top.topWidth_cm, top.topDepth_cm], [0, 0], shape);
  }
  // Sizes in range are kept as they are.
  assert.deepEqual(viaLink(DEFAULT_STATE, {}).volume, DEFAULT_STATE.volume);
});

test("#1320: a 2-way link with a huge cabinet opens in normal time (Build's findings run whenever the project changes)", () => {
  for (const k of ["width_cm", "height_cm", "depth_cm"] as const) {
    const s = viaLink(twoWay(), { [k]: 1e6 });
    const t0 = performance.now();
    const b = asBuilt(viewOf(s, 0));
    buildFindingsOf(b, defaultBuildWhat(b), none);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${k}: ${ms.toFixed(0)} ms`);
  }
});

test("#1320: link fuzz through System and Build, every cabinet shape: no throw, no stall", () => {
  const base = twoWay();
  const values = [1e9, -1e9, 1e-9, 0, "x", null];
  for (const shape of ["box", "wedge", "cylinder", "sphere", "frustum"] as const) {
    for (const k of [...SIZES, "wall_mm", "lip_cm"]) {
      for (const x of values) {
        const s = viaLink(base, { shape, [k]: x });
        const what = `${shape} ${k}=${String(x)}`;
        const t0 = performance.now();
        assert.doesNotThrow(() => simulateSpeaker(s, { file: () => null }), what);
        const b = asBuilt(viewOf(s, 0));
        assert.doesNotThrow(() => buildFindingsOf(b, defaultBuildWhat(b), none), what);
        // The 3D view shows a sizes-that-can't-be-built message (Box3D catches it): a RangeError with words is fine.
        try {
          meshForState(b);
        } catch (e) {
          assert.ok(e instanceof RangeError && /\w{4}/.test(e.message), `${what}: ${String(e)}`);
        }
        const ms = performance.now() - t0;
        assert.ok(ms < 2000, `${what}: ${ms.toFixed(0)} ms`);
      }
    }
  }
});
