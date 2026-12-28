// #587: other crossovers kept beside the one in use, and Before tune.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Part } from "@sbg/engine";
import { addWay, canonical, removeWay, setCrossover, setWayXo, viewOf, type Variant } from "../src/speaker.ts";
import { compactState, decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../src/state.ts";
import { cleanEvent } from "../src/telemetrySchema.ts";
import { afterDelete, applied, BEFORE, canSave, deleteVariant, keepBefore, nameInUse, onlyInUse, otherVariants, savedWithOtherWays, saveVariant, switchVariant } from "../src/variants.ts";
import { demoTwoWay } from "./tuneSpeakers.ts";

const cap = (C: number): Part[] => [{ pos: "series", kind: "C", C }];
const coil = (L: number): Part[] => [{ pos: "series", kind: "L", L, rL: 0.3 }];
const base = async (): Promise<AppState> => setCrossover(setWayXo(setWayXo((await demoTwoWay()).state, 0, { network: coil(1) }), 1, { network: cap(10), invert: true, level_db: -2 }), { preset: "LR2", points: [2000], goal: "flat", snap: "E12", ampW: 200 });
const tweeter = (s: AppState, C: number) => setWayXo(s, 1, { network: cap(C) });
const c1 = (s: AppState | Variant) => ("speaker" in s ? canonical(s).speaker.ways[1]!.network : s.ways[Object.keys(s.ways)[1]!]!.network)[0]!.C;
const names = (s: AppState) => [nameInUse(s), ...otherVariants(s).map((v) => v.name)];

test("save, edit, switch: each keeps its own parts, levels, polarity and settings; Snap values and the amplifier stay the speaker's", async () => {
  const a = await base();
  assert.deepEqual(names(a), ["Variant 1"]);
  let s = saveVariant(a);
  assert.deepEqual(names(s), ["Variant 2", "Variant 1"]);
  assert.equal(c1(s), 10, "a copy: the same parts");
  s = setCrossover(setWayXo(tweeter(s, 22), 1, { invert: false }), { preset: "LR4", points: [3000], goal: undefined, snap: "E24" });
  const back = switchVariant(s, "Variant 1");
  assert.deepEqual(names(back), ["Variant 1", "Variant 2"]);
  assert.deepEqual(canonical(back).speaker.ways[1], canonical(a).speaker.ways[1]);
  assert.deepEqual(canonical(back).speaker.crossover, { preset: "LR2", points: [2000], goal: "flat", snap: "E24", ampW: 200 });
  const again = switchVariant(back, "Variant 2");
  assert.equal(c1(again), 22);
  assert.equal(canonical(again).speaker.crossover.goal, undefined);
  assert.deepEqual(switchVariant(back, "Variant 9"), canonical(back));
});

test("four can be saved; deleting goes to the next, and the last one leaves the project as before variants", async () => {
  const a = await base();
  let s = a;
  for (let k = 0; k < 4; k++) s = tweeter(saveVariant(s), 20 + k);
  assert.deepEqual(names(s), ["Variant 5", "Variant 1", "Variant 2", "Variant 3", "Variant 4"]);
  assert.ok(!canSave(s));
  assert.deepEqual(names(saveVariant(s)), names(s));
  s = switchVariant(s, "Variant 2");
  assert.equal(afterDelete(s), "Variant 3");
  s = deleteVariant(s);
  assert.deepEqual(names(s), ["Variant 3", "Variant 1", "Variant 4", "Variant 5"]);
  // The free number is used again.
  assert.equal(nameInUse(saveVariant(s)), "Variant 2");
  s = deleteVariant(deleteVariant(deleteVariant(s)));
  assert.equal(canonical(s).speaker.variants, undefined);
  assert.deepEqual(canonical(deleteVariant(a)), canonical(a));
});

test("Before tune: the parts from before a tune, replaced by the next; nothing kept with no parts before or the same after", async () => {
  const a = await base();
  const one = keepBefore(a, tweeter(a, 15));
  assert.deepEqual(names(one), ["Variant 1", BEFORE]);
  assert.equal(c1(otherVariants(one)[0]!), 10);
  const two = keepBefore(one, tweeter(one, 18));
  assert.deepEqual([names(two), c1(otherVariants(two)[0]!)], [["Variant 1", BEFORE], 15]);
  assert.equal(keepBefore(a, a), a);
  const empty = setWayXo(setWayXo(a, 0, { network: [] }), 1, { network: [] });
  assert.equal(canonical(keepBefore(empty, a)).speaker.variants, undefined);
  // Gone back to it, and tuned from there: the new parts are a variant of their own.
  const there = switchVariant(two, BEFORE);
  assert.deepEqual(names(there), [BEFORE, "Variant 1"]);
  assert.deepEqual(names(saveVariant(there)), ["Variant 2", "Variant 1", BEFORE]);
  const from = keepBefore(there, tweeter(there, 33));
  assert.deepEqual([names(from), c1(from), c1(otherVariants(from)[1]!)], [["Variant 2", "Variant 1", BEFORE], 33, 15]);
});

test("back to Before tune and built from there, many times: every crossover is still there after a reload", async () => {
  let s = await base();
  for (let k = 0; k < 4; k++) s = tweeter(saveVariant(s), 20 + k);
  s = keepBefore(s, tweeter(s, 30));
  for (let k = 0; k < 10; k++) {
    const there = switchVariant(s, BEFORE);
    s = keepBefore(there, tweeter(there, 40 + k));
  }
  assert.equal(otherVariants(s).length, 15);
  assert.deepEqual(decodeState(encodeState(s))!.speaker.variants, canonical(s).speaker.variants);
});

test("ways added and removed: the parts of a removed way go, a new way keeps its own, and the variant is marked either way", async () => {
  const s = saveVariant(await base());
  const three = addWay(s, "mid");
  assert.ok(typeof three !== "string");
  const v = otherVariants(three.state)[0]!;
  assert.ok(savedWithOtherWays(three.state, v) && !savedWithOtherWays(s, otherVariants(s)[0]!));
  const mid = setWayXo(three.state, 1, { network: cap(47) });
  const back = applied(setCrossover(mid, { points: [400, 3000] }), v);
  assert.deepEqual(back.speaker.ways[1]!.network, cap(47));
  assert.deepEqual(back.speaker.ways[2]!.network, cap(10));
  assert.equal(back.speaker.crossover.points, undefined, "its points were between other ways");
  const kept = saveVariant(mid);
  const gone = removeWay(kept, 1);
  const w = otherVariants(gone).at(-1)!;
  assert.ok(Object.keys(w.ways).length === 2 && savedWithOtherWays(gone, w));
  // A way added later may get the removed one's id: it doesn't get its parts.
  const again = addWay(gone, "mid");
  assert.ok(typeof again !== "string");
  assert.deepEqual(applied(again.state, w).speaker.ways[1]!.network, []);
});

test("links and projects carry them all, onlyInUse none; a project without any encodes as before", async () => {
  const a = await base();
  const s = keepBefore(tweeter(saveVariant(a), 22), tweeter(saveVariant(a), 27));
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    assert.deepEqual(back.speaker.variants, canonical(s).speaker.variants);
    assert.deepEqual(names(back), ["Variant 2", "Variant 1", BEFORE]);
  }
  // What Build's printed QR code carries: Build holds the speaker as one way's view.
  assert.equal((await decodeStateAny(await encodeStateShort(onlyInUse(viewOf(s, 1)))))!.speaker.variants, undefined);
  const lean = onlyInUse(s);
  assert.equal(encodeState(lean), encodeState(tweeter(a, 27)));
  assert.ok(!("variants" in (compactState(a).speaker as object)));
  assert.ok((await encodeStateShort(s)).length > (await encodeStateShort(lean)).length);
});

test("a broken or hand-edited link opens: bad variants, parts, names and ways are left out", async () => {
  const s = saveVariant(await base());
  const [w1, w2] = canonical(s).speaker.ways.map((w) => w.id) as [string, string];
  const read = (variants: unknown) => {
    const raw = compactState(s) as { speaker: Record<string, unknown> };
    const at = { ...s, speaker: { ...s.speaker, variants } } as unknown as AppState;
    void raw;
    return decodeState(encodeState(at))!;
  };
  const ok = { network: cap(5), level_db: 0, invert: false };
  for (const bad of [null, 7, "x", [], {}, { saved: 3 }, { saved: [null, {}, { ways: {} }, { ways: { nope: ok } }] }, { before: { ways: { [w1]: { network: "C" } } } }]) assert.equal(read(bad).speaker.variants, undefined, JSON.stringify(bad));
  const many = Array.from({ length: 80 }, () => ({ name: "  Same name that is far too long for a menu row  ", ways: { [w1]: ok, [w2]: { network: [...cap(5), { kind: "X" }, ...Array(30).fill(cap(1)[0])], level_db: 900, invert: 1 }, w99: ok }, crossover: { goal: "flat", snap: "E12", evil: 1 }, extra: 1 }));
  const v = read({ name: 4, saved: many }).speaker.variants!;
  assert.equal(v.name, "Variant 1");
  assert.equal(v.saved.length, 50);
  assert.equal(new Set([v.name, ...v.saved.map((x) => x.name)]).size, 51);
  assert.ok(v.saved.every((x) => x.name.length <= 24));
  const x = v.saved[0]!;
  assert.deepEqual([Object.keys(x.ways), Object.keys(x.crossover), Object.keys(x)], [[w1, w2], ["goal"], ["name", "ways", "crossover"]]);
  assert.deepEqual([x.ways[w2]!.network.length, x.ways[w2]!.level_db, x.ways[w2]!.invert], [11, 0, false]);
});

test("the usage event: what was done and how many are saved", () => {
  const p = cleanEvent({ event: "variant_used", properties: { action: "switch", saved: 2, name: "Variant 1" } }, true)!.properties!;
  assert.deepEqual([p.action, p.name], ["switch", undefined]);
  assert.ok(p.saved !== undefined);
});
