// Limits on what a link, a project file or an imported file can make the app do (security review,
// 7 Dec 2026, second pass): counts, names in text exports, damaged importer input, replay blocking.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { equalizerApo, camillaDsp, highPassResponse, oneLine, parseCurve, writeWdr } from "@sbg/engine";
import { packCurve } from "../src/curveCodec.ts";
import { DEFAULT_STATE, decodeState, encodeState, keepTypes, MAX_VENTS, newDesign, type AppState, type BandpassDesign, type PrDesign, type VentedDesign } from "../src/state.ts";
import { DxoError, parseDxo } from "../src/formats/xsim.ts";
import { fromHornresp } from "../src/hornresp.ts";
import { simOptionsOf } from "../src/sim.ts";
import type { LineDesign } from "../src/state.ts";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("a link can't ask for more ports or passive radiators than the steppers allow", () => {
  const vented = { ...(newDesign("vented", []) as VentedDesign), count: 1e9 };
  const pr0 = newDesign("pr", [vented]) as PrDesign;
  const pr = { ...pr0, count: 1e9, extra: [{ prName: "x", count: 1e9, addedMass_g: 0, params: pr0.params }] };
  const bp0 = newDesign("bandpass", [vented, pr]) as BandpassDesign;
  const bp = { ...bp0, front: { ...bp0.front, count: 1e9 }, rear: { ...bp0.rear, count: 2e7 }, frontPrs: [{ ...bp0.frontPrs[0]!, count: 5e8 }] };
  const s = decodeState(encodeState({ ...DEFAULT_STATE, designs: [vented, pr, bp] as AppState["designs"] }))!;
  const [v, p, b] = s.designs as [VentedDesign, PrDesign, BandpassDesign];
  assert.equal(v.count, MAX_VENTS);
  assert.equal(p.count, MAX_VENTS);
  assert.equal(p.extra![0]!.count, MAX_VENTS);
  assert.equal(b.front.count, MAX_VENTS);
  assert.equal(b.rear.count, MAX_VENTS);
  assert.equal(b.frontPrs[0]!.count, MAX_VENTS);
  // What the steppers can set is left alone.
  const ok = decodeState(encodeState({ ...DEFAULT_STATE, designs: [{ ...vented, count: 16 }] }))!;
  assert.equal((ok.designs[0] as VentedDesign).count, 16);
});

test("names from a link are one line, so they can't start a line of their own in a text export", () => {
  const evil = "Sealed\n.control\nshell touch /tmp/x\n.endc\r\n*";
  const d = { ...DEFAULT_STATE.designs[0]!, name: evil };
  const s = decodeState(encodeState({ ...DEFAULT_STATE, driverName: "Drv\nPreamp: 30 dB\n#", driverBrand: "B\r\n[Evil]", designs: [d] }))!;
  for (const text of [s.driverName, s.driverBrand, s.designs[0]!.name]) assert.doesNotMatch(text, /[\r\n\u2028]/);
  assert.equal(s.driverName, "Drv Preamp: 30 dB #");
  // A very long name is cut.
  assert.equal(decodeState(encodeState({ ...DEFAULT_STATE, driverName: "x".repeat(5_000_000) }))!.driverName.length, 120);
  // The writers hold on their own too (a name can reach them by another road).
  const apo = equalizerApo([], 48000, "Drv\nPreamp: 30 dB\n#");
  assert.equal(apo.split("\r\n").filter((l) => /^Preamp:/.test(l)).length, 1);
  assert.doesNotMatch(apo, /^Preamp: 30 dB/m);
  assert.doesNotMatch(camillaDsp([], 48000, "t\ndevices:\n  x: 1"), /^devices:/m);
  const wdr = writeWdr({ brand: "B\r\n[Evil]\r\nQts=99", model: "M\nFs=1", ts: { fs: 30, qms: 5, qes: 0.4, vas_l: 50, re: 3.4, sd_cm2: 330 } });
  assert.doesNotMatch(wdr, /^\[Evil\]/m);
  assert.doesNotMatch(wdr, /^Qts=99/m);
  assert.doesNotMatch(wdr, /^Fs=1\r?$/m);
  assert.equal(oneLine("a\u0000b\tc\u2028d"), "a b c d");
});

test("prototype keys in a link are dropped", () => {
  const raw = JSON.parse('{"a":1,"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}');
  const out = keepTypes(raw, { a: 0 }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(out), ["a"]);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("XSim .dxo: a section count the file can't hold is refused at once", () => {
  for (const text of ["1000000000 //Wires\n4 //Lines\n", "200000 //Passives\n2 //Lines\n", "30000000 //Wires\n0 //Lines\n"]) {
    const t = performance.now();
    assert.throws(() => parseDxo(text), DxoError, text);
    assert.ok(performance.now() - t < 500, text);
  }
  // Long padded head lines and thousands of driver heads no longer take seconds.
  const t = performance.now();
  assert.throws(() => parseDxo(`1 // a${" ".repeat(60000)}b${" ".repeat(60000)}c\n`), DxoError);
  assert.throws(() => parseDxo(`20000 //Drivers\n1 //Lines\n${"!Driver 0\n".repeat(20000)}`), DxoError);
  assert.ok(performance.now() - t < 1500, `${performance.now() - t} ms`);
});

test("FRD: a row with an impossible value is dropped instead of hanging the curve packer", () => {
  const rows = Array.from({ length: 40 }, (_, i) => `${20 * 1.2 ** i} ${i === 7 ? "1e308" : 85 + (i % 3)} ${i === 9 ? "1e308" : -i}`).join("\n");
  const t = performance.now();
  const c = parseCurve(rows, "spl");
  assert.equal(c.f.length, 38);
  assert.ok(packCurve(c, "spl").length > 0);
  assert.ok(performance.now() - t < 1000);
});

test("Hornresp: text far longer than a record isn't matched against the record pattern", () => {
  const base = newDesign("line", []) as LineDesign;
  const t = performance.now();
  assert.equal(typeof fromHornresp("ID = 1 " + "a ".repeat(40000), base), "string");
  assert.ok(performance.now() - t < 1000);
});

test("session replay never records the curve tracer's picture or page thumbnails", () => {
  const block = /blockSelector: '([^']+)'/.exec(src("telemetry.ts"))![1]!.split(",").map((x) => x.trim());
  for (const sel of [".trace-chart", ".trace-pages", 'img[src^="data:"]']) assert.ok(block.includes(sel), sel);
  // The classes the block names are the ones the tracer puts its pictures in.
  const sheet = src("TraceSheet.tsx");
  assert.match(sheet, /<figure className="trace-chart"/);
  assert.match(sheet, /<div className="trace-pages"/);
  assert.equal([...sheet.matchAll(/<img /g)].length, 2, "a new <img> in the tracer needs a look: is it inside .trace-chart or .trace-pages?");
});

test("a link's high- or low-pass order the filter can't have becomes the nearest one, so the charts still draw (#1878)", () => {
  const hp = { on: true, type: "butterworth" as const, order: 8, freq: 30 };
  const lp = { on: true, type: "linkwitz-riley" as const, order: 3, freq: 80 };
  const s = decodeState(encodeState({ ...DEFAULT_STATE, highPass: hp, lowPass: lp }))!;
  assert.deepEqual([s.highPass.type, s.highPass.order, s.highPass.freq], ["butterworth", 4, 30]);
  assert.deepEqual([s.lowPass.type, s.lowPass.order], ["linkwitz-riley", 4]);
  const o = simOptionsOf(s);
  assert.doesNotThrow(() => highPassResponse(o.highPass!, 40));
  // A type the app never wrote for a high-pass (here the EQ type "linkwitz", as in a hand-edited link) stays
  // (the filters read any type but Butterworth as Linkwitz-Riley), its order too;
  // a frequency that isn't a positive number takes the default's.
  const old = decodeState(encodeState({ ...DEFAULT_STATE, highPass: { on: true, type: "linkwitz" as never, order: 1, freq: -5 } }))!;
  assert.deepEqual([old.highPass.type, old.highPass.order, old.highPass.freq], ["linkwitz", 2, DEFAULT_STATE.highPass.freq]);
  assert.doesNotThrow(() => highPassResponse(simOptionsOf(old).highPass!, 40));
  // What the app can set is left alone.
  for (const [type, order] of [["butterworth", 1], ["butterworth", 3], ["linkwitz-riley", 2], ["linkwitz-riley", 4]] as const) {
    const ok = decodeState(encodeState({ ...DEFAULT_STATE, highPass: { on: true, type, order, freq: 22.5 } }))!;
    assert.deepEqual(ok.highPass, { on: true, type, order, freq: 22.5 });
  }
});
