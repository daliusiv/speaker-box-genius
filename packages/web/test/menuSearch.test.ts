import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesSearch, SEARCH_ABOVE } from "../src/ui/menuSearch.ts";

test("a dropdown's search: every word typed is in the name, in any order, whatever the case or accents", () => {
  assert.equal(matchesSearch("Dayton Audio", ""), true);
  assert.equal(matchesSearch("Dayton Audio", "   "), true);
  assert.equal(matchesSearch("Dayton Audio", "day"), true);
  assert.equal(matchesSearch("Dayton Audio", "AUDIO"), true);
  assert.equal(matchesSearch("Dayton Audio", "audio dayton"), true);
  assert.equal(matchesSearch("Dayton Audio", "dayton sb"), false);
  assert.equal(matchesSearch("Brüel & Kjær", "bruel"), true);
  assert.equal(matchesSearch("B&C Speakers", "b&c"), true);
  assert.equal(matchesSearch("18 Sound", "sound 18"), true);
  assert.equal(matchesSearch("18 Sound", "19"), false);
});

test("search shows above ten options, not at ten", () => {
  assert.equal(SEARCH_ABOVE, 10);
});
