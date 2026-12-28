import { test } from "node:test";
import assert from "node:assert/strict";
import { labsFromUrl } from "../src/labs.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, canonical, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, encodeState } from "../src/state.ts";
import { boxSummary, ROLE_TYPES, WAY_COLOR, WAY_LETTER } from "../src/wayStyle.ts";
import { addWayRows, addWayRowsFor, type DbIndex, type LoadedDriver } from "../src/library.ts";

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
};

test("labs: ?labs= switches one on and it stays on; -name switches it off", () => {
  assert.equal(labsFromUrl("").has("multiway"), false);
  assert.equal(labsFromUrl("?labs=multiway").has("multiway"), true);
  assert.equal(labsFromUrl("?x=1").has("multiway"), true);
  assert.equal(labsFromUrl("?labs=-multiway").has("multiway"), false);
});

const tweeter: LoadedDriver = { id: "sb-acoustics/sb26adc-c000-4", name: "SB Acoustics SB26ADC-C000-4", brand: "SB Acoustics", nominal_ohms: 4, ts: { fs: 680, qms: 2.7, qes: 1.88, re: 3.2, sd_cm2: 6.2, vas_l: 0.0086, mms_g: 0.38, bl: 1.6 }, xmax_mm: 0.6, pe_w: 120 };
const mid: LoadedDriver = { id: "x/m4", name: "Example M4", brand: "Example", nominal_ohms: 8, ts: { fs: 80, qms: 4, qes: 0.5, re: 6, sd_cm2: 50, vas_l: 2 }, xmax_mm: 3, pe_w: 40 };

test("a new way: the database driver, a sized sealed box or none, its driver count; the woofer untouched", () => {
  const t = newWayFields(DEFAULT_STATE, tweeter, "none", 1);
  assert.equal(t.driverName, tweeter.name);
  assert.equal(t.driverOrigin, tweeter.id);
  assert.deepEqual(t.designs.map((d) => [d.kind, d.name]), [["ib", "No box"]]);
  const m = newWayFields(DEFAULT_STATE, mid, "sealed", 2);
  assert.equal(m.drivers, 2);
  assert.equal(m.designs.length, 1);
  assert.equal(m.designs[0]!.kind, "sealed");
  assert.notEqual(m.designs[0]!.vb_l, 40, "sized for the driver, not the default 40 L");
  const one = addWay(DEFAULT_STATE, "tweeter", t);
  assert.ok(typeof one !== "string");
  const two = addWay(one.state, "mid", m);
  assert.ok(typeof two !== "string");
  assert.equal(two.index, 1);
  const s = two.state;
  assert.deepEqual(s.speaker!.ways.map((w) => w.role), ["woofer", "mid", "tweeter"]);
  assert.equal(viewOf(s, 2).driverName, tweeter.name);
  assert.equal(viewOf(s, 0).driverName, DEFAULT_STATE.driverName);
  assert.deepEqual(viewOf(s, 0).designs, DEFAULT_STATE.designs);
  // Survives a link.
  const back = decodeState(encodeState(s))!;
  assert.deepEqual(canonical(back).speaker!.ways.map((w) => w.role), ["woofer", "mid", "tweeter"]);
  assert.equal(viewOf(back, 1).drivers, 2);
});

test("way styling: a colour and a letter per role; box summary; tweeter role lists tweeters", () => {
  assert.equal(new Set(Object.values(WAY_COLOR)).size, 8);
  assert.equal(new Set(Object.values(WAY_LETTER)).size, 8);
  assert.deepEqual(ROLE_TYPES.tweeter, ["tweeter"]);
  assert.equal(boxSummary({ ...DEFAULT_STATE, designs: newWayFields(DEFAULT_STATE, tweeter, "none", 1).designs }), "no box");
  assert.match(boxSummary(DEFAULT_STATE), / L$/);
});

test("in the speaker and a shared box: per way, checked, and kept in links", async () => {
  const { setWayXo, speakerDesign } = await import("../src/speaker.ts");
  const woofer2 = newWayFields(DEFAULT_STATE, mid, "sealed", 1);
  const r = addWay(DEFAULT_STATE, "woofer", woofer2);
  assert.ok(typeof r !== "string");
  let s = r.state;
  const [w1, w2] = s.speaker!.ways;
  // The second woofer shares the first's box; the first can't share the second's (a higher way).
  s = setWayXo(s, 1, { sharesBoxWith: w1!.id });
  assert.equal(s.speaker!.ways[1]!.sharesBoxWith, w1!.id);
  assert.equal(setWayXo(s, 0, { sharesBoxWith: w2!.id }).speaker!.ways[0]!.sharesBoxWith, null);
  // The woofer's ported box in the speaker; hiding it only hides its curves: it stays in the speaker
  // (#1251 T-046). A box that's gone falls back to the first that's on.
  const ported = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  s = setWayXo(s, 0, { inSpeaker: ported.id });
  assert.equal(speakerDesign(viewOf(s, 0), s.speaker!.ways[0]!.inSpeaker)!.id, ported.id);
  const off = { ...viewOf(s, 0), designs: viewOf(s, 0).designs.map((d) => (d.id === ported.id ? { ...d, on: false } : d)) };
  assert.equal(speakerDesign(off, ported.id)!.id, ported.id);
  assert.equal(speakerDesign(off, "gone")!.id, DEFAULT_STATE.designs.find((d) => d.on)!.id);
  // The Boxes tab's badge counts every box, hidden ones too.
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8"), /boxes: String\(state\.designs\.length\)/);
  const back = canonical(decodeState(encodeState(s))!);
  assert.equal(back.speaker!.ways[0]!.inSpeaker, ported.id);
  assert.equal(back.speaker!.ways[1]!.sharesBoxWith, w1!.id);
  assert.equal(boxSummary(viewOf(s, 1), null, "woofer"), "in the woofer's box");
});

test("a shared box is always a way's own: no chains by an edit or from a link", async () => {
  const { setWayXo } = await import("../src/speaker.ts");
  let s = DEFAULT_STATE;
  for (const role of ["woofer", "woofer", "tweeter"] as const) {
    const r = addWay(s, role, newWayFields(DEFAULT_STATE, mid, "sealed", 1));
    if (typeof r !== "string") s = r.state;
  }
  const [w0, w1] = s.speaker!.ways;
  s = setWayXo(s, 2, { sharesBoxWith: w1!.id });
  assert.equal(s.speaker!.ways[2]!.sharesBoxWith, w1!.id);
  // Way 1 holds way 2: it can't share way 0's box now.
  assert.equal(setWayXo(s, 1, { sharesBoxWith: w0!.id }).speaker!.ways[1]!.sharesBoxWith, null);
  // A link with the chain anyway: the way whose host shares gets its own box again.
  const chained = { ...s, speaker: { ...s.speaker!, ways: s.speaker!.ways.map((w, i) => (i === 1 ? { ...w, sharesBoxWith: w0!.id } : w)) } };
  const back = canonical(decodeState(encodeState(chained))!).speaker!.ways;
  assert.deepEqual(back.map((w) => w.sharesBoxWith), [null, w0!.id, null, null]);
});

test("way names number a repeated role", async () => {
  const { wayName } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "woofer", newWayFields(DEFAULT_STATE, mid, "sealed", 1));
  assert.ok(typeof r !== "string");
  assert.deepEqual([wayName(r.state, 0), wayName(r.state, 1)], ["Woofer 1", "Woofer 2"]);
  const t = addWay(r.state, "tweeter", newWayFields(DEFAULT_STATE, tweeter, "none", 1));
  assert.ok(typeof t !== "string");
  assert.equal(wayName(t.state, 2), "Tweeter");
  assert.equal(wayName(DEFAULT_STATE, 0), "Woofer");
});

test("a multi-way speaker's charts span each way's range: a tweeter 100 Hz–20 kHz, the woofer 10 Hz–20 kHz; 1-way keeps the bass range", async () => {
  const { simOptionsOf } = await import("../src/sim.ts");
  const { addWay, newWay, viewOf } = await import("../src/speaker.ts");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  const tw = simOptionsOf(viewOf(r.state, 1));
  assert.deepEqual([tw.fMin, tw.fMax], [100, 20000]);
  const wf = simOptionsOf(viewOf(r.state, 0));
  assert.deepEqual([wf.fMin, wf.fMax], [10, 20000]);
  assert.equal(simOptionsOf(DEFAULT_STATE).fMax, 500);
  // A subwoofer way keeps the bass range, like a 1-way project (up to 1 kHz with the baffle step on).
  const sub = { ...r.state, speaker: { ...r.state.speaker, ways: r.state.speaker.ways.map((w, i) => (i === 0 ? { ...w, role: "subwoofer" as const } : w)) } };
  const sw = simOptionsOf(viewOf(sub, 0));
  assert.equal(sw.fMin, 10);
  assert.ok(sw.fMax === 500 || sw.fMax === 1000, `sub fMax ${sw.fMax}`);
});

test("files-only tweeters (the maker's FRD/ZMA, no Vas) are offered for a new way, and a box for one isn't sized", () => {
  // #551: the 14 Dayton tweeters sit in index.filesOnly and never reached Add a tweeter.
  const db: DbIndex = {
    drivers: [{ id: "sb-acoustics/sb26adc-c000-4", brand: "SB Acoustics", model: "SB26ADC-C000-4", type: "tweeter", ohms: 4 }],
    passiveRadiators: [],
    filesOnly: [{ id: "dayton-audio/nd25fa-4", brand: "Dayton Audio", model: "ND25FA-4", type: "tweeter", ohms: 4, fs: 1100, sd_cm2: 4.9 }],
  };
  assert.deepEqual(addWayRows(db).map((r) => r.id), ["sb-acoustics/sb26adc-c000-4", "dayton-audio/nd25fa-4"]);
  assert.equal(addWayRows({ ...db, filesOnly: undefined }).length, 1);
  // #1286 item 5 (T-020): only a tweeter way offers them; "Not sure" and the first way list the Driver tab's drivers.
  assert.equal(addWayRowsFor(db, "tweeter", false).length, 2);
  assert.equal(addWayRowsFor(db, "supertweeter", false).length, 2);
  assert.deepEqual(addWayRowsFor(db, "driver", false).map((r) => r.id), ["sb-acoustics/sb26adc-c000-4"]);
  assert.equal(addWayRowsFor(db, "tweeter", true).length, 1);
  const filesOnly: LoadedDriver = { id: "dayton-audio/nd25fa-4", name: "Dayton Audio ND25FA-4", brand: "Dayton Audio", nominal_ohms: 4, ts: { fs: 1100, qms: 2, qes: 3.1, re: 3.5, sd_cm2: 4.9 } };
  for (const box of ["none", "sealed"] as const) {
    const w = newWayFields(DEFAULT_STATE, filesOnly, box, 1);
    assert.equal(w.ts.vas_l, undefined, "no Vas carried over from the previous driver");
    assert.equal(w.designs.length, 1);
    for (const v of Object.values(w.designs[0]!)) if (typeof v === "number") assert.ok(Number.isFinite(v));
  }
});

test("a second woofer makes it a 2.5-way (#1253 item 4, T-077): the crossover's name counts it a half", async () => {
  const { wayCountLabel } = await import("../src/speaker.ts");
  const r = addWay(DEFAULT_STATE, "woofer", newWayFields(DEFAULT_STATE, mid, "sealed", 1));
  assert.ok(typeof r !== "string");
  assert.equal(wayCountLabel(r.state), "2", "two woofers alone are two ways (#1659)");
  const t = addWay(r.state, "tweeter", newWayFields(DEFAULT_STATE, tweeter, "none", 1));
  assert.ok(typeof t !== "string");
  assert.equal(wayCountLabel(t.state), "2.5");
  const plain = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, tweeter, "none", 1));
  assert.ok(typeof plain !== "string");
  assert.equal(wayCountLabel(plain.state), "2");
  // The draft's name and a share's title count the ways as the crossover does (#1659).
  const { draftName } = await import("../src/drafts.ts");
  const { shareTitle } = await import("../src/formats/csv.ts");
  for (const [s, n] of [[r.state, "2"], [t.state, "2.5"], [plain.state, "2"]] as const) {
    assert.ok(draftName(s).endsWith(` ${n}-way`), draftName(s));
    assert.ok(shareTitle(s).startsWith(`${n}-way: `), shareTitle(s));
  }
});
