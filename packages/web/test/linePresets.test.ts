// #1286 item 9 (T-041 / T-042): the line presets started unusable (Classic TL couldn't be tuned on
// an RSS315HO-4; TQWT rippled 27 dB, MLTL 29 dB). Each now starts tuned with a usable ripple.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { driverFromRecord } from "../src/library.ts";
import { compareOne, frontHorn, makePreset, scoreLine, SHOWN_PRESETS, type PresetId } from "../src/lineopt.ts";
import { alignmentDriver, driverInputOf, limitsOf, lineFoldOf, runDesigns, simOptionsOf, solveDriver } from "../src/sim.ts";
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

const setup = (p: string, patch: Partial<AppState> = {}) => {
  const s: AppState = { ...withDriver(DEFAULT_STATE, drv(p)), ...patch };
  const solved = solveDriver(s);
  const [driver, sim, align] = [driverInputOf(s, solved), simOptionsOf(s, true), alignmentDriver(solved, s)];
  const cutout = s.volume.driverCutout_mm;
  // As the card applies one: the design carries the preset's name until it is edited.
  const pick = (id: PresetId, d: LineDesign): LineDesign => {
    const made = makePreset(id, driver, d, sim, align, 1, 18, cutout);
    assert.ok(typeof made !== "string", `${id}: ${made}`);
    return { ...made, preset: SHOWN_PRESETS.find((x) => x.id === id)!.label };
  };
  return { s, driver, sim, align, cutout, pick };
};

test("a line preset gives the same box whichever preset was picked before it (#1963)", () => {
  const { driver, pick } = setup("dayton-audio/rss315hf-4");
  const start = newDesign("line", []) as LineDesign;
  const outside = (d: LineDesign) => lineFoldOf(d, 18).outside;
  for (const id of ["tl", "tqwt", "otl", "mltl", "flh"] as const) {
    const fresh = outside(pick(id, start));
    for (const before of ["tl", "mltl", "flh"] as const) assert.deepEqual(outside(pick(id, pick(before, start))), fresh, `${id} after ${before}`);
    // Edited after the horn: no preset's name any more, but the width is still the horn's own.
    const { preset: _p, ...edited } = pick("flh", start);
    assert.deepEqual(outside(pick(id, { ...edited, rearChamber_l: 50 })), fresh, `${id} after an edited horn`);
  }
  // A width typed by hand stays.
  const { preset: _q, ...typed } = pick("tl", start);
  assert.equal(pick("otl", { ...typed, fold: { ...typed.fold, width_cm: 50 } }).fold.width_cm, 50);
  // Size the horn for a higher cutoff: its width comes down with the mouth.
  const horn = pick("flh", start);
  const small = frontHorn(horn, driver, 1, 80);
  assert.ok(small.fold.width_cm < 0.6 * horn.fold.width_cm, `${small.fold.width_cm} of ${horn.fold.width_cm} cm`);
});

test("a width typed by hand stays through several presets, and an edited horn's width goes (#1963)", () => {
  const { pick } = setup("dayton-audio/rss315hf-4");
  const start = newDesign("line", []) as LineDesign;
  const wide = (d: LineDesign): LineDesign => ({ ...d, fold: { ...d.fold, width_cm: 50 } });
  // Typed on the card (no preset's name any more), then three presets; typed in Build (the name stays).
  const { preset: _p, ...card } = pick("tl", start);
  for (const typed of [wide(card), wide(pick("tl", start))]) {
    let d = typed;
    for (const id of ["otl", "mltl", "tqwt"] as const) {
      d = pick(id, d);
      assert.equal(d.fold.width_cm, 50, id);
    }
  }
  // The horn's mouth edited: its width no longer follows from the last area, but it is still the horn's own.
  const { preset: _q, ...horn } = pick("flh", start);
  const edited: LineDesign = { ...horn, sections: horn.sections.map((x) => ({ ...x, endArea_cm2: x.endArea_cm2 - 5000 })) };
  assert.equal(pick("tl", edited).fold.width_cm, pick("tl", start).fold.width_cm);
});

test("a typed width stays when it is the estimate under the starting line's, or a square mouth on a line that is no horn (#1963)", () => {
  for (const [id, first, width, next] of [
    ["sb-acoustics/sb17nrxc35-8", "tl", 18, "otl"],
    ["dayton-audio/rss315hf-4", "tqwt", 39, "tl"],
    ["sb-acoustics/sb23nrxs45-8", "tqwt", 25, "mltl"],
  ] as const) {
    const { pick } = setup(id);
    const d = pick(first, newDesign("line", []) as LineDesign);
    assert.equal(pick(next, { ...d, fold: { ...d.fold, width_cm: width } }).fold.width_cm, width, id);
  }
});

test("the presets are as wide as the driver's own cutout asks, when that is wider than the estimate (#1964)", () => {
  const { pick, cutout } = setup("sb-acoustics/sb23nrxs45-8");
  assert.equal(cutout, 205);
  for (const id of ["tl", "tqwt", "otl", "mltl", "flh"] as const) {
    const d = pick(id, newDesign("line", []) as LineDesign);
    // With the margin too: the width from the cone's area alone is wider than this cutout, but by less than that.
    assert.ok(d.fold.width_cm >= cutout / 10 + 3, `${id}: ${d.fold.width_cm} cm`);
    assert.ok(!lineFoldOf(d, 18, cutout).warnings.some((w) => /wider than the line|doesn't fit on the motor board/.test(w)), id);
  }
});

test("Compare types' cone excursion is the summary's, with and without a high-pass (#1979)", () => {
  for (const on of [false, true]) {
    const base = setup("dayton-audio/rss315hf-4", { drive: "watts", power: 400, highPass: { ...DEFAULT_STATE.highPass, on } });
    for (const id of ["tl", "mltl"] as const) {
      const row = compareOne(id, base.driver, newDesign("line", []) as LineDesign, base.sim, base.align, 1, 18, base.cutout);
      assert.ok(row.design);
      // Applied: the design as the charts run it, graded as the summary table grades it.
      const s: AppState = { ...base.s, designs: [row.design] };
      const [run] = runDesigns(s, solveDriver(s));
      const shown = limitsOf(run!.result, s.xmax_mm, on).x!;
      assert.ok(Math.abs(row.excursion_mm! - shown) < 0.05, `${id}, high-pass ${on}: ${row.excursion_mm} and ${shown} mm`);
    }
  }
});
