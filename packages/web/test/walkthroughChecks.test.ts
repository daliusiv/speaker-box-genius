import { test } from "node:test";
import assert from "node:assert/strict";
import { flagFacts, flagText } from "../scripts/walkthroughChecks.ts";

test("values that went wrong are flagged once each; ordinary words are not", () => {
  assert.deepEqual(flagText("F3 NaN Hz · Vb NaN L · Xmax undefined · -Infinity dB · [object Object]"), [
    'check: the screen shows "NaN"',
    'check: the screen shows "undefined"',
    'check: the screen shows "-Infinity"',
    'check: the screen shows "[object Object]"',
  ]);
  assert.deepEqual(flagText("Infinite baffle · Nanotec · undefined-ish · Not defined yet · 34.5 Hz"), []);
});

test("sideways scroll counts on phones only; cut-off texts are capped at five lines", () => {
  const facts = { text: "", sideways: 12, clipped: ["a", "b", "c", "d", "e", "f", "g"] };
  const phone = flagFacts(facts, true);
  assert.equal(phone[0], "check: the page scrolls sideways by 12 px");
  assert.equal(phone.filter((l) => l.startsWith("check: text cut off")).length, 5);
  assert.equal(phone.at(-1), "check: 2 more cut-off texts");
  assert.ok(!flagFacts(facts, false).some((l) => l.includes("sideways")));
  assert.deepEqual(flagFacts({ text: "Port 12 cm", sideways: 0.5, clipped: [] }, true), []);
});
