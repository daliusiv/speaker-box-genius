// #777: the forum image and posts say what the build still has to settle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState, type VentedDesign } from "../src/state.ts";
import { openBuildWarnings } from "../src/buildWarnings.ts";

/** The default project's ported box built in the volume calculator's box with a port this long (cm). */
function ported(length_cm: number, shape: AppState["volume"]["shape"] = "box"): AppState {
  const designs = DEFAULT_STATE.designs.map((d) => (d.kind === "vented" ? ({ ...(d as VentedDesign), shape: "round", diameter_cm: 10, length_cm, count: 1 } as VentedDesign) : d));
  const port = designs.find((d) => d.kind === "vented")!;
  return { ...DEFAULT_STATE, designs, volume: { ...DEFAULT_STATE.volume, shape, width_cm: 30, height_cm: 30, depth_cm: 30, wall_mm: 18, link: port.id } };
}

test("a port that can't fit in the box is an open warning; one that fits isn't", () => {
  const long = openBuildWarnings(ported(120));
  assert.ok(long.some((w) => /port/i.test(w)), long.join(" | "));
  assert.deepEqual(openBuildWarnings(ported(10)), []);
});

test("other shapes and no wall: nothing to say", () => {
  assert.deepEqual(openBuildWarnings(ported(120, "cylinder")), []);
  const s = ported(120);
  assert.deepEqual(openBuildWarnings({ ...s, volume: { ...s.volume, wall_mm: 0 } }), []);
});
