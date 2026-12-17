// #1286 item 9 (T-041 / T-042): the line presets started unusable (Classic TL couldn't be tuned on
// an RSS315HO-4; TQWT rippled 27 dB, MLTL 29 dB). Each now starts tuned with a usable ripple.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { driverFromRecord } from "../src/library.ts";
import { makePreset, scoreLine } from "../src/lineopt.ts";
import { alignmentDriver, driverInputOf, simOptionsOf, solveDriver } from "../src/sim.ts";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";
import { withDriver } from "../src/assistant.ts";

const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));

// The worst ripple the decision quoted for each (dB, over the three drivers).
const MAX_RIPPLE = { tl: 8.5, tqwt: 10, otl: 11, mltl: 5.5 } as const;

test("every line preset starts tuned, rippling no more than the decided values, on three drivers", () => {
  for (const p of ["dayton-audio/rss315ho-4", "sb-acoustics/sb23nrxs45-8", "sb-acoustics/sb17nrxc35-8"]) {
    const s: AppState = withDriver(DEFAULT_STATE, drv(p));
    const solved = solveDriver(s);
    const driver = driverInputOf(s, solved);
    const sim = simOptionsOf(s);
    const line = newDesign("line", []) as LineDesign;
    for (const id of ["tl", "tqwt", "otl", "mltl"] as const) {
      const made = makePreset(id, driver, line, sim, alignmentDriver(solved, s), 1, 18);
      assert.ok(typeof made !== "string", `${p} ${id}: ${made}`);
      const score = scoreLine(driver, made, sim, 18);
      assert.ok(score && score.ripple <= MAX_RIPPLE[id], `${p} ${id}: ripple ${score?.ripple.toFixed(1)} dB`);
    }
  }
});
