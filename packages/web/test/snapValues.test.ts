// #586: Snap values. A series picked on the Parts list; values typed or made for you land on it, the rest only on Snap all.
import { test } from "node:test";
import assert from "node:assert/strict";
import { offSeries, roundE, snapCoil, snapPart, snapValue, stepSold, tune, withoutPad, type Part, type Series } from "@sbg/engine";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { setCrossover, setWaysXo } from "../src/speaker.ts";
import { partsList, roundPart } from "../src/partsList.ts";
import { heldParts, levelPatches, plainStart, snapOf, startPatches } from "../src/startingPoint.ts";
import { decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../src/state.ts";
import { cleanEvent } from "../src/telemetrySchema.ts";
import { tuneInput } from "../src/tuneXo.ts";
import { demoTwoWay } from "./tuneSpeakers.ts";

const values = (net: readonly Part[]) => net.flatMap((p) => (["R", "L", "C"] as const).flatMap((k) => (p[k] ? [[p[k]!, k] as const] : [])));

test("a part on the series: resistors and capacitors on it, coils on the sizes coils come in, the DCR with the coil", () => {
  assert.deepEqual(snapPart({ pos: "series", kind: "C", C: 17.4 }, "E24"), { pos: "series", kind: "C", C: 18 });
  assert.deepEqual(snapPart({ pos: "series", kind: "C", C: 17.4, rating: 250, off: true }, "E48"), { pos: "series", kind: "C", C: 17.8, rating: 250, off: true });
  // 0.93 mH: 0.9, on neither side of a step; under 0.3 mH and over 1 mH the E12 sizes.
  assert.deepEqual([0.93, 0.21, 1.27, 0.96].map(snapCoil), [0.9, 0.22, 1.2, 1]);
  assert.deepEqual(snapPart({ pos: "series", kind: "L", L: 7.22, rL: 1.47 }, "E48"), { pos: "series", kind: "L", L: 6.8, rL: 1.42 });
  assert.equal(snapPart({ pos: "series", kind: "L", L: 6.8, rL: 1.477 }, "E12").rL, 1.477, "a coil that stays keeps its DCR");
  // A baffle step part has no capacitor: still none.
  assert.equal(snapPart({ pos: "series", kind: "RLCp", R: 4.5, L: 0.47, rL: 0.3, C: 0 }, "E12").C, 0);
  assert.equal(offSeries([{ pos: "series", kind: "L", L: 0.93, rL: 0.4 }, { pos: "shunt", kind: "RC", R: 6.8, C: 17.4 }, { pos: "series", kind: "RLCp", R: 4.7, L: 0.5, rL: 0.3, C: 0 }], "E12"), 2);
});

test("an empty, zero or negative entry isn't put on the series", () => {
  for (const series of ["E12", "E24", "E48"] as Series[])
    for (const k of ["R", "L", "C"] as const) assert.deepEqual([0, -4.7].map((v) => snapValue(v, k, series)), [0, -4.7], `${series} ${k}`);
  assert.deepEqual(snapPart({ pos: "series", kind: "C" }, "E24"), { pos: "series", kind: "C" });
  assert.equal(offSeries([{ pos: "series", kind: "C" }, { pos: "series", kind: "R", R: 0 }], "E12"), 0);
});

test("the arrow keys walk the series from any value", () => {
  assert.deepEqual([stepSold(17.4, "C", "E24", 1), stepSold(17.4, "C", "E24", -1)], [18, 16]);
  assert.deepEqual([stepSold(18, "C", "E24", 1), stepSold(18, "C", "E24", -1)], [20, 16]);
  assert.deepEqual([stepSold(10, "R", "E48", 1), stepSold(10, "R", "E48", -1)], [10.5, 9.53]);
  // Over a whole decade, up and down: every one of E48's 48 values once, and back where it started.
  const walk = (from: number, dir: 1 | -1) => Array.from({ length: 48 }).reduce<number[]>((v) => [...v, stepSold(v.at(-1)!, "R", "E48", dir)], [from]);
  const up = walk(1, 1);
  assert.deepEqual([new Set(up).size, up[1], up[47], up[48]], [49, 1.05, 9.53, 10]);
  assert.deepEqual(walk(10, -1).reverse(), up);
  assert.deepEqual([stepSold(0.93, "L", "E48", 1), stepSold(0.93, "L", "E48", -1), stepSold(1, "L", "E12", 1)], [1, 0.9, 1.2]);
});

test("the setting: absent or unknown is off, and both link forms carry it; a link without it stays as it was", async () => {
  const { state } = await demoTwoWay();
  assert.equal(snapOf(state), undefined);
  assert.equal(snapOf(setCrossover(state, { snap: "E96" })), undefined);
  const s = setCrossover(state, { snap: "E24" });
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    assert.equal(snapOf(back), "E24");
    assert.deepEqual(back.speaker.ways.map((w) => w.network), s.speaker.ways.map((w) => w.network));
  }
  // Switched off again it leaves nothing behind.
  assert.equal(encodeState(setCrossover(s, { snap: undefined })), encodeState(state));
});

test("what the app makes lands on the series: the starting point with its Zobels and baffle step, Match levels' pads and the tune; off, all as before", async () => {
  const sp = await demoTwoWay();
  const sim = (s: AppState) => simulateSpeaker(s, { file: sp.file, angles: [] });
  const r = sim(sp.state);
  const make = (s: AppState) => startPatches(s, r, { ...plainStart(s, r), zobels: true, bsc: true }, sim);
  const plain = make(sp.state);
  assert.ok(offSeries(plain.flatMap((p) => p.network!), "E24") > 0, "exact textbook values with it off");
  for (const series of ["E12", "E24", "E48"] as Series[]) {
    const s = setCrossover(sp.state, { snap: series });
    const start = make(s);
    // The same parts, each value on the nearest one sold.
    start.forEach((p, i) => assert.deepEqual(withoutPad(p.network!).map((x) => [x.pos, x.kind]), withoutPad(plain[i]!.network!).map((x) => [x.pos, x.kind])));
    const matched = levelPatches(setWaysXo(s, start), r, sim).map((p) => p!.network);
    const tuned = tune(tuneInput(s, r, start, "flat", sp.file)).networks;
    for (const [what, nets] of [["start", start.map((p) => p.network!)], ["matched", matched], ["tuned", tuned]] as const) {
      assert.equal(offSeries(nets.flat(), series), 0, `${series} ${what}`);
      for (const [v, k] of values(nets.flat())) assert.equal(v, k === "L" ? snapCoil(v) : roundE(v, series));
    }
    // The card reads the baffle step back from the snapped part.
    assert.ok(Math.abs(heldParts(setWaysXo(s, start), r, 4).bscDb - 4) < 0.5);
  }
  assert.equal(snapValue(0, "C", "E12"), 0);
});

test("the usage event: the key and the series' name, nothing else", () => {
  const p = (series: string) => cleanEvent({ event: "setting_changed", properties: { key: "snap_values", series, value: 18 } }, true)!.properties!;
  assert.deepEqual([p("E24").key, p("E24").series, p("E24").value], ["snap_values", "E24", undefined]);
  assert.equal(p("off").series, "off");
  assert.notEqual(p("17.4").series, "17.4");
});

test("a coil just under 0.3 mH goes to 0.3, not past it to 0.33 (#1943)", () => {
  assert.deepEqual([0.27, 0.29, 0.2986, 0.2999, 0.3].map(snapCoil), [0.27, 0.27, 0.3, 0.3, 0.3]);
  // Every size stays itself.
  for (const v of [0.22, 0.27, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.5]) assert.equal(snapCoil(v), v);
});

test("a locked part keeps its value on Snap all, and the Parts list shows it as it is (#1943)", async () => {
  const locked: Part = { pos: "series", kind: "C", C: 17.4, lock: true };
  assert.deepEqual(roundPart(locked, "E24"), locked);
  assert.equal(roundPart({ pos: "series", kind: "C", C: 17.4 }, "E24").C, 18);
  const { state } = await demoTwoWay();
  const nets: Part[][] = [[], [locked, { pos: "shunt", kind: "L", L: 0.93, rL: 0.4 }, { pos: "shunt", kind: "RC", R: 6.9, C: 17.4 }]];
  const rows = partsList(simulateSpeaker(setWaysXo(state, nets.map((network) => ({ network }))), { file: () => null, angles: [] }), nets, 50, "E24");
  assert.equal(rows[0]!.value, "17.4 µF");
  // The rows marked "(exact …)", which is what the line above the list counts: one for the Zobel's two values.
  assert.deepEqual(rows.map((r) => r.rounded), [false, true, true]);
});
