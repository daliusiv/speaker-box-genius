/** #1253 item 4 (T-077): Add a way › Second woofer starts as a copy of the main woofer and its box. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { driverFromRecord } from "../src/library.ts";
import { copyOfWay, newWayFields, startingPick } from "../src/newWayFields.ts";
import { builtVbOf } from "../src/sim.ts";
import { addWay, canonical, speakerDesign, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const driver = (file: string) => driverFromRecord(`sb-acoustics/${file}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${file}.json`, import.meta.url), "utf8")));
const WOOFER = driver("sb23nrxs45-8");
const TWEETER = driver("sb26adc-c000-4");

function twoWay(): AppState {
  const s = withDriver(DEFAULT_STATE, WOOFER);
  const r = addWay(s, "tweeter", newWayFields(s, TWEETER, "none", 1));
  assert.ok(typeof r !== "string");
  return r.state;
}

test("Second woofer: the sheet starts on the main woofer's driver (other roles start empty)", () => {
  const s = twoWay();
  assert.equal(startingPick(s, "woofer"), WOOFER.id);
  assert.equal(startingPick(s, "mid"), null);
  assert.equal(startingPick(DEFAULT_STATE, "woofer"), null, "a driver not from the database: nothing to pick");
});

test("Second woofer: a copy of the main woofer and the box it plays in", () => {
  const s = twoWay();
  const main = viewOf(s, 0);
  const box = speakerDesign(main, canonical(s).speaker.ways[0]!.inSpeaker)!;
  const r = addWay(s, "woofer", copyOfWay(s, 0, 1));
  assert.ok(typeof r !== "string");
  const w = viewOf(r.state, r.index);
  assert.equal(w.driverOrigin, WOOFER.id);
  assert.deepEqual(w.ts, main.ts);
  assert.equal(w.designs.length, 1);
  assert.equal(w.designs[0]!.kind, box.kind);
  assert.ok(Math.abs(builtVbOf(w, w.designs[0]!) - builtVbOf(main, box)) < 0.5, `${builtVbOf(w, w.designs[0]!)} vs ${builtVbOf(main, box)}`);
  assert.deepEqual(w.measured, []);
  assert.equal(w.compare, null);
});
