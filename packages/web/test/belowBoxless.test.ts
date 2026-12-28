// #1811: a sealed space below belongs to a box: one left from before the lowest way lost its box moves no driver.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWayStep, type NewWay } from "../src/addWayStep.ts";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep } from "../src/cabinet.ts";
import { placements } from "../src/placement.ts";
import { allWays, canonical, setBelow } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { drv } from "./smokeFiveWay.ts";

function add(s: AppState, role: NewWay["role"], id: string, box: NewWay["box"]): AppState {
  const r = addWayStep(s, { role, id, box, drivers: 1 }, drv(id));
  if (typeof r === "string") throw new Error(r);
  return cabinetStep(r.least?.state ?? r.state);
}

/** A 3-way whose front holds the drivers' full stack, but not with 5 cm closed off below. */
const three = add(add(withDriver(DEFAULT_STATE, drv("sb-acoustics/sb23nrxs45-8")), "mid", "sb-acoustics/sb15nrxc30-8", "sealed"), "tweeter", "sb-acoustics/sb29rdac-c000-4", "none");

function heights(kind: "box" | "ob" | "line" | "ib", below_cm: number): number[] {
  let s = canonical(setBelow({ ...three, volume: { ...three.volume, height_cm: 58 } }, below_cm));
  if (kind !== "box") {
    const d = newDesign(kind, []);
    s = canonical({ ...s, designs: [d], speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } });
  }
  return placements(s, allWays(s).map((v) => v.ts.sd_cm2 ?? 50), { width_cm: s.volume.width_cm, height_cm: 58 }).map((p) => p.y_cm);
}

for (const kind of ["ob", "line", "ib"] as const)
  test(`a space below left from a box moves no driver of a speaker on ${kind}`, () => {
    assert.deepEqual(heights(kind, 5), heights(kind, 0));
  });

test("a box's own space below still takes room from its drivers", () => {
  assert.notDeepEqual(heights("box", 5), heights("box", 0));
});
