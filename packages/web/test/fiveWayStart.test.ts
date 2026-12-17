// #1249: the 5-way starting point from the 7 Dec full app test (18 Sound 8CX401F sub, SB17NRX
// woofer, Purifi mid, SB26 tweeter, SB29 super-tweeter): the suggested points left the woofer a
// 16 Hz band and the sum 13–15 dB holes after Apply starting point (LR4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_XO_SPACING } from "@sbg/engine";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, fitFrontForWays } from "../src/cabinet.ts";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, setRole, setWaysXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { crossoverPoints, startingPatches } from "../src/startingPoint.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));

function fiveWay(): AppState {
  const sub = drv("18-sound/8cx401f");
  let s: AppState = { ...withDriver(DEFAULT_STATE, sub), ...newWayFields(DEFAULT_STATE, sub, "sealed", 1) };
  const r0 = setRole(s, 0, "subwoofer");
  if (typeof r0 === "string") throw new Error(r0);
  s = cabinetStep(r0);
  const add = [
    ["woofer", "sb-acoustics/sb17nrx2c35-8", "sealed"],
    ["mid", "purifi/ptt4-0m04-nac-03", "sealed"],
    ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"],
    ["supertweeter", "sb-acoustics/sb29rdc-c000-4", "none"],
  ] as const;
  for (const [role, p, box] of add) {
    const r = addWay(s, role, newWayFields(DEFAULT_STATE, drv(p), box, 1));
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(fitFrontForWays(r.state));
  }
  return s;
}

test("5-way starting point: every way between two points gets at least 1.5 octaves, and the sum has no deep dip once applied", () => {
  let s = fiveWay();
  const before = simulateSpeaker(s, { file: () => null });
  const pts = crossoverPoints(s, before);
  assert.equal(pts.length, 4);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i]! / pts[i - 1]! >= MIN_XO_SPACING * 0.99, `points ${pts.join(", ")}`);
  s = setWaysXo(s, startingPatches(s, before));
  const after = simulateSpeaker(s, { file: () => null });
  assert.deepEqual(after.dips.filter((d) => d.db < -10), [], `dips ${JSON.stringify(after.dips)}`);
  // One dip is reported once, however many crossings' searches reach it.
  const hz = after.dips.map((d) => d.hz).sort((a, b) => a - b);
  for (let i = 1; i < hz.length; i++) assert.ok(Math.log2(hz[i]! / hz[i - 1]!) >= 1 / 3, `dips ${hz.join(", ")}`);
});
