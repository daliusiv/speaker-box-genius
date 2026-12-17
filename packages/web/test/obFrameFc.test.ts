// #1286 item 11 (T-049): an H- or U-frame's Fc showed "–"; it is the impedance peak.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type DesignState } from "../src/state.ts";
import { runDesigns, solveDriver } from "../src/sim.ts";

const fcOf = (frame: "flat" | "h" | "u") => {
  const ob = { ...newDesign("ob", []), frame } as DesignState;
  const s: AppState = { ...DEFAULT_STATE, designs: [ob] };
  const ran = runDesigns(s, solveDriver(s)).find((d) => d.design.id === ob.id)!;
  return { fc: ran.result.summary.fc, z: ran.result };
};

test("H- and U-frames have an Fc: their impedance peak, near the flat board's", () => {
  const flat = fcOf("flat").fc!;
  for (const frame of ["h", "u"] as const) {
    const { fc, z } = fcOf(frame);
    assert.ok(fc !== undefined && Number.isFinite(fc), `${frame}: Fc ${fc}`);
    assert.ok(Math.abs(fc! / flat - 1) < 0.1, `${frame}: ${fc} Hz vs flat ${flat} Hz`);
    // It is the curve's highest point near there.
    const k = z.freq.findIndex((f) => f >= fc!);
    const near = Array.from(z.impedanceOhm).filter((_, i) => z.freq[i]! > fc! / 2 && z.freq[i]! < 2 * fc!);
    assert.ok(z.impedanceOhm[k]! >= Math.max(...near) * 0.99);
  }
  // The issue's numbers (default driver): flat 30.0, H 30.6, U 30.3 Hz.
  assert.ok(Math.abs(fcOf("h").fc! - 30.6) < 0.3 && Math.abs(fcOf("u").fc! - 30.3) < 0.3, `${fcOf("h").fc} ${fcOf("u").fc}`);
});
