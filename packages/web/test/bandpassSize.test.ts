import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "@sbg/engine";
import { DEFAULT_STATE, newDesign, type AppState, type BandpassDesign } from "../src/state.ts";
import { driverInputOf, enclosureOf, lossesFor, portRoom_cm, simOptionsOf, solveDriver } from "../src/sim.ts";
import { sizeAllForDriver, sizeBandpassDesign } from "../src/presets.ts";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { driverFromRecord } from "../src/library.ts";

// A 12″ subwoofer (the default driver) with a 4th- and a 6th-order bandpass box of 60 L each.
const bp = (order: BandpassDesign["order"], id: string): BandpassDesign => ({ ...(newDesign("bandpass", []) as BandpassDesign), id, name: `BP ${order}`, order, vb_l: 30, frontVb_l: 30 });
const state: AppState = { ...DEFAULT_STATE, designs: [bp("4", "a"), bp("6p", "b"), bp("6s", "c")] };

test("Size for a flat band: within the same total volume, a band up to 80 Hz, ports that fit, as simulated", () => {
  // 6th order series too (#1253 item 6, T-037): it was refused.
  for (const d of state.designs as BandpassDesign[]) {
    const r = sizeBandpassDesign(state, d);
    assert.ok(typeof r !== "string", `${d.order}: ${r}`);
    const x = r.design;
    assert.equal(x.order, d.order);
    assert.equal(x.id, d.id);
    assert.equal(x.preset, "Flat band");
    assert.ok(x.vb_l + x.frontVb_l <= 60 * 1.02, `${x.vb_l} + ${x.frontVb_l}`);
    const fits = (p: BandpassDesign["front"], vol: number) => p.length_cm <= portRoom_cm(vol, p.shape === "slot" ? p.slotHeight_cm : p.diameter_cm);
    assert.ok(fits(x.front, x.frontVb_l) && (x.order === "4" || fits(x.rear, x.vb_l)));
    const s = { ...state, designs: [x] };
    const res = simulate(driverInputOf(s, solveDriver(s))!, enclosureOf(x, x.vb_l, lossesFor(s, x), s.volume.wall_mm), simOptionsOf(s));
    assert.ok(res.summary.f3High! >= 80 && res.summary.f3! < 60, `band ${res.summary.f3}–${res.summary.f3High}`);
    assert.match(r.text, /band \d+–\d+ Hz/);
  }
});

test("6th order for a low-Fs driver: the front chamber tuned high enough for a band up to 80 Hz (#1253 item 6)", () => {
  // A 15″ with Fs 22 Hz: tunings from Fs alone left every band under 80 Hz ("Couldn't size…").
  const rec = JSON.parse(readFileSync(new URL("../../../drivers/dayton-audio/mx15-22.json", import.meta.url), "utf8"));
  const s0 = withDriver(DEFAULT_STATE, driverFromRecord("dayton-audio/mx15-22", rec));
  for (const order of ["6p", "6s"] as const) {
    const d: BandpassDesign = { ...bp(order, "x"), vb_l: 20, frontVb_l: 25 };
    const s = { ...s0, designs: [d] };
    const r = sizeBandpassDesign(s, d);
    assert.ok(typeof r !== "string", `${order}: ${r}`);
    const x = r.design;
    const res = simulate(driverInputOf(s, solveDriver(s))!, enclosureOf(x, x.vb_l, lossesFor(s, x), s.volume.wall_mm), simOptionsOf(s));
    assert.ok(res.summary.f3High! >= 80, `${order}: band ${res.summary.f3}–${res.summary.f3High}`);
    assert.ok(x.vb_l + x.frontVb_l <= 45 * 1.02);
  }
});

test("6th order parallel with a big budget: smaller boxes within it are tried (#1290)", () => {
  // 150 L said "no flat band up to 80 Hz fits … try a bigger box" while 60 L worked.
  for (const total of [100, 150]) {
    const d: BandpassDesign = { ...bp("6p", "x"), vb_l: total / 2, frontVb_l: total / 2 };
    const s = { ...state, designs: [d] };
    const r = sizeBandpassDesign(s, d);
    assert.ok(typeof r !== "string", `${total} L: ${r}`);
    const x = r.design;
    assert.ok(x.vb_l + x.frontVb_l <= total * 1.02, `${x.vb_l} + ${x.frontVb_l}`);
    const res = simulate(driverInputOf(s, solveDriver(s))!, enclosureOf(x, x.vb_l, lossesFor(s, x), s.volume.wall_mm), simOptionsOf(s));
    assert.ok(res.summary.f3High! >= 80, `${total} L: band ${res.summary.f3}–${res.summary.f3High}`);
  }
});

test("6th order parallel, isobaric: a bigger budget finds the band a smaller one did (#1588)", () => {
  // The 12NW76 isobaric makes its band only in about 20 L: 40 L and 100 L sized it, 150 L didn't.
  const rec = JSON.parse(readFileSync(new URL("../../../drivers/bc-speakers/12nw76-4ohm.json", import.meta.url), "utf8"));
  const s0: AppState = { ...withDriver(DEFAULT_STATE, driverFromRecord("bc-speakers/12nw76-4ohm", rec)), isobaric: true };
  for (const total of [40, 100, 150]) {
    const d: BandpassDesign = { ...bp("6p", "x"), vb_l: total / 2, frontVb_l: total / 2 };
    const s = { ...s0, designs: [d] };
    const r = sizeBandpassDesign(s, d);
    assert.ok(typeof r !== "string", `${total} L: ${r}`);
    assert.ok(r.design.vb_l + r.design.frontVb_l <= total * 1.02);
  }
});

test("Size all boxes sizes bandpass designs too", () => {
  const r = sizeAllForDriver(state);
  assert.equal(r.changed.length, 3);
  assert.equal(r.skipped.length, 0);
  assert.ok(r.state.designs.every((d) => d.preset === "Flat band"));
});

test("Sizing a sized bandpass again gives the same box (#1254 T-036)", () => {
  for (const total of [40, 60, 100]) {
    const d: BandpassDesign = { ...bp("4", "a"), vb_l: total / 2, frontVb_l: total / 2 };
    const first = sizeBandpassDesign({ ...state, designs: [d] }, d);
    assert.ok(typeof first !== "string", String(first));
    const again = sizeBandpassDesign({ ...state, designs: [first.design] }, first.design);
    assert.ok(typeof again !== "string", String(again));
    assert.equal(again.text, first.text, `${total} L`);
  }
});

test("Size this bandpass pressed again gives the same box, over drivers, orders, volumes and drives (#1965)", () => {
  // It took the volume the first box used for its budget, and ended on another box: the RSS315HF-4's
  // 45 L went from 14 % of the power within its limits to 7 %.
  for (const id of ["dayton-audio/rss315hf-4", "dayton-audio/rss315ho-4", "sb-acoustics/sb23nrxs45-8", "bc-speakers/12nw76-4ohm"]) {
    const s0 = withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
    for (const order of ["4", "6p", "6s"] as const) {
      for (const total of [45, 100]) {
        for (const power of [50, 400]) {
          const d: BandpassDesign = { ...bp(order, "a"), vb_l: total / 2, frontVb_l: total / 2 };
          const s: AppState = { ...s0, drive: "watts", power, designs: [d] };
          const first = sizeBandpassDesign(s, d);
          if (typeof first === "string") continue;
          const again = sizeBandpassDesign({ ...s, designs: [first.design] }, first.design);
          assert.ok(typeof again !== "string", String(again));
          assert.deepEqual(again, first, `${id} ${order} ${total} L ${power} W`);
        }
      }
    }
  }
});

test("A sized bandpass that was edited, or has another driver, is sized afresh (#1965)", () => {
  const load = (id: string) => withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
  const s = load("dayton-audio/rss315hf-4");
  const d = bp("4", "a");
  const first = sizeBandpassDesign({ ...s, designs: [d] }, d);
  assert.ok(typeof first !== "string");
  const x = first.design;
  const fresh = (st: AppState, y: BandpassDesign) => {
    const r = sizeBandpassDesign({ ...st, designs: [y] }, y);
    assert.ok(typeof r !== "string", String(r));
    return r.design;
  };
  assert.notDeepEqual(fresh(s, { ...x, vb_l: x.vb_l + 20 }), { ...x, vb_l: x.vb_l + 20 }, "a bigger rear chamber");
  assert.notDeepEqual(fresh(s, { ...x, front: { ...x.front, diameter_cm: 3, length_cm: 5 } }).front, { ...x.front, diameter_cm: 3, length_cm: 5 }, "a narrower port");
  const other = load("sb-acoustics/sb23nrxs45-8");
  assert.notEqual(fresh(other, x).front.targetFb, x.front.targetFb, "another driver");
});

test("A 6th order box sized for one driver is sized afresh for two, and for another driver with the same Fs (#1965)", () => {
  // Its sizes are shares of the volume and multiples of Fs, which say nothing else about the driver.
  const load = (id: string) => withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
  const size = (s: AppState, d: BandpassDesign) => {
    const r = sizeBandpassDesign({ ...s, drive: "watts", power: 400, designs: [d] }, d);
    assert.ok(typeof r !== "string", String(r));
    return r.design;
  };
  const box = (d: BandpassDesign) => [d.vb_l, d.frontVb_l, d.rear.targetFb, d.front.targetFb];
  const sb = load("sb-acoustics/sb23nrxs45-8");
  const one = size(sb, { ...bp("6p", "a"), vb_l: 50, frontVb_l: 50 });
  assert.deepEqual(box(size(sb, one)), box(one), "the same driver");
  assert.notDeepEqual(box(size({ ...sb, drivers: 2 }, one)), box(one), "two drivers");
  const other = load("dayton-audio/rss315hf-4");
  const sameFs: AppState = { ...other, ts: { ...other.ts, fs: sb.ts.fs } };
  assert.notDeepEqual(box(size(sameFs, one)), box(one), "another driver with the same Fs");
});

test("A 6th order box at the edge of a usable band stays on a second press, and goes for a driver whose search never gives it (#1965)", () => {
  const load = (id: string) => withDriver(DEFAULT_STATE, driverFromRecord(id, JSON.parse(readFileSync(new URL(`../../../drivers/${id}.json`, import.meta.url), "utf8"))));
  const size = (s: AppState, d: BandpassDesign, power: number) => {
    const r = sizeBandpassDesign({ ...s, drive: "watts", power, designs: [d] }, d);
    assert.ok(typeof r !== "string", String(r));
    return r.design;
  };
  const start = (order: "6p" | "6s", total: number): BandpassDesign => ({ ...bp(order, "a"), vb_l: total / 2, frontVb_l: total / 2 });
  // Its chambers add up to 45.1 L, not the 45 it was sized in: there its band ends just under 80 Hz.
  for (const [id, order, total, power] of [
    ["volt/sb220-1", "6p", 45, 100],
    ["bc-speakers/12fg100-4ohm", "6p", 99.9, 100],
    ["18-sound/8ntlw2000-16ohm", "6s", 99.9, 1],
  ] as const) {
    const first = size(load(id), start(order, total), power);
    assert.deepEqual(size(load(id), first, power), first, `${id} ${order} ${total} L`);
  }
  // At 1 W every box is within its limits: only the driver's own ranking tells whose it is.
  const box = (d: BandpassDesign) => [d.vb_l, d.frontVb_l, d.rear.targetFb, d.front.targetFb];
  const one = size(load("sb-acoustics/sb34swnrx-s75-6"), start("6p", 45), 1);
  assert.notDeepEqual(box(size(load("sb-acoustics/sb34swpl76-4"), one, 1)), box(one), "another driver at 1 W");
});
