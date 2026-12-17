// #1286 item 10 (T-045): a line's Vb read 172.7 L in the Boxes table and 169.7 L on its card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { lineVolume, runDesigns, shownVbOf, solveDriver } from "../src/sim.ts";

test("a line's Vb in the tables is its card's Volume: the air less the drivers", () => {
  const line = newDesign("line", []);
  const s: AppState = { ...DEFAULT_STATE, designs: [line], volume: { ...DEFAULT_STATE.volume, driverDisp_l: 1.5 }, drivers: 2 };
  const ran = runDesigns(s, solveDriver(s)).find((d) => d.design.id === line.id)!;
  assert.ok(ran, "the line runs");
  const inside = lineVolume(line as never);
  assert.ok(Math.abs(ran.vb_l - (inside - 3)) < 1e-9, `${ran.vb_l} vs ${inside} − 3`);
  assert.equal(shownVbOf(s, line), ran.vb_l);
  // Other boxes are unchanged.
  const sealed = newDesign("sealed", []);
  assert.equal(shownVbOf(s, sealed), (sealed as { vb_l: number }).vb_l);
});
