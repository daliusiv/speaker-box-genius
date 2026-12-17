// #1130: a datasheet impedance with no phase is paired with its own minimum phase, never the
// lumped model's (Re + jωLe), so a near-flat dome curve stays a near-resistive load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hardestLoad, type Curve } from "@sbg/engine";
import { unpackCurve } from "@sbg/engine/curveCodec";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, setWayXo, type WayXo } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE } from "../src/state.ts";
import type { LoadedDriver } from "../src/library.ts";

const json = JSON.parse(readFileSync(new URL("../../../drivers/sb-acoustics/sb26adc-c000-4.json", import.meta.url), "utf8"));
const dome: LoadedDriver = { id: "sb-acoustics/sb26adc-c000-4", name: "SB26ADC-C000-4", brand: "SB Acoustics", nominal_ohms: 4, ts: json.ts, le_mh: json.ts.le_mh, xmax_mm: json.ts.xmax_mm, pe_w: json.ts.pe_w };
const ZMA = "z".repeat(16);
const traced: Curve = unpackCurve(json.traced.zma).curve;
const FRD = "f".repeat(16);
const flat: Curve = { f: [100, 1000, 10000, 40000], v: [90, 90, 90, 90] };
const files = (id: string) => (id === ZMA ? traced : id === FRD ? flat : null);

/** The session's tweeter (#1129): SB26ADC-C000-4, no box, its traced ZMA, LR4 high-pass at 1526 Hz. */
function session(box: "none" | "sealed") {
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, dome, box, 1));
  assert.ok(typeof r !== "string");
  const source: WayXo["source"] = { kind: "sim", splice_hz: null, frd: null, zma: ZMA, measuredOn: "iec", phase: "minimum" };
  return setWayXo(r.state, 1, {
    source,
    network: [
      { pos: "series", kind: "C", C: 16.1 },
      { pos: "shunt", kind: "L", L: 0.23, rL: 0.15 },
      { pos: "series", kind: "C", C: 32.3 },
      { pos: "shunt", kind: "L", L: 1.01, rL: 0.4 },
    ],
  });
}

test("a traced dome impedance (no phase) stays near-resistive: no 2.3 Ω minimum, no hard load at 20 kHz", () => {
  assert.ok(!traced.phase, "the traced curve is magnitude only");
  const res = simulateSpeaker(session("none"), { file: files });
  const w = res.ways[1]!;
  assert.ok(w.zBank && w.zin, w.problem ?? "no impedance");
  const k20 = res.f.findIndex((f) => f >= 20000);
  const zb = w.zBank[k20]!;
  // The driver's own load at 20 kHz: the curve's 4.2 Ω at a small angle (the model's was 58°).
  assert.ok(Math.abs((Math.atan2(zb.im, zb.re) * 180) / Math.PI) < 15, `phase at 20 kHz ${(Math.atan2(zb.im, zb.re) * 180) / Math.PI}°`);
  // The input impedance above 3 kHz never drops under 3 Ω (it read 2.3 Ω at 7.5 kHz).
  let min = Infinity;
  res.f.forEach((f, k) => {
    if (f >= 3000 && f <= 20000) min = Math.min(min, Math.hypot(w.zin![k]!.re, w.zin![k]!.im));
  });
  assert.ok(min >= 3, `minimum above 3 kHz ${min.toFixed(2)} Ω`);
  // And no hard load at the top: from 5 kHz up the EPDR stays above System's 2 Ω mark (it read 0.9 Ω at
  // 20 kHz). Near the crossover (3 kHz) the network itself makes a low EPDR (#1130's table: 1.47 Ω): kept.
  const ks = res.f.flatMap((f, k) => (f >= 5000 && f <= 20000 ? [k] : []));
  const h = hardestLoad(ks, (k) => w.zin![k]!);
  assert.ok(h.epdr >= 2, `EPDR ${h.epdr.toFixed(2)} Ω at ${res.f[h.hz]} Hz`);
});

test("a way with no simulation (T/S incomplete) gives its phase-less ZMA the same minimum phase", () => {
  const bare: LoadedDriver = { ...dome, id: "x/bare", ts: { re: 3.2 } };
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, bare, "none", 1));
  assert.ok(typeof r !== "string");
  const source: WayXo["source"] = { kind: "datasheet", splice_hz: null, frd: FRD, zma: ZMA, measuredOn: "half", phase: "minimum" };
  const res = simulateSpeaker(setWayXo(r.state, 1, { source }), { file: files });
  const z = res.ways[1]!.zBank;
  assert.ok(z);
  const k = res.f.findIndex((f) => f >= 20000);
  const ph = (Math.atan2(z[k]!.im, z[k]!.re) * 180) / Math.PI;
  // The curve rises 3.6 → 4.2 Ω over 3–20 kHz: a small positive angle, no longer a flat 0°.
  assert.ok(ph > 2 && ph < 20, `phase at 20 kHz ${ph}°`);
});
