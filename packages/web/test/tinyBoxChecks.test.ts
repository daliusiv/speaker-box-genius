// #1849: Checks' lines about a box too small for its driver name a very small box's real volume, not "0.0 L".
import { test } from "node:test";
import assert from "node:assert/strict";
import { cabinetIssues } from "../src/checksBuild.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { driverById } from "./appMatrix/drivers.ts";

test("a 0.04 L sealed box that can't be built round its driver reads 0.04 L in Checks (#1849)", () => {
  const s0: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, driverById("dayton-audio/ce4249n-4"), "sealed", 1) };
  // Its box in the speaker, Build's cabinet unlinked, and a deep magnet: Build needs more than the 0.04 L set.
  const s: AppState = { ...s0, volume: { ...s0.volume, driverDepth_mm: 120 }, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w) => ({ ...w, inSpeaker: s0.designs[0]!.id })) } };
  const rows = cabinetIssues(s).filter((x) => x.kind === "section_small");
  const text = rows.map((x) => `${x.title} ${x.detail ?? ""}`).join(" | ");
  assert.ok(rows.length > 0, "a Checks row about the box");
  assert.match(text, /0\.04 L/);
  assert.doesNotMatch(text, /\b0\.0 L/);
});
