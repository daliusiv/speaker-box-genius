// #1590: a way's ZMA file is one driver as its T/S were entered; with DVC wired otherwise (or an
// isobaric pair) the box sim's impedance was rewired and the file wasn't, so the join at 3·Fs
// stepped by ×4 and its minimum phase drove System's input impedance negative.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Curve } from "@sbg/engine";
import { setWayXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const FLAT = "a".repeat(16);
const OHMS = "b".repeat(16);
const flat: Curve = { f: [10, 100, 1000, 10000, 40000], v: [90, 90, 90, 90, 90] };
const ohms: Curve = { f: [10, 100, 1000, 10000, 40000], v: [8, 8, 8, 8, 8], phase: [0, 0, 0, 0, 0] };
const file = (id: string) => (id === FLAT ? flat : id === OHMS ? ohms : null);

const withFiles = (s: AppState) =>
  setWayXo(s, 0, { source: { kind: "datasheet", splice_hz: null, frd: FLAT, zma: OHMS, measuredOn: "half", phase: "minimum" } });

/** The way's bank impedance (Ω) at 1 kHz, where the file alone sets it. */
function ohmAt1k(s: AppState): number {
  const r = simulateSpeaker(withFiles(s), { file });
  const k = r.f.findIndex((x) => x >= 1000);
  const z = r.ways[0]!.zBank![k]!;
  return Math.hypot(z.re, z.im);
}

test("#1590: a ZMA is wired like the simulation: DVC entered parallel, wired series is ×4", () => {
  assert.ok(Math.abs(ohmAt1k(DEFAULT_STATE) - 8) < 0.05);
  const dvc: AppState = { ...DEFAULT_STATE, dvc: { on: true, entered: "parallel", wired: "series" } };
  assert.ok(Math.abs(ohmAt1k(dvc) - 32) < 0.2, `${ohmAt1k(dvc)} Ω`);
  const same: AppState = { ...DEFAULT_STATE, dvc: { on: true, entered: "parallel", wired: "parallel" } };
  assert.ok(Math.abs(ohmAt1k(same) - 8) < 0.05, `${ohmAt1k(same)} Ω`);
});

test("#1590: an isobaric pair's coils: parallel halves the file, series doubles it", () => {
  const iso = (coils: "series" | "parallel"): AppState => ({ ...DEFAULT_STATE, isobaric: true, isoCoils: coils });
  assert.ok(Math.abs(ohmAt1k(iso("parallel")) - 4) < 0.05, `${ohmAt1k(iso("parallel"))} Ω`);
  assert.ok(Math.abs(ohmAt1k(iso("series")) - 16) < 0.1, `${ohmAt1k(iso("series"))} Ω`);
});
