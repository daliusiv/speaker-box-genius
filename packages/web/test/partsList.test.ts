import { test } from "node:test";
import assert from "node:assert/strict";
import type { Part } from "@sbg/engine";
import { ampVolts, keepUnits, networkWarnings, partsCsv, partsList, partValue, roundPart } from "../src/partsList.ts";
import type { SpeakerResult } from "../src/speakerSim.ts";

// A tweeter on a plain 8 Ω load behind one series cap; a woofer with a series resistor.
const f = Array.from({ length: 200 }, (_, k) => 20 * 1000 ** (k / 199));
const load = f.map(() => ({ re: 8, im: 0 }));
const result = { f, ways: [{ zBank: load }, { zBank: load }] } as unknown as SpeakerResult;
const cap: Part = { pos: "series", kind: "C", C: 6.5 };
const res: Part = { pos: "series", kind: "R", R: 8 };

test("parts list: stresses at the amplifier's power, suggested ratings, typed ratings checked", () => {
  const list = partsList(result, [[res], [{ ...cap, rating: 20 }]], 100, "exact");
  assert.equal(list.length, 2);
  const [r, c] = list;
  // 8 Ω + 8 Ω across 28.3 V RMS: half the volts on the resistor at every frequency, 25 W.
  assert.ok(Math.abs(r!.powerW - ampVolts(100) ** 2 / 4 / 8) < 0.01, `resistor ${r!.powerW} W`);
  assert.equal(r!.suggested, 50, "twice the music power, up to a size sold");
  assert.equal(r!.unit, "W");
  // The cap's peak: at the lowest frequency nearly the whole peak drive (40 V) sits across it.
  assert.ok(c!.vPeak > 39 && c!.vPeak <= ampVolts(100) * Math.SQRT2 + 1e-9, `cap ${c!.vPeak} V`);
  assert.equal(c!.suggested, 100);
  assert.ok(c!.under, "a 20 V cap with 40 V peaks is red");
  assert.ok(!partsList(result, [[res], [{ ...cap, rating: 100 }]], 100, "exact")[1]!.under);
});

test("parts list: E12 rounding, values text, CSV and a tweeter with no high-pass", () => {
  assert.equal(roundPart(cap, "E12").C, 6.8);
  assert.equal(roundPart({ ...cap, C: 6 }, "E24").C, 6.2);
  assert.equal(roundPart({ ...cap, C: 6 }, "E12").C, 5.6);
  // #1301 item 7: L1 7.22 mH → 6.8 mH (E12) no longer keeps the typed coil's 1.47 Ω DCR.
  const coil = roundPart({ pos: "series", kind: "L", L: 7.22, rL: 1.47 }, "E12");
  assert.equal(coil.L, 6.8);
  assert.equal(coil.rL, 1.42);
  assert.equal(roundPart({ pos: "series", kind: "L", L: 6.8, rL: 1.47 }, "E12").rL, 1.47, "a value already in the series keeps its DCR");
  const list = partsList(result, [[], [cap]], 100, "E12");
  assert.equal(list[0]!.value, "6.8 µF");
  assert.ok(list[0]!.rounded);
  assert.equal(partValue({ pos: "series", kind: "L", L: 0.47, rL: 0.3 }), "0.47 mH (0.3 Ω DCR)");
  const csv = partsCsv(list, ["Woofer", "Tweeter"], 100, "E12");
  assert.match(csv, /^"# Speaker Box Genius parts list · E12 values · 100 W/);
  assert.match(csv, /\nTweeter,C1,C,In line,1,6.8 µF,/);
  assert.equal(networkWarnings("tweeter", [res]).length, 1);
  assert.equal(networkWarnings("tweeter", [cap]).length, 0);
  assert.equal(networkWarnings("woofer", []).length, 0);
});

test("parts list: a wrapped line keeps each number beside its unit (#1725 item 27)", () => {
  assert.equal(keepUnits("45.4 V peak · buy 100 V"), "45.4\u00a0V peak · buy 100\u00a0V");
  assert.equal(keepUnits("2 × 112 µF"), "2 × 112\u00a0µF");
  assert.equal(keepUnits("1.2 mH, 0.35 Ω"), "1.2\u00a0mH, 0.35\u00a0Ω");
  assert.equal(keepUnits("way 2 Fine"), "way 2 Fine", "a word isn't a unit");
});
