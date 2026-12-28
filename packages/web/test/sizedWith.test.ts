import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { driverFromRecord } from "../src/library.ts";
import { sizeBandpassDesign } from "../src/presets.ts";
import { forOtherDriver, noteBoxes, noteSized, type SizedWith } from "../src/sizedWith.ts";
import { DEFAULT_STATE, newDesign, type AppState, type BandpassDesign } from "../src/state.ts";

const load = (id: string) => withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
const bp = (order: BandpassDesign["order"], total: number): BandpassDesign => ({ ...(newDesign("bandpass", []) as BandpassDesign), id: "a", order, vb_l: total / 2, frontVb_l: total / 2 });
const tunings = (d: BandpassDesign) => [d.vb_l, d.frontVb_l, d.rear.targetFb, d.front.targetFb];

/** The app: each state it shows is noted, and a press sizes the box as App's sizeOneBandpass does. */
function app(s0: AppState) {
  const m: SizedWith = new Map();
  let s = s0;
  noteBoxes(m, s);
  return {
    set: (next: AppState) => noteBoxes(m, (s = next)),
    get: () => s,
    press() {
      const d = s.designs[0] as BandpassDesign;
      const r = sizeBandpassDesign(s, d, forOtherDriver(m, s, d));
      assert.ok(typeof r !== "string", String(r));
      noteSized(m, s, r.design);
      noteBoxes(m, (s = { ...s, designs: [r.design] }));
      return tunings(r.design);
    },
  };
}

test("Size this bandpass sizes a 6th order box again after the number of drivers or the driver changes; a second press changes nothing (#1991)", () => {
  const s: AppState = { ...load("bc-speakers/15ps76"), drive: "watts", power: 400, designs: [bp("6p", 150)] };
  const a = app(s);
  const one = a.press();
  assert.deepEqual(a.press(), one, "a second press");
  const before = a.get();

  a.set({ ...before, drivers: 2 });
  // The fault: it is recognised as the box two drivers would get, though a new search gives a better one.
  assert.deepEqual(tunings((sizeBandpassDesign(a.get(), a.get().designs[0] as BandpassDesign) as { design: BandpassDesign }).design), one);
  const two = a.press();
  assert.notDeepEqual(two, one);
  assert.deepEqual(a.press(), two, "and a second press leaves that one");

  // Undone, the box is its own driver's again.
  a.set(before);
  assert.deepEqual(a.press(), one);
});

test("a box counts as another driver's only for its T/S or their number, and only a 6th order one is kept track of (#1991)", () => {
  const m: SizedWith = new Map();
  const s: AppState = { ...load("bc-speakers/15ps76"), designs: [bp("6s", 100), { ...bp("4", 100), id: "b" }] };
  const [six, four] = s.designs as [BandpassDesign, BandpassDesign];
  noteBoxes(m, s);
  assert.equal(forOtherDriver(m, { ...s, power: 5, driverName: "renamed" }, six), false);
  assert.equal(forOtherDriver(m, { ...s, ts: { ...s.ts, fs: s.ts.fs! + 1 } }, six), true);
  assert.equal(forOtherDriver(m, { ...s, isobaric: true }, six), true);
  assert.equal(forOtherDriver(m, { ...s, drivers: 2 }, four), false);
  // An edited box is another one: not known, so it is judged by its sizes.
  assert.equal(forOtherDriver(m, { ...s, drivers: 2 }, { ...six, vb_l: six.vb_l + 1 }), false);
});
