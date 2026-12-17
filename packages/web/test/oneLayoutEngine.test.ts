// One layout (#727, step #729): a way's own charts run its driver through its crossover parts, at
// any number of ways. An old link's passive filter and the same parts as a network give the same
// result; an empty network changes nothing; System's excursion check sees what the way's charts show.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "@sbg/engine";
import { addWay, partsFromPassive, setWayXo, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, compactState, decodeState, type AppState } from "../src/state.ts";
import { driverInputOf, enclosureOf, lossesFor, runDesigns, simOptionsOf, solveDriver, vbOf, wayNetworkOf, enclosureOptsOf, switchDrive } from "../src/sim.ts";
import { wayExcursions } from "../src/speakerSim.ts";

const ok = <T>(r: T | string): T => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
const run = (s: AppState) => runDesigns(s, solveDriver(s));
const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  assert.equal(a.length, b.length);
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!));
  return m;
};

/** A series coil with its DCR and a cap across: the parts the Signal tab's Passive card makes. */
const BRANCHES = [{ r: 0.4, l_mH: 1.8 }, { c_uF: 22 }, {}, {}];

test("an old link's passive filter and the same parts as way 1's network give the same charts", () => {
  const raw = JSON.parse(JSON.stringify(compactState(DEFAULT_STATE)));
  delete raw.speaker;
  raw.passive = { on: true, branches: BRANCHES };
  const viaPassive = decodeState(`s=${Buffer.from(JSON.stringify(raw)).toString("base64url")}`)!;
  const parts = partsFromPassive(BRANCHES);
  assert.ok(parts.length >= 2);
  const viaNetwork = setWayXo(DEFAULT_STATE, 0, { network: parts });
  assert.deepEqual(viaPassive.speaker.ways[0]!.network, parts);
  const a = run(viaPassive);
  const b = run(viaNetwork);
  assert.equal(a.length, b.length);
  for (let k = 0; k < a.length; k++) {
    assert.ok(maxDiff(a[k]!.result.spl, b[k]!.result.spl) <= 1e-9, `${a[k]!.label} SPL`);
    assert.ok(maxDiff(a[k]!.result.excursionMm, b[k]!.result.excursionMm) <= 1e-9, `${a[k]!.label} excursion`);
    assert.ok(maxDiff(a[k]!.result.impedanceOhm, b[k]!.result.impedanceOhm) <= 1e-9, `${a[k]!.label} impedance`);
  }
  // And the drive in volts is worked out through the same parts.
  assert.deepEqual(switchDrive(viaPassive, "volts").volts, switchDrive(viaNetwork, "volts").volts);
});

test("no parts, or only switched-off parts: the charts are exactly as before", () => {
  const before = run(DEFAULT_STATE);
  const off = setWayXo(DEFAULT_STATE, 0, { network: partsFromPassive(BRANCHES).map((p) => ({ ...p, off: true })) });
  assert.equal(wayNetworkOf(off), null);
  const after = run(off);
  for (let k = 0; k < before.length; k++) assert.equal(maxDiff(before[k]!.result.spl, after[k]!.result.spl), 0);
});

test("the network is built once per parts list", () => {
  const s = setWayXo(DEFAULT_STATE, 0, { network: partsFromPassive(BRANCHES) });
  assert.equal(wayNetworkOf(s), wayNetworkOf({ ...s, volts: 7 }));
});

test("a multi-way way's charts include its crossover; System's excursion check matches them", () => {
  let s = ok(addWay(DEFAULT_STATE, "tweeter", { driverName: "T", designs: [] })).state;
  // A 2nd-order low-pass on the woofer.
  s = setWayXo(s, 0, { network: [{ pos: "series", kind: "L", L: 4.7, rL: 0.35 }, { pos: "shunt", kind: "C", C: 47 }] });
  const woofer = viewOf(s, 0);
  const bare = run({ ...woofer, speaker: { ...woofer.speaker, ways: woofer.speaker.ways.map((w) => ({ ...w, network: [] })) } });
  const through = run(woofer);
  const k = through[0]!.result;
  const hi = k.freq.length - 1;
  assert.ok(k.spl[hi]! < bare[0]!.result.spl[hi]! - 6, `the low-pass cuts the woofer at ${Math.round(k.freq[hi]!)} Hz`);
  // The excursion the System view checks is the same simulation as the way's.
  const solved = solveDriver(woofer);
  const d = woofer.designs.find((x) => x.on)!;
  const vb = vbOf(woofer, d);
  const direct = simulate(driverInputOf(woofer, solved), enclosureOf(d, vb, lossesFor(woofer, d), woofer.volume.wall_mm, woofer.volume, enclosureOptsOf(woofer)), {
    ...simOptionsOf(woofer),
    fMin: 10,
    fMax: 20000,
    points: 400,
    powerBreakdown: false,
    passive: null,
    network: wayNetworkOf(woofer),
  });
  const sys = wayExcursions(s)[0]!;
  assert.ok(sys.pctXmax);
  assert.ok(maxDiff(sys.pctXmax!, direct.excursionMm.map((mm) => (100 * mm) / woofer.xmax_mm)) <= 1e-9);
});
