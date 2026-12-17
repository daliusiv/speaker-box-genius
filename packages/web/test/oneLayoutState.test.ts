// One layout (#727, step #728): every project has a speaker block. Links and files from before v2
// (no block) open as a one-way speaker; the block is always written; going back to one way keeps it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWay, newWayXo, partsFromPassive, removeWay, wayCount, DEFAULT_LISTENING } from "../src/speaker.ts";
import { compactState, DEFAULT_STATE, decodeState, decodeStateAny, encodeState, encodeStateShort, oneWaySpeaker, type AppState } from "../src/state.ts";
import { projectJson, readProjectFile, openSavedState } from "../src/formats/project.ts";
import { resizeCabinet } from "../src/cabinet.ts";
import { stateFromRaw } from "../../headless/src/build.ts";
import { stateFromLink, shareLink } from "../../headless/src/run.ts";

const ok = <T>(r: T | string): T => {
  if (typeof r === "string") throw new Error(r);
  return r;
};

/** A link body from before v2: the project with no speaker block. */
function oldLink(s: AppState): string {
  const { speaker: _sp, ...rest } = s;
  return "s=" + Buffer.from(JSON.stringify(rest), "utf8").toString("base64url");
}

test("the one-way block written in state.ts matches a new woofer way", () => {
  assert.deepEqual(oneWaySpeaker(), { ways: [newWayXo("w1", "woofer")], others: [], crossover: {}, listening: { ...DEFAULT_LISTENING } });
  assert.deepEqual(DEFAULT_STATE.speaker, oneWaySpeaker());
  assert.equal(wayCount(DEFAULT_STATE), 1);
});

test("an old one-way link opens as a one-way speaker, the rest unchanged", () => {
  const s = decodeState(oldLink(DEFAULT_STATE))!;
  assert.equal(wayCount(s), 1);
  assert.equal(s.speaker.ways[0]!.role, "woofer");
  const { speaker: _a, ...a } = s;
  const { speaker: _b, ...b } = DEFAULT_STATE;
  assert.deepEqual(a, b);
});

test("converter: baffle position, a box's front as the baffle, and the linked box", () => {
  const designs = DEFAULT_STATE.designs;
  const old: AppState = {
    ...DEFAULT_STATE,
    baffle: { ...DEFAULT_STATE.baffle, on: true, fromBox: false, x_cm: 9, y_cm: 11 },
    volume: { ...DEFAULT_STATE.volume, shape: "box", link: designs[1]!.id },
  };
  const s = decodeState(oldLink(old))!;
  const w = s.speaker.ways[0]!;
  assert.equal(w.x_cm, 9);
  assert.equal(w.y_cm, 11);
  assert.equal(w.inSpeaker, designs[1]!.id);
  assert.equal(s.baffle.fromBox, true, "a box-shaped cabinet's front is the baffle: a typed size doesn't stay");
  assert.equal(decodeState(oldLink({ ...old, volume: { ...old.volume, shape: "sphere" } }))!.baffle.fromBox, false, "other shapes keep it");
  // Baffle step off: a place that was changed is kept; the starting place did nothing, so it isn't carried.
  const off = decodeState(oldLink({ ...old, baffle: { ...old.baffle, on: false } }))!;
  assert.equal(off.speaker.ways[0]!.x_cm, 9);
  const untouched = decodeState(oldLink({ ...old, baffle: { ...DEFAULT_STATE.baffle, on: false } }))!;
  assert.equal(untouched.speaker.ways[0]!.x_cm, null);
  // A link to no box, or to one that isn't there: no box picked (the first that's on is used).
  const none = decodeState(oldLink({ ...old, volume: { ...old.volume, link: "none" } }))!;
  assert.equal(none.speaker.ways[0]!.inSpeaker, null);
});

test("an old link's passive parts become way 0's crossover parts", () => {
  const passive = { on: true, branches: [{ r: 0.3, l_mH: 1.5 }, {}, {}, {}] };
  const s = decodeState(oldLink({ ...DEFAULT_STATE, passive } as AppState))!;
  assert.deepEqual(s.speaker.ways[0]!.network, partsFromPassive(passive.branches));
  assert.equal("passive" in s, false);
});

test("the block is always written, and links round-trip (way 0's crossover side too)", async () => {
  assert.ok("speaker" in compactState(DEFAULT_STATE));
  const placed: AppState = { ...DEFAULT_STATE, speaker: { ...DEFAULT_STATE.speaker, ways: [{ ...DEFAULT_STATE.speaker.ways[0]!, x_cm: 7, inSpeaker: DEFAULT_STATE.designs[1]!.id }] } };
  assert.deepEqual(decodeState(encodeState(placed)), placed);
  assert.deepEqual(await decodeStateAny(await encodeStateShort(placed)), placed);
  const once = decodeState(encodeState(DEFAULT_STATE))!;
  assert.deepEqual(once, DEFAULT_STATE);
  const short = (await decodeStateAny(await encodeStateShort(DEFAULT_STATE)))!;
  assert.deepEqual(short, DEFAULT_STATE);
  assert.equal(await encodeStateShort(short), await encodeStateShort(DEFAULT_STATE));
});

test("project files and browser saves from before v2 open as one way", () => {
  const { speaker: _sp, ...rest } = DEFAULT_STATE;
  const text = JSON.stringify({ app: "speaker-box-genius", saved: "2026-10-01T00:00:00Z", state: rest });
  const r = readProjectFile(text)!;
  assert.equal(wayCount(r.state), 1);
  assert.deepEqual(readProjectFile(projectJson(r.state))!.state, r.state);
  const saved = openSavedState({ name: "old", savedAt: "2026-10-01", hash: oldLink(DEFAULT_STATE) })!;
  assert.equal(wayCount(saved), 1);
});

test("headless and MCP: a raw request and an old link open as one way; its link keeps the block", async () => {
  const s = stateFromRaw({ driverName: "X" })!;
  assert.equal(wayCount(s), 1);
  const fromOld = (await stateFromLink(`https://speakerboxgenius.com/#${oldLink(DEFAULT_STATE)}`))!;
  assert.equal(wayCount(fromOld), 1);
  const again = (await stateFromLink(await shareLink(fromOld)))!;
  assert.deepEqual(again.speaker, fromOld.speaker);
});

test("removing the last extra way keeps the block; the second way turns the baffle on once", () => {
  const two = ok(addWay({ ...DEFAULT_STATE, baffle: { ...DEFAULT_STATE.baffle, on: false } }, "tweeter", { driverName: "T" }));
  assert.equal(two.state.baffle.on, true);
  const back = removeWay(two.state, 1);
  assert.equal(wayCount(back), 1);
  assert.ok(back.speaker);
  // A third way leaves the baffle as it is.
  const off = { ...two.state, baffle: { ...two.state.baffle, on: false } };
  const three = ok(addWay(off, "mid", { driverName: "M" }));
  assert.equal(three.state.baffle.on, false);
});

test("cabinet size at one way: the box takes the size (keep-volume rule from two ways)", () => {
  const s: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "box", link: DEFAULT_STATE.designs[0]!.id } };
  const r = resizeCabinet(s, { width_cm: 50 }, "below");
  assert.equal(r.note, null);
  assert.equal(r.state.volume.width_cm, 50);
  assert.equal(r.state.speaker.cabinet, undefined);
});
