// A horn way on "Sim + data" keeps the joined curve's minimum phase (#1718): with the horn's own path
// delay below the splice, the sum with the next way moved by up to 39 dB in narrow bands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { minimumPhase } from "@sbg/engine";
import { withDriver } from "../src/assistant.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, canonical, setWayXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";
import { drv } from "./smokeFiveWay.ts";

/**
 * The most a way's phase differs from its own magnitude's minimum phase, 20 to 500 Hz (degrees):
 * the way the horn is for, or (`shared`) a second way that plays in the first one's horn.
 */
function offMinimum(end: LineDesign["end"], shared = false): number {
  const line = { ...(newDesign("line", []) as LineDesign), end };
  const s = canonical({ ...withDriver(DEFAULT_STATE, drv("sb-acoustics/sb23nrxs45-8")), designs: [line] });
  const way = s.speaker.ways[0]!;
  const flat = { f: [100, 1000, 20000], v: [88, 88, 88] };
  let p: AppState = { ...s, speaker: { ...s.speaker, ways: [{ ...way, inSpeaker: line.id, source: { ...way.source, kind: "sim", frd: "x" } }] } };
  if (shared) {
    const two = addWay(p, "woofer", { ...newWayFields(p, drv("sb-acoustics/sb23nrxs45-8"), "sealed", 1), designs: [line] });
    assert.ok(typeof two !== "string");
    const ways = canonical(two.state).speaker.ways;
    p = setWayXo(two.state, 1, { sharesBoxWith: ways[0]!.id, source: { ...ways[1]!.source, kind: "sim", frd: "x" } });
    assert.equal(canonical(p).speaker.ways[1]!.sharesBoxWith, ways[0]!.id);
  }
  const r = simulateSpeaker(p, { file: () => flat });
  const h = r.ways[shared ? 1 : 0]!.source!;
  const min = minimumPhase(r.f, h.map((z) => 20 * Math.log10(Math.hypot(z.re, z.im))), r.f);
  let most = 0;
  r.f.forEach((f, i) => {
    if (f < 20 || f > 500) return;
    const d = Math.atan2(h[i]!.im, h[i]!.re) - min[i]!;
    most = Math.max(most, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * (180 / Math.PI));
  });
  return most;
}

test("a front or tapped horn way with a datasheet curve plays the joined curve's minimum phase", () => {
  for (const end of ["horn", "tapped"] as const) assert.ok(offMinimum(end) < 0.5, `${end}: ${offMinimum(end).toFixed(2)}°`);
});

test("a way sharing another way's front or tapped horn plays it too", () => {
  for (const end of ["horn", "tapped"] as const) assert.ok(offMinimum(end, true) < 0.5, `${end}: ${offMinimum(end, true).toFixed(2)}°`);
});
