/**
 * Fixes from the 26 Nov 3-way walkthrough (#541–#545, #550, #552), checked where they're logic.
 * (#541 and #552 are markup: the volume panel is keyed by way and linked design; the offset hint.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dimensionsFor, volumeFor } from "../src/sim.ts";
import { excursionPeakText } from "../src/speakerSim.ts";
import { coilCore, driverShares, speakerLimit } from "../src/partsList.ts";
import { shareSubtitle, shareTitle } from "../src/formats/csv.ts";
import { addWay, setCrossover } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import type { SpeakerResult } from "../src/speakerSim.ts";

test("#542: sizing for a ported design counts its port, so linking it keeps its volume", () => {
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented");
  assert.ok(vented, "the default project has a ported design");
  const aim = Math.round(vented.vb_l * 10) / 10;
  const dims = dimensionsFor(DEFAULT_STATE, vented, aim)!;
  const linked = { ...DEFAULT_STATE, volume: { ...dims, link: vented.id } };
  // Within the millimetre rounding of the sizes (0.11 L on this 60 L box; it was 1.1 L short).
  assert.ok(Math.abs(volumeFor(linked, vented).net_l - aim) <= 0.2, `${volumeFor(linked, vented).net_l} vs ${aim}`);
  // Before the fix the size came from the panel's own (empty) port fields: short by the port.
  const own = dimensionsFor(DEFAULT_STATE, undefined, aim)!;
  assert.ok(volumeFor({ ...DEFAULT_STATE, volume: own }, vented).net_l < aim - 0.5);
});

test("#543: the excursion warning names the cause the network has", () => {
  const cap = excursionPeakText("Tweeter", 1.3, 1500, [{ pos: "series", kind: "C", C: 6.8 }]);
  assert.match(cap, /series capacitor ringing/);
  const lowPass = excursionPeakText("Woofer", 1.3, 70, [
    { pos: "series", kind: "L", L: 2.2, rL: 0.6 },
    { pos: "shunt", kind: "C", C: 15 },
    { pos: "series", kind: "L", L: 0.5, rL: 0.3 },
    { pos: "shunt", kind: "C", C: 4.7 },
  ]);
  assert.doesNotMatch(lowPass, /capacitor/);
  assert.match(lowPass, /^Woofer: the network makes the cone move 1\.3 × more at 70 Hz .*DCR/);
});

test("#544: air-core coils except big woofer coils", () => {
  assert.equal(coilCore({ pos: "shunt", kind: "L", L: 0.21 }, "tweeter"), "air");
  assert.equal(coilCore({ pos: "series", kind: "L", L: 3.3 }, "mid"), "air");
  assert.equal(coilCore({ pos: "series", kind: "L", L: 0.8 }, "woofer"), "air");
  assert.equal(coilCore({ pos: "series", kind: "L", L: 2.7 }, "woofer"), "iron");
  assert.equal(coilCore({ pos: "series", kind: "L", L: 1.5 }, "midbass"), "iron");
});

function threeWay(): AppState {
  const one = addWay(DEFAULT_STATE, "tweeter", { driverName: "SB26STCN-C000-4" });
  assert.ok(typeof one !== "string");
  const two = addWay(one.state, "mid", { driverName: "SB12NRXF25-8" });
  assert.ok(typeof two !== "string");
  return { ...two.state, driverName: "SB17NRX2C35-8" };
}

test("#545: shares of a multi-way speaker name every way, their boxes and the crossover", () => {
  const s = setCrossover(threeWay(), { preset: "LR4", points: [290, 1800] });
  assert.equal(shareTitle(s), "3-way: SB17NRX2C35-8 · SB12NRXF25-8 · SB26STCN-C000-4");
  const sub = shareSubtitle(s);
  assert.match(sub, /Woofer .* L/);
  assert.match(sub, /Mid /);
  assert.match(sub, /Tweeter /);
  assert.match(sub, /LR4 crossover at 290 Hz \/ 1\.8 kHz$/);
  // One way: as before.
  assert.equal(shareTitle(DEFAULT_STATE), DEFAULT_STATE.driverName);
});

test("#550: one amplifier for the speaker; its rated power is where the first way reaches its own", () => {
  // 8 Ω banks, no networks: 1 W of amplifier (into 8 Ω) puts 1 W into each way.
  const f = Array.from({ length: 200 }, (_, i) => 20 * 1000 ** (i / 199));
  const flat = f.map(() => ({ re: 8, im: 0 }));
  const result = { f, ways: [{ zBank: flat }, { zBank: flat }] } as unknown as SpeakerResult;
  const shares = driverShares(result, [[], []]);
  assert.ok(Math.abs(shares[0]! - 1) < 1e-9);
  // A 6 dB pad (series 8 Ω) on the second way: a quarter of the power.
  const padded = driverShares(result, [[], [{ pos: "series", kind: "R", R: 8 }]]);
  assert.ok(Math.abs(padded[1]! - 0.25) < 1e-9);
  // Woofer rated 60 W, tweeter 30 W behind the pad: the woofer reaches its rating first (60 W).
  const a = speakerLimit(padded, [60, 30])!;
  assert.equal(a.way, 0);
  assert.ok(Math.abs(a.watts - 60) < 1e-6);
  const b = speakerLimit(padded, [60, 10])!;
  assert.equal(b.way, 1);
  assert.ok(Math.abs(b.watts - 40) < 1e-6);
  assert.equal(speakerLimit([null, null], [60, 30]), null);
});

/* ---- #546–#549 ---- */

import { ladder } from "@sbg/engine";
import { bscPart, lPadDb, padAt, padLevel, withLevel, zobel } from "../src/crossoverPreset.ts";
import { groupDelayMs, wrappedPhase } from "../src/systemCurves.ts";

test("#546: a cut becomes an L-pad of E24 resistors; pad + trim = the level asked; it replaces itself; Zobels stay last", () => {
  const lowPass = [{ pos: "series" as const, kind: "L" as const, L: 0.4, rL: 0.3 }];
  const z = 6.2;
  const a = withLevel(lowPass, -3.5, z);
  assert.equal(a.network.length, 3);
  assert.equal(padAt(a.network), 1);
  assert.ok(Math.abs(padLevel(a.network, z) + a.level_db - -3.5) < 0.06, `${padLevel(a.network, z)} + ${a.level_db}`);
  assert.ok(Math.abs(a.level_db) < 0.3, "rounding leaves under 0.3 dB as trim");
  // The ladder into the way's impedance: the pad's loss is the level (no ideal gain needed).
  const t = ladder(a.network.slice(1), { re: z, im: 0 }, 2 * Math.PI * 1000).t;
  assert.ok(Math.abs(20 * Math.log10(Math.hypot(t.re, t.im)) - padLevel(a.network, z)) < 1e-9);
  // Again with a Zobel after the pad: the pad is replaced, the Zobel stays across the driver.
  const withZ = [...a.network, { pos: "shunt" as const, kind: "RC" as const, R: 7.5, C: 4.7 }];
  const b = withLevel(withZ, -6, z);
  assert.equal(b.network.length, 4);
  assert.equal(b.network[3]!.kind, "RC");
  assert.ok(Math.abs(padLevel(b.network, z) + b.level_db - -6) < 0.06);
  // A boost, or a cut too small for a pad, stays a trim (and removes an old pad).
  assert.deepEqual(withLevel(a.network, 2, z), { network: lowPass, level_db: 2 });
  assert.deepEqual(withLevel(a.network, -0.3, z), { network: lowPass, level_db: -0.3 });
  assert.ok(Math.abs(lPadDb(0, 0, 8)) < 1e-12);
});

test("#546: Zobel and #548 baffle step parts", () => {
  const zb = zobel(5.6, 0.05)!;
  assert.equal(zb.kind, "RC");
  assert.equal(zb.R, 6.8); // 1.25 × 5.6 = 7 → E24 6.8
  assert.ok(zb.C! > 0.8 && zb.C! < 1.3); // 0.05 mH / 6.8² ≈ 1.08 µF
  assert.equal(zobel(5.6, 0), null);
  const b = bscPart(575, 4, 6)!; // 575 Hz step, 4 dB
  assert.equal(b.kind, "RLCp");
  assert.equal(b.pos, "series");
  // Below the step the coil passes it (only its DCR); far above, R against the driver: −4 dB.
  const at = (hz: number) => {
    const t = ladder([b], { re: 6, im: 0 }, 2 * Math.PI * hz).t;
    return 20 * Math.log10(Math.hypot(t.re, t.im));
  };
  assert.ok(at(30) > -0.5);
  assert.ok(Math.abs(at(20000) - -4) < 0.4, String(at(20000)));
});

test("#548: adding the second way turns edge diffraction on (once)", () => {
  const off = { ...DEFAULT_STATE, baffle: { ...DEFAULT_STATE.baffle, on: false } };
  const two = addWay(off, "tweeter");
  assert.ok(typeof two !== "string");
  assert.equal(two.state.baffle.on, true);
  const offAgain = { ...two.state, baffle: { ...two.state.baffle, on: false } };
  const three = addWay(offAgain, "mid");
  assert.ok(typeof three !== "string");
  assert.equal(three.state.baffle.on, false, "a speaker that has ways keeps its choice");
});

test("#547: phase breaks where it wraps; group delay of a pure delay is that delay", () => {
  const f = Array.from({ length: 300 }, (_, i) => 20 * 1000 ** (i / 299));
  const tau = 0.0005;
  const h = f.map((x) => ({ re: Math.cos(-2 * Math.PI * x * tau), im: Math.sin(-2 * Math.PI * x * tau) }));
  const gd = groupDelayMs(f, h);
  for (let k = 1; k < f.length - 1; k++) if (f[k]! < 2000) assert.ok(Math.abs(gd[k]! - 0.5) < 1e-6, `${f[k]} ${gd[k]}`);
  const ph = wrappedPhase(h);
  assert.ok(ph.some((v) => Number.isNaN(v)), "a wrap leaves a gap");
  assert.ok([...ph].every((v) => Number.isNaN(v) || Math.abs(v) <= 180));
});
