import { test } from "node:test";
import assert from "node:assert/strict";
import { ladder } from "@sbg/engine";
import { bandPass, bscPart, bscWay, filterLine, highPass, isStartingPoint, keptLevel, lowPass, MIN_POINT_HZ, padAt, padLevel, partRefs, PRESETS, roundE, roundNetwork, startingNetworks, typedPoints, withLevel, withPart, withTypedPoint } from "../src/crossoverPreset.ts";

const mag = (parts: ReturnType<typeof lowPass>, f: number, r: number) => {
  const t = ladder(parts.map((p) => ({ ...p, rL: 0 })), { re: r, im: 0 }, 2 * Math.PI * f).t;
  return 20 * Math.log10(Math.hypot(t.re, t.im));
};

test("each preset hits its textbook level at the crossover point into a resistor (coil DCR set aside)", () => {
  const at: Record<string, number> = { BW1: -3.01, BW2: -3.01, BW3: -3.01, BW4: -3.01, LR2: -6.02, LR4: -6.02, BES2: -3.01, BES3: -3.01, BES4: -3.01 };
  for (const p of PRESETS) {
    const lp = lowPass(p.id, 2500, 6);
    const hp = highPass(p.id, 2500, 6);
    assert.equal(lp.length, p.order);
    assert.equal(hp.length, p.order);
    if (at[p.id] !== undefined) {
      assert.ok(Math.abs(mag(lp, 2500, 6) - at[p.id]!) < 0.05, `${p.id} LP ${mag(lp, 2500, 6)}`);
      assert.ok(Math.abs(mag(hp, 2500, 6) - at[p.id]!) < 0.05, `${p.id} HP ${mag(hp, 2500, 6)}`);
    }
    // Two octaves into the stop band: well down (Bessel rolls off gentlest).
    assert.ok(mag(lp, 10000, 6) < -6 * p.order * (p.id.startsWith("BES") ? 1.2 : 1.5), `${p.id} ${mag(lp, 10000, 6)}`);
  }
});

test("a 3-way's starting networks: low-pass, band-pass (high-pass first, then its L-pad), high-pass", () => {
  const nets = startingNetworks("LR4", [400, 3000], () => 8);
  assert.deepEqual(nets.map((n) => n.length), [4, 10, 4]);
  assert.deepEqual(nets[1]!.slice(0, 2).map((p) => p.kind), ["C", "L"]);
  assert.deepEqual(partRefs(nets[1]!), ["C1", "L1", "C2", "L2", "L3", "C3", "L4", "C4", "R1", "R2"]);
  assert.ok(nets[0]![0]!.rL! > 0, "coils carry an estimated DCR");
});

test("#1046: a band-pass starting point is the textbook high-pass × low-pass, not two sections loading each other", () => {
  for (const [f1, f2] of [
    [350, 1625],
    [194, 1318],
    [800, 1600],
  ] as const) {
    for (const p of PRESETS) {
      const net = startingNetworks(p.id, [f1, f2], () => 8)[1]!;
      for (let f = 30; f < 16000; f *= 1.05) {
        const ideal = mag(highPass(p.id, f1, 8), f, 8) + mag(lowPass(p.id, f2, 8), f, 8);
        if (ideal < -12) continue;
        // Part values rounded to 3 figures and the pad to E24.
        assert.ok(Math.abs(mag(net, f, 8) - ideal) < 0.4, `${p.id} ${f1}/${f2} at ${f.toFixed(0)} Hz: ${mag(net, f, 8).toFixed(2)} vs ${ideal.toFixed(2)}`);
      }
    }
  }
  // The case found in the 4 Dec test: LR4 at 350 Hz / 1.6 kHz into 8 Ω peaked 7 dB and fell to 1.3 Ω.
  const lr4 = startingNetworks("LR4", [350, 1625], () => 8)[1]!;
  let zmin = Infinity;
  for (let f = 100; f < 10000; f *= 1.02) {
    const z = ladder(lr4.map((q) => ({ ...q, rL: 0 })), { re: 8, im: 0 }, 2 * Math.PI * f).zin;
    zmin = Math.min(zmin, Math.hypot(z.re, z.im));
  }
  assert.ok(zmin > 2.5, `min input impedance ${zmin}`);
  assert.equal(bandPass("LR4", 2000, 1000, 8), null, "points out of order");
});

test("#1047: an added part goes before the L-pad, and the pad is still found after one", () => {
  const lp = lowPass("LR2", 2000, 8);
  const padded = withLevel(lp, -3, 8).network;
  const zob = { pos: "shunt" as const, kind: "RC" as const, R: 7.5, C: 3.3 };
  const notch = { pos: "series" as const, kind: "RLCp" as const, R: 10, L: 0.5, rL: 0.3, C: 10 };
  const withZob = [...padded, zob];
  const added = withPart(withZob, notch);
  assert.deepEqual(added.map((p) => p.kind), ["L", "C", "RLCp", "R", "R", "RC"]);
  assert.ok(Math.abs(padLevel(added, 8) - padLevel(padded, 8)) < 1e-9);
  // A way whose impedance isn't known yet (no driver data): its pad can't be read and counts as none, not −∞ (#1237).
  assert.equal(padLevel(padded, 0), 0);
  assert.equal(padLevel(padded, NaN), 0);
  assert.deepEqual(keptLevel({ network: padded, level_db: 0 }, lp, 0), { network: lp, level_db: 0 });
  // A Zobel goes last.
  assert.equal(withPart(padded, zob).at(-1)!.kind, "RC");
  // A project saved with the notch after the pad: the pad still counts, and a new level replaces it.
  const old = [...padded, notch];
  assert.equal(padAt(old), 2);
  const relevel = withLevel(old, -2, 8).network;
  assert.equal(relevel.filter((p) => p.kind === "R").length, 2, "one pad, not two");
  // A coil or capacitor after the resistors means they aren't the driver's pad.
  assert.equal(padAt([{ pos: "series", kind: "R", R: 2 }, { pos: "shunt", kind: "R", R: 10 }, { pos: "shunt", kind: "C", C: 10 }]), -1);
});

test("a locked resistor is never part of an L-pad: a new level puts its pad beside it (#1947)", () => {
  const locked = { pos: "series" as const, kind: "R" as const, R: 3.3, lock: true };
  const across = { pos: "shunt" as const, kind: "R" as const, R: 12 };
  const net = [...lowPass("LR2", 2000, 8), locked, across];
  assert.equal(padAt(net), -1);
  assert.equal(padAt([...net.slice(0, -2), { ...locked, lock: false }, across]), net.length - 2, "unlocked, the two are the pad");
  assert.equal(padAt([...net.slice(0, -2), { ...locked, lock: false }, { ...across, lock: true }]), -1);
  const quieter = withLevel(net, -4, 8).network;
  assert.deepEqual(quieter.slice(0, net.length), net);
  assert.equal(padAt(quieter), net.length);
  assert.deepEqual(withLevel(quieter, 0, 8).network, net);
});

test("E-series rounding", () => {
  assert.equal(roundE(4.97, "E12"), 4.7);
  assert.equal(roundE(5.3, "E24"), 5.1);
  assert.equal(roundE(1.27, "E12"), 1.2);
  assert.equal(roundE(9.6, "E12"), 10);
  assert.equal(roundE(0.0335, "E12"), 0.033);
  // The coil's DCR follows its new value (#1301 item 7): 0.52 × (1.2 / 1.27)^0.6.
  assert.deepEqual(roundNetwork([{ pos: "series", kind: "L", L: 1.27, rL: 0.52 }], "E12"), [{ pos: "series", kind: "L", L: 1.2, rL: 0.5 }]);
});

test("a network in a few words", () => {
  assert.equal(filterLine([]), "No parts: the driver straight from the amplifier");
  // Every part switched off (an old link's passive filter off, #1510): the heading says so.
  assert.equal(filterLine(lowPass("BW2", 2000, 8).map((p) => ({ ...p, off: true }))), "Parts switched off: the driver straight from the amplifier");
  assert.equal(filterLine(lowPass("LR4", 2000, 8)), "Low-pass, 4th order");
  assert.equal(filterLine([...highPass("BW2", 500, 8), ...lowPass("BW3", 3000, 8), { pos: "shunt", kind: "RC", R: 6, C: 10 }]), "High-pass, 2nd order · low-pass, 3rd order · Zobel");
  assert.equal(filterLine([...lowPass("LR2", 2000, 8), { pos: "series", kind: "R", R: 3.3 }, { pos: "shunt", kind: "R", R: 10 }]), "Low-pass, 2nd order · L-pad");
});

test("crossover point box: clearing it goes back to the suggested point instead of refilling", () => {
  // Typed 283, then backspaced to empty: the point is cleared, not kept or refilled.
  assert.deepEqual(withTypedPoint([283], 1, 0, undefined), [null]);
  assert.deepEqual(typedPoints([null], 1), [undefined]);
  // Another point's typed value is kept.
  assert.deepEqual(withTypedPoint([300, 3000], 2, 1, undefined), [300, null]);
  assert.deepEqual(withTypedPoint(undefined, 2, 1, 2500), [null, 2500]);
  // Below the minimum, or junk from an old link, counts as not typed.
  assert.deepEqual(typedPoints([2, "x", 2000], 3), [undefined, undefined, 2000]);
  assert.equal(MIN_POINT_HZ, 20);
});

test("#1048: the baffle step coil sits at the step Listening shows, on the way whose band holds it", () => {
  // Full level below the step, the chosen cut well above it.
  const b = bscPart(155, 4, 8)!;
  const net = [b];
  const at = (f: number) => mag(net, f, 8);
  assert.ok(at(30) > -0.5, `${at(30)}`);
  assert.ok(Math.abs(at(5000) - -4) < 0.4, `${at(5000)}`);
  const mid = at(155);
  assert.ok(mid < -0.8 && mid > -3.2, `half-way near the step: ${mid}`);
  // 2-way: the woofer; 3-way with the step above the first point: the mid.
  assert.equal(bscWay(155, [2500]), 0);
  assert.equal(bscWay(155, [350, 2500]), 0);
  assert.equal(bscWay(316, [194, 1318]), 1);
});

test("a new starting point keeps a level set by hand, not a band-pass's own gain fix (#1081)", () => {
  const z = 8;
  const lr4 = highPass("LR4", 2500, z);
  // The tweeter at −3.5 dB: an L-pad plus what E24 rounding leaves.
  const before = withLevel(lr4, -3.5, z);
  const lr2 = highPass("LR2", 2500, z);
  const kept = keptLevel(before, lr2, z);
  assert.ok(Math.abs(padLevel(kept.network, z) + kept.level_db - -3.5) < 0.05, JSON.stringify(kept));
  assert.equal(padAt(kept.network), lr2.length, "the pad sits after the new filter");
  // Nothing set: the new network as it is.
  assert.deepEqual(keptLevel({ network: lr4, level_db: 0 }, lr2, z), { network: lr2, level_db: 0 });
  // A boost stays a trim.
  assert.deepEqual(keptLevel({ network: lr4, level_db: 2 }, lr2, z), { network: lr2, level_db: 2 });
});

test("a way with no parts yet takes a band-pass's own gain fix as it is (#1571: the first Build crossover took it off)", () => {
  const z = 8;
  const mid = startingNetworks("LR4", [300, 1300], () => z, [])[1]!;
  assert.ok(padAt(mid) >= 0, "the band-pass carries its own pad");
  assert.deepEqual(keptLevel({ network: [], level_db: 0 }, mid, z), { network: mid, level_db: 0 });
});

test("still the starting point (#1124): level pads aside, any part changed by hand is not", () => {
  const made = startingNetworks("LR4", [2200], () => 8);
  assert.ok(isStartingPoint(made, made));
  assert.ok(isStartingPoint(made.map((n) => n.map((p) => ({ ...p }))), made), "a copy (a saved project) still is");
  // Match levels (an L-pad) or a kept level: still the starting point.
  const padded = [made[0]!, withLevel(made[1]!, -4, 6).network];
  assert.ok(padAt(padded[1]!) >= 0);
  assert.ok(isStartingPoint(padded, made));
  // A capacitor edited by hand, a part added, removed or switched off: not.
  const c1 = made[1]!.findIndex((p) => p.kind === "C");
  assert.ok(!isStartingPoint([made[0]!, made[1]!.map((p, k) => (k === c1 ? { ...p, C: p.C! * 1.1 } : p))], made));
  assert.ok(!isStartingPoint([made[0]!, withPart(made[1]!, { pos: "shunt", kind: "R", R: 10 })], made));
  assert.ok(!isStartingPoint([made[0]!, made[1]!.slice(1)], made));
  assert.ok(!isStartingPoint([made[0]!, made[1]!.map((p, k) => (k === 0 ? { ...p, off: true } : p))], made));
  // Another point or filter type, or no parts yet (before any Build crossover): not.
  assert.ok(!isStartingPoint(startingNetworks("LR4", [2500], () => 8), made));
  assert.ok(!isStartingPoint(startingNetworks("BW2", [2200], () => 8), made));
  assert.ok(!isStartingPoint([[], []], made));
  assert.ok(!isStartingPoint([made[0]!], made));
});
