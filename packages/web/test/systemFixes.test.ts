// System tab fixes (Chrome bug hunt, 4 Dec 2026): the pure parts of each fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bscPart, filterLine, isBsc, MAX_POINT_HZ, partRefs, typedPoints, zobel } from "../src/crossoverPreset.ts";
import { networkWarnings, partValue, PART_LIMITS } from "../src/partsList.ts";
import { gapPoint } from "../src/speakerSim.ts";
import { DEFAULT_STATE, newDesign } from "../src/state.ts";
import { boxSummary } from "../src/wayStyle.ts";
import { shareSubtitle } from "../src/formats/csv.ts";
import { roundVb_l } from "../src/presets.ts";
import { lineVolume, shownVbOf } from "../src/sim.ts";
import { addWay, newWay } from "../src/speaker.ts";

test("a gap's Cross at button never goes below where the upper way is safe", () => {
  // Woofer data to 533 Hz, a tweeter safe from 1.5 kHz (2.5 × Fs 600 Hz): cross at 1.5 kHz, not 533 Hz.
  assert.equal(gapPoint([[20, 533], [1500, 20000]], 0), 1500);
  // Ranges that meet: the lower way's limit.
  assert.equal(gapPoint([[20, 3000], [1500, 20000]], 0), 3000);
});

test("typed crossover points stay in the audio band", () => {
  assert.deepEqual(typedPoints([50000, 2000], 2), [undefined, 2000]);
  assert.deepEqual(typedPoints([MAX_POINT_HZ], 1), [MAX_POINT_HZ]);
});

test("a baffle step is B1 with no 0 µF, and isn't named a Zobel", () => {
  const b = bscPart(460, 4, 4)!;
  const z = zobel(3.4, 0.05)!;
  assert.ok(isBsc(b));
  assert.ok(!isBsc(z));
  assert.deepEqual(partRefs([b, { pos: "series", kind: "L", L: 2 }, z]), ["B1", "L1", "Z1"]);
  assert.doesNotMatch(partValue(b), /µF/);
  assert.match(partValue({ pos: "series", kind: "C", C: 4.7 }), /4\.7 µF/);
  assert.match(filterLine([b]), /baffle step/i);
});

test("a part far outside a crossover part's range is flagged (one way too)", () => {
  const huge = [{ pos: "series" as const, kind: "L" as const, L: 100000, rL: 0.45 }];
  const w = networkWarnings("single", huge);
  assert.equal(w.length, 1);
  assert.match(w[0]!, /^L1 at 100000 mH:/);
  assert.deepEqual(networkWarnings("single", [{ pos: "series", kind: "L", L: PART_LIMITS.L }]), []);
});

test("the Speaker bar's box text follows the units", () => {
  assert.match(boxSummary(DEFAULT_STATE), / L$/);
  assert.match(boxSummary(DEFAULT_STATE, undefined, undefined, false, "imperial"), / ft³$/);
});

test("#1970 item 6: an open baffle's box text has no volume", () => {
  const baffle = { ...newDesign("ob", []), id: "ob" };
  assert.equal(boxSummary({ ...DEFAULT_STATE, designs: [baffle] }, "ob"), "Open baffle");
  assert.equal(boxSummary({ ...DEFAULT_STATE, designs: [baffle] }, "ob", undefined, false, "imperial"), "Open baffle");
});

test("a line's volume in a share's ways and the spreadsheet is less its drivers, as in the Boxes table (#1706)", () => {
  const line = { ...newDesign("line", []), id: "tl" };
  const s = { ...DEFAULT_STATE, designs: [line] };
  assert.notEqual(roundVb_l(shownVbOf(s, line)), roundVb_l(lineVolume(line as Extract<typeof line, { kind: "line" }>)));
  const two = addWay({ ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w) => ({ ...w, inSpeaker: "tl" })) } }, "tweeter", newWay({ designs: [] }));
  assert.ok(typeof two !== "string");
  assert.match(shareSubtitle(two.state), new RegExp(`Transmission line ${roundVb_l(shownVbOf(s, line))} L`));
});
