import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { dspContents, dspFileFor, dspFiltersFor, eqElsewhere } from "../src/dspExport.ts";
import { dspFormat } from "../src/formats/dsp.ts";
import { setRole } from "../src/speaker.ts";

const base = (): AppState => ({
  ...DEFAULT_STATE,
  highPass: { on: true, type: "linkwitz-riley", order: 4, freq: 18 },
  eq: [
    { id: "e1", on: true, target: "all", type: "peak", freq: 45, gain_db: -3, q: 2 },
    { id: "e2", on: true, target: "nobody", type: "lowshelf", freq: 40, gain_db: 6, q: 0.707 },
    { id: "e3", on: false, target: "all", type: "peak", freq: 80, gain_db: 3, q: 1 },
  ],
});

test("a design gets the high-pass and only the EQ that's on and aimed at it", () => {
  const s = base();
  const id = s.designs[0]!.id;
  const f = dspFiltersFor(s, id);
  assert.equal(f.hp?.order, 4);
  assert.deepEqual(f.eq.map((e) => e.type), ["peak"]);
  const aimed = { ...s, eq: s.eq.map((e) => (e.id === "e2" ? { ...e, target: id } : e)) };
  assert.equal(dspFiltersFor(aimed, id).eq.length, 2);
});

test("each format downloads with a sensible name and the right number of sections", () => {
  const s = base();
  const d = s.designs[0]!;
  const apo = dspFileFor(s, d.id, "apo", 48000);
  assert.ok(typeof apo !== "string");
  assert.match(apo.name, /EqualizerAPO 48k\.txt$/);
  // LR4 = two sections, plus one peak.
  assert.equal(apo.text.split("\r\n").filter((l) => l.startsWith("Filter: ON IIR")).length, 3);
  const cam = dspFileFor(s, d.id, "camilla", 96000);
  assert.ok(typeof cam !== "string" && cam.name.endsWith("CamillaDSP 96k.yml"));
  const mini = dspFileFor(s, d.id, "minidsp", 44100);
  assert.ok(typeof mini !== "string" && (mini.text.match(/^biquad\d+,$/gm) ?? []).length === 3);
  const csv = dspFileFor(s, d.id, "csv", 48000);
  assert.ok(typeof csv !== "string" && csv.name.endsWith(".csv"));
});

test("nothing to export says so", () => {
  const s = { ...base(), highPass: { ...base().highPass, on: false }, eq: [] };
  assert.match(String(dspFileFor(s, s.designs[0]!.id, "apo", 48000)), /No high-pass or EQ/);
});

test("a subwoofer's low-pass alone can be exported, and is named (#1962)", () => {
  const sub = setRole({ ...DEFAULT_STATE, highPass: { ...DEFAULT_STATE.highPass, on: false }, eq: [], lowPass: { on: true, type: "linkwitz-riley", order: 4, freq: 80 } }, 0, "subwoofer");
  assert.ok(typeof sub !== "string");
  const d = sub.designs[0]!;
  assert.equal(dspContents(sub, d.id), "the low-pass");
  assert.equal(dspFormat.supports!(d, sub), true);
  assert.ok(typeof dspFileFor(sub, d.id, "apo", 48000) !== "string");
  const all = { ...sub, highPass: base().highPass, eq: base().eq };
  assert.equal(dspContents(all, d.id), "the high-pass, the low-pass and 1 EQ stage");
  // On any other speaker the low-pass isn't in use.
  const none = { ...sub, lowPass: { ...sub.lowPass, on: false } };
  assert.equal(dspContents(none, d.id), "");
  assert.equal(dspFormat.supports!(d, none), "No high-pass or EQ on");
});

test("EQ aimed at another box is known as such; one that is off, or for every box, isn't (#1962)", () => {
  const s = base();
  const [a, b] = s.designs;
  const aimed = (target: string, on = true) => ({ ...s, eq: [{ ...s.eq[0]!, target, on }] });
  assert.equal(eqElsewhere(aimed(b!.id), a!.id), true);
  assert.equal(eqElsewhere(aimed(a!.id), a!.id), false);
  assert.equal(eqElsewhere(aimed("all"), a!.id), false);
  assert.equal(eqElsewhere(aimed(b!.id, false), a!.id), false);
});
