// #1713: Match levels counts every driver of a way. #1719 item 1: the Crossover card's Zobels and
// Baffle step switches read what the networks hold, so Build crossover keeps them after a reload.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bandLevel } from "@sbg/engine";
import { forgetWishedParts, madeStepsOf, rememberStep, settleWishedParts, setWishedParts, wishedPartsOf } from "../src/checksSystem.ts";
import { bscDbOf, bscPart, isBsc, isStartingPoint, isZobel } from "../src/crossoverPreset.ts";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, canonical, setWaysXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { crossoverPoints, halfWaysOf, heldParts, levelPatches, plainStart, levelChanges, shownLevel, startNetworks, startPatches } from "../src/startingPoint.ts";
import { decodeStateAny, DEFAULT_STATE, encodeStateShort, type AppState } from "../src/state.ts";
import { wayBand, wayLevel } from "../src/wayLevel.ts";

const drv = (p: string) => driverFromRecord(p, JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")));
const sim = (s: AppState) => simulateSpeaker(s, { file: () => null });

function twoWay(drivers: number): AppState {
  const base = { ...DEFAULT_STATE, drivers, settings: { ...DEFAULT_STATE.settings, rg: 0 } };
  const r = addWay(base, "tweeter", newWayFields(base, drv("sb-acoustics/sb29rdac-c000-4"), "none", 1));
  if (typeof r === "string") throw new Error(r);
  return r.state;
}

for (const n of [1, 2, 4])
  test(`Match levels brings a way of ${n} driver${n > 1 ? "s" : ""} level with the tweeter, as System's chart draws them`, () => {
    let s = twoWay(n);
    s = setWaysXo(s, startPatches(s, sim(s), plainStart(s, sim(s))));
    const points = crossoverPoints(s, sim(s));
    s = setWaysXo(s, levelPatches(s, sim(s)));
    const r = sim(s);
    const at = r.ways.map((w, i) => bandLevel(r.f, w.h!, ...wayBand(i, points, w.fs, halfWaysOf(s))));
    // (A cone sits a little behind the tweeter: up to 0.3 dB by distance alone.)
    assert.ok(Math.abs(at[0]! - at[1]!) <= 0.3, at.map((v) => v.toFixed(2)).join(" / "));
    // Pressed again: the same.
    const ways = canonical(s).speaker.ways;
    assert.deepEqual(levelPatches(s, r).map((p) => [p?.network, p?.level_db]), ways.map((w) => [w.network, w.level_db]));
  });

test("#1866: with coils heated by the drive Match levels leaves the ways level as they play, and a second press moves nothing", () => {
  // The nightly matrix's speaker: two mid-basses louder than the tweeter, so it is their coils that cool.
  const mid = drv("redcatt/121find-8ohm");
  const base: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, mid, "sealed", 2), drive: "watts", power: 100, settings: { ...DEFAULT_STATE.settings, rg: 0, coilMode: "heated" } };
  const added = addWay(base, "tweeter", newWayFields(base, drv("sb-acoustics/sb26stcn-c000-4"), "none", 1));
  if (typeof added === "string") throw new Error(added);
  const s = setWaysXo(added.state, startPatches(added.state, sim(added.state), plainStart(added.state, sim(added.state))));
  const apart = (patches: ReturnType<typeof levelPatches>) => {
    const t = setWaysXo(s, patches);
    const r = sim(t);
    const xo = canonical(t).speaker.ways;
    const at = r.ways.map((w, i) => wayLevel(r.f, w, xo[i]!.network, ...wayBand(i, crossoverPoints(t, r), w.fs, halfWaysOf(t))) + xo[i]!.level_db);
    return Math.abs(at[0]! - at[1]!);
  };
  const once = apart(levelPatches(s, sim(s)));
  assert.ok(once > 0.15, `measured once, the ways are ${once.toFixed(2)} dB apart`);
  const matched = levelPatches(s, sim(s), sim);
  assert.ok(apart(matched) <= 0.1, `${apart(matched).toFixed(2)} dB apart`);
  const t = setWaysXo(s, matched);
  assert.deepEqual(levelPatches(t, sim(t), sim), matched);
});

test("#1875: the Match levels toast says how far each Level field moves, also with a coil that cools as it is turned down", () => {
  const mid = drv("redcatt/121find-8ohm");
  const base: AppState = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, mid, "sealed", 2), drive: "watts", power: 400, settings: { ...DEFAULT_STATE.settings, rg: 0, coilMode: "heated" } };
  const added = addWay(base, "tweeter", newWayFields(base, drv("sb-acoustics/sb26stcn-c000-4"), "none", 1));
  if (typeof added === "string") throw new Error(added);
  const s = setWaysXo(added.state, startPatches(added.state, sim(added.state), plainStart(added.state, sim(added.state))));
  const patches = levelPatches(s, sim(s), sim);
  const t = setWaysXo(s, patches);
  const fields = (x: AppState) => canonical(x).speaker.ways.map((_, i) => shownLevel(x, sim(x), i));
  const [before, after] = [fields(s), fields(t)];
  const want = after.map((v, i) => Math.round((v - before[i]!) * 10) / 10);
  assert.deepEqual(levelChanges(s, sim(s), patches, sim), want);
  // Read with the impedance from before the match it says something else (what this fixes).
  assert.notDeepEqual(levelChanges(s, sim(s), patches), want);
  // Matched: nothing left to say.
  assert.deepEqual(levelChanges(t, sim(t), levelPatches(t, sim(t), sim), sim), [0, 0]);
});

test("after a link or a reload the switches still show the Zobels and the baffle step, and Build crossover keeps them", async () => {
  let s = twoWay(1);
  const start = { ...plainStart(s, sim(s)), zobels: true, bsc: true, bscDb: 3 };
  s = setWaysXo(s, startPatches(s, sim(s), start));
  const back = (await decodeStateAny(await encodeStateShort(s)))!;
  const r = sim(back);
  const held = heldParts(back, r, 4);
  assert.deepEqual(held, { zobels: true, bsc: true, bscDb: 3 });
  // Still a starting point, so the card stays live; applying it again keeps every part.
  const now = { ...plainStart(back, r), ...held };
  const nets = canonical(back).speaker.ways.map((w) => w.network);
  assert.ok(isStartingPoint(nets, startNetworks(back, r, now)));
  const again = startPatches(back, r, now).map((p) => p.network!);
  assert.ok(again[1]!.some(isZobel));
  assert.ok(again.some((net) => net.some(isBsc)));
  // A plain starting point holds neither.
  const plain = setWaysXo(s, startPatches(s, sim(s), plainStart(s, sim(s))));
  assert.deepEqual(heldParts(plain, sim(plain), 4), { zobels: false, bsc: false, bscDb: 4 });
});

test("a part switched off isn't held; a baffle step's dB comes back from its resistor", () => {
  let s = twoWay(1);
  s = setWaysXo(s, startPatches(s, sim(s), { ...plainStart(s, sim(s)), zobels: true }));
  const off = setWaysXo(s, canonical(s).speaker.ways.map((w) => ({ network: w.network.map((p) => (isZobel(p) ? { ...p, off: true } : p)) })));
  assert.equal(heldParts(off, sim(off), 4).zobels, false);
  for (const z of [3.2, 5.6, 8, 11.3])
    for (const db of [1, 2, 3, 4, 5, 6]) {
      const part = bscPart(400, db, z)!;
      assert.equal(bscDbOf(part, z, db), db);
      const read = bscDbOf(part, z, 0.1);
      assert.ok(Math.abs(read - db) <= 0.5, `${z} Ω, ${db} dB reads ${read}`);
    }
});

test("a switch waits for Build crossover only until the networks agree with it, and never in another project", () => {
  const s = twoWay(1);
  forgetWishedParts();
  // Zobels off on a network that has them: waits. Taken out by hand: done, so Undo shows them again.
  setWishedParts(s, { zobels: false, stepDb: 3 });
  assert.deepEqual(wishedPartsOf(s, { zobels: true, bsc: false }), { zobels: false, stepDb: 3 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: false }), { stepDb: 3 });
  assert.deepEqual(wishedPartsOf(s, { zobels: true, bsc: false }), { stepDb: 3 });
  // A step typed with the switch still waiting goes once the part is there, and is kept for the next one while there is none.
  setWishedParts(s, { bsc: true, bscDb: 3, stepDb: 4 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: false }), { bsc: true, bscDb: 3, stepDb: 4 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: true }), { stepDb: 4 });
  setWishedParts(s, { bsc: false, bscDb: 3, stepDb: 4 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: false }), { stepDb: 3 });
  // A step typed for a part that is there waits for Build crossover.
  setWishedParts(s, { bscDb: 3, stepDb: 4 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: true }), { bscDb: 3, stepDb: 4 });
  // Another project whose ways have the same ids.
  setWishedParts(s, { zobels: false });
  forgetWishedParts();
  assert.deepEqual(wishedPartsOf(twoWay(2), { zobels: true, bsc: false }), {});
});

test("#1734: the Step stays as typed when the woofer's impedance changes, and Build crossover makes the part for it again", () => {
  forgetWishedParts();
  let s = twoWay(1);
  const start = { ...plainStart(s, sim(s)), bsc: true, bscDb: 5 };
  const nets = startNetworks(s, sim(s), start);
  rememberStep(s, nets, 5);
  s = setWaysXo(s, startPatches(s, sim(s), start));
  // Two woofers in parallel: the same part, half the impedance.
  const two = { ...s, drivers: 2 };
  const r = sim(two);
  assert.notEqual(heldParts(two, r, 5).bscDb, 5, "read from the part alone it moves");
  const held = heldParts(two, r, 5, madeStepsOf(two));
  assert.equal(held.bscDb, 5);
  const part = (n: ReturnType<typeof startNetworks>) => n.flat().find(isBsc)!;
  assert.ok(part(startNetworks(two, r, { ...start, ...held })).R! < part(nets).R!, "Build crossover: a smaller resistor for the lower impedance");
  // A part made for another step shows its own (an Undo), and another project's parts don't count.
  const at2 = setWaysXo(s, startPatches(s, sim(s), { ...start, bscDb: 2 }));
  assert.equal(heldParts(at2, sim(at2), 5, madeStepsOf(at2)).bscDb, 2);
  forgetWishedParts();
  assert.deepEqual(madeStepsOf(two), []);
});

test("#1732: once the parts are a starting point again, nothing asked for during the edits by hand waits", () => {
  const s = twoWay(1);
  forgetWishedParts();
  setWishedParts(s, { zobels: true, bsc: false, bscDb: 3, stepDb: 4, byHand: true });
  assert.deepEqual(settleWishedParts(s), { stepDb: 4 });
  assert.deepEqual(wishedPartsOf(s, { zobels: false, bsc: true }), { stepDb: 4 });
});
