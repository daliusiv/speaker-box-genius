// #1696: a new transmission line for two 21″ drivers held less air than the drivers take, and read 0 L.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { driverFromRecord } from "../src/library.ts";
import { newDesignFor } from "../src/newLine.ts";
import { lineFoldOf, lineLength, lineVolume, shownVbOf } from "../src/sim.ts";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";

const project = (p: string, drivers = 1): AppState => ({ ...withDriver(DEFAULT_STATE, driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")))), drivers });
const line = (s: AppState) => newDesignFor(s, "line") as LineDesign;
const tooWide = (d: LineDesign, s: AppState) => lineFoldOf(d, 18, Math.round(11.2 * 2 * Math.sqrt(s.ts.sd_cm2! / Math.PI))).warnings.some((w) => /wider than the line/.test(w));

test("a new line holds its drivers: at least as much air left as they take, at the same length and taper", () => {
  const start = newDesign("line", []) as LineDesign;
  for (const p of ["eminence/nsw6021-124-21-speaker", "beyma/21qlex1600fe"]) {
    const s = project(p, 2);
    const taken = 2 * s.volume.driverDisp_l;
    assert.equal(shownVbOf(s, start), 0, "the starting line reads 0 L");
    const d = line(s);
    const left = shownVbOf(s, d);
    assert.ok(left >= taken - 0.05 && left < 1.03 * taken, `${p}: ${left} L left, drivers ${taken} L`);
    assert.equal(lineLength(d), lineLength(start));
    const k = d.closedArea_cm2 / start.closedArea_cm2;
    d.sections.forEach((x, i) => assert.ok(Math.abs(x.endArea_cm2 / start.sections[i]!.endArea_cm2 / k - 1) < 0.01, "the same taper"));
    assert.ok(Math.abs(d.vb_l - lineVolume(d)) <= 0.05);
  }
  // An isobaric pair behind each place counts as two.
  const iso = { ...project("eminence/nsw6021-124-21-speaker", 2), isobaric: true };
  assert.ok(shownVbOf(iso, line(iso)) >= 4 * iso.volume.driverDisp_l - 0.05);
});

test("the line is wide enough for the driver's cutout", () => {
  for (const p of ["dayton-audio/rss315ho-4", "eminence/nsw6021-124-21-speaker"]) {
    const s = project(p);
    assert.ok(tooWide(newDesign("line", []) as LineDesign, s), `${p}: the starting line is too narrow`);
    assert.ok(!tooWide(line(s), s), `${p}: the new one isn't`);
  }
});

test("#1830: the fold is deep enough behind a very large driver, at the same length and taper", () => {
  const shallow = (d: LineDesign) => lineFoldOf(d, 18).warnings.some((w) => /very shallow/.test(w));
  const start = newDesign("line", []) as LineDesign;
  for (const p of ["sica/18-f-3-cp", "18-sound/18id200"]) {
    const s = project(p);
    const d = line(s);
    assert.ok(shallow({ ...d, closedArea_cm2: start.closedArea_cm2, sections: start.sections }), `${p}: the starting area is too shallow at this width`);
    assert.ok(!shallow(d), `${p}: the new line isn't`);
    assert.ok(lineFoldOf(d, 18).runs[0]!.depth < 41, "no deeper than it has to be");
    assert.equal(lineLength(d), lineLength(start));
    const k = d.closedArea_cm2 / start.closedArea_cm2;
    d.sections.forEach((x, i) => assert.ok(Math.abs(x.endArea_cm2 / start.sections[i]!.endArea_cm2 / k - 1) < 0.01, "the same taper"));
    assert.ok(Math.abs(d.vb_l - lineVolume(d)) <= 0.05);
  }
});

test("a driver that fits, and every other box, gets the starting values as before", () => {
  const s = project("sb-acoustics/sb17nrxc35-8", 2);
  assert.deepEqual(line(s), newDesign("line", s.designs));
  const big = project("eminence/nsw6021-124-21-speaker", 2);
  for (const k of ["sealed", "vented", "pr", "bandpass", "ib", "ob"] as const) assert.deepEqual(newDesignFor(big, k), newDesign(k, big.designs));
  // No cone area or displacement yet: nothing to size for.
  const blank = { ...DEFAULT_STATE, ts: {}, volume: { ...DEFAULT_STATE.volume, driverDisp_l: 0 } } as AppState;
  assert.deepEqual(line(blank), newDesign("line", blank.designs));
});

test("#1964: a driver whose own cutout is wider than the estimate gets a line that can be folded", () => {
  const s = project("sb-acoustics/sb23nrxs45-8");
  assert.equal(s.volume.driverCutout_mm, 205);
  const d = line(s);
  assert.equal(d.fold.width_cm, 24);
  const wide = (x: LineDesign) => lineFoldOf(x, 18, s.volume.driverCutout_mm).warnings.some((w) => /wider than the line/.test(w));
  assert.ok(wide(newDesign("line", []) as LineDesign), "the starting line is too narrow");
  assert.ok(!wide(d));
});
