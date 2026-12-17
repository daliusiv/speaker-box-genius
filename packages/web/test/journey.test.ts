import assert from "node:assert/strict";
import test from "node:test";
import { hideJourney, journeyHidden, journeyOf, journeyShared, onJourneyChange, overFor, resetJourney, type JourneyFacts } from "../src/journey.ts";

const facts = (over: Partial<JourneyFacts> = {}): JourneyFacts => ({ boxes: 3, lowDriveRated: null, over: 0, picked: true, buildSeen: true, hidden: false, ...over });

test("journeyOf: the first thing still open, in order", () => {
  assert.deepEqual(journeyOf(facts({ lowDriveRated: 800, over: 2, picked: false, buildSeen: false })), { step: 2, text: "See it at your power: set the drive to the rated 800 W" });
  assert.equal(journeyOf(facts({ over: 2, picked: false, buildSeen: false }))!.step, 3);
  assert.equal(journeyOf(facts({ picked: false, buildSeen: false }))!.step, 4);
  assert.equal(journeyOf(facts({ buildSeen: false }))!.step, 5);
  assert.deepEqual(journeyOf(facts()), { step: 6, text: "Share or export" });
});

test("journeyOf: nothing to say without a box or when hidden; one box needs no choosing; no rated power skips step 2", () => {
  assert.equal(journeyOf(facts({ boxes: 0 })), null);
  assert.equal(journeyOf(facts({ hidden: true, lowDriveRated: 800 })), null);
  assert.equal(journeyOf(facts({ boxes: 1, picked: false, buildSeen: false }))!.step, 5);
  assert.equal(journeyOf(facts({ lowDriveRated: 0, over: 1 }))!.step, 3);
});

test("hidden for good: by hand or after a share, and listeners hear it (no storage here: this visit only)", () => {
  resetJourney();
  assert.equal(journeyHidden(), false);
  let heard = 0;
  const stop = onJourneyChange(() => heard++);
  hideJourney();
  assert.equal(journeyHidden(), true);
  resetJourney();
  journeyShared();
  assert.equal(journeyHidden(), true);
  stop();
  assert.equal(heard, 2);
  resetJourney();
});

test("overFor: the picked box's open issues; while comparing, none once one box is clean; accepted and other-box issues don't count", () => {
  const over = (designIds: string[] | undefined, extra = {}) => ({ tone: "over", state: "open", designIds, ...extra });
  const issues = [over(["a", "b"]), over(["b"]), over(["c"], { state: "accepted" }), over(["a"], { alt: true }), { tone: "warn", state: "open", designIds: ["c"] }];
  assert.equal(overFor(issues, ["a", "b", "c"], null), 0, "c is clean");
  assert.equal(overFor(issues, ["a", "b"], null), 1, "a has one, b two");
  assert.equal(overFor(issues, ["a", "b", "c"], "b"), 2);
  assert.equal(overFor(issues, ["a", "b", "c"], "c"), 0);
  assert.equal(overFor([over(undefined)], ["a", "b"], null), 1, "an issue that names no box counts for each");
});
