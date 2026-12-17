/**
 * Build a pair (#1127): Build › Box › Speakers (1 or 2). Saved in the project and the link (one
 * speaker costs nothing); the cut list's quantities, the sheet layout and the parts list count for
 * every speaker; one speaker is exactly as before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutSheets, piecesOf, type Part } from "@sbg/engine";
import { buildCutOf, cutForSpeakers } from "../src/buildCut.ts";
import { freecadFor, pairNote } from "../src/freecadExport.ts";
import { partsCsv, partsList, valueFor } from "../src/partsList.ts";
import { buildQty, compactState, DEFAULT_STATE, decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../src/state.ts";
import { SHARED_KEYS } from "../src/speaker.ts";
import type { SpeakerResult } from "../src/speakerSim.ts";

const none = new Map();
const pair = (s: AppState): AppState => ({ ...s, build: { speakers: 2 } });
/** The default project's ported box, linked to the calculator (a port tube and a driver cutout). */
const ported = (): AppState => {
  const d = DEFAULT_STATE.designs.find((x) => x.kind === "vented")!;
  return { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: d.id } };
};

test("#1127: one speaker by default, shared by every way; the default costs nothing in a link", async () => {
  assert.deepEqual(DEFAULT_STATE.build, { speakers: 1 });
  assert.equal(buildQty(DEFAULT_STATE), 1);
  assert.ok((SHARED_KEYS as readonly string[]).includes("build"));
  assert.equal("build" in compactState(DEFAULT_STATE), false);
  assert.equal("build" in compactState(ported()), false);
  // A link written before #1127 (no build field) opens as one speaker.
  const raw = JSON.parse(Buffer.from(encodeState(ported()).replace(/^s=/, ""), "base64url").toString());
  delete raw.build;
  const old = decodeState("s=" + Buffer.from(JSON.stringify(raw)).toString("base64url"))!;
  assert.deepEqual(old.build, { speakers: 1 });
  // Anything but 2 reads as 1.
  const odd = decodeState("s=" + Buffer.from(JSON.stringify({ ...raw, build: { speakers: 7 } })).toString("base64url"))!;
  assert.equal(buildQty(odd), 1);
});

test("#1127: a pair survives the short and the long link", async () => {
  const s = pair(ported());
  assert.deepEqual(compactState(s).build, { speakers: 2 });
  assert.equal(buildQty((await decodeStateAny(await encodeStateShort(s)))!), 2);
  assert.equal(buildQty(decodeState(encodeState(s))!), 2);
});

test("#1127: the cut list for a pair: every panel and hole twice; sizes and places one cabinet's", () => {
  const one = buildCutOf(ported(), "box", none, none, 330);
  assert.equal(one.kind, "cut");
  if (one.kind !== "cut") return;
  // One speaker: the cut list itself, untouched.
  assert.equal(cutForSpeakers(one.c, 1), one.c);
  const two = cutForSpeakers(one.c, 2);
  assert.deepEqual(two.panels.map((p) => p.qty), one.c.panels.map((p) => p.qty * 2));
  assert.deepEqual(two.holes.map((h) => h.qty), one.c.holes.map((h) => h.qty * 2));
  assert.ok(one.c.holes.length > 0, "the case has holes");
  assert.deepEqual(two.panels.map((p) => [p.name, p.a, p.b]), one.c.panels.map((p) => [p.name, p.a, p.b]));
  assert.deepEqual(two.holes.map((h) => h.at), one.c.holes.map((h) => h.at));
  assert.ok(Math.abs(two.area_m2 - 2 * one.c.area_m2) < 1e-12);
  // The cut list worked out for a pair is the same one cabinet's (Checks count it once).
  const again = buildCutOf(pair(ported()), "box", none, none, 330);
  assert.ok(again.kind === "cut" && JSON.stringify(again.c) === JSON.stringify(one.c));
});

test("#1127: the sheet layout places both speakers' panels; more sheets when one won't take them", () => {
  const one = buildCutOf(ported(), "box", none, none, 330);
  if (one.kind !== "cut") return assert.fail("no cut list");
  const two = cutForSpeakers(one.c, 2);
  const placed = (l: ReturnType<typeof layoutSheets>) => l.sheets.reduce((a, s) => a + s.length, 0);
  const big = [2440, 1220, 3] as const;
  const l1 = layoutSheets(piecesOf(one.c), ...big);
  const l2 = layoutSheets(piecesOf(two), ...big);
  assert.equal(placed(l2), 2 * placed(l1));
  // Twice the wood: more of the one sheet, or a second sheet.
  assert.ok(l2.sheets.length > l1.sheets.length || l2.used > l1.used);
  // A sheet that takes one speaker's panels only: the pair needs more.
  const small = [1000, 1000, 3] as const;
  const s1 = layoutSheets(piecesOf(one.c), ...small);
  const s2 = layoutSheets(piecesOf(two), ...small);
  assert.equal(placed(s2), 2 * placed(s1));
  assert.ok(s2.sheets.length > s1.sheets.length, `${s1.sheets.length} → ${s2.sheets.length} sheets`);
});

test("#1127: the parts list for a pair: '2 × ' before each value in the list; the .csv's Qty column 2 (#1151); one speaker unchanged", () => {
  const f = Array.from({ length: 50 }, (_, k) => 20 * 1000 ** (k / 49));
  const result = { f, ways: [{ zBank: f.map(() => ({ re: 8, im: 0 })) }] } as unknown as SpeakerResult;
  const cap: Part = { pos: "series", kind: "C", C: 17.4 };
  const list = partsList(result, [[cap]], 100, "exact");
  assert.equal(valueFor(list[0]!.value, 2), "2 × 17.4 µF");
  assert.equal(valueFor(list[0]!.value, 1), "17.4 µF");
  assert.equal(valueFor("—", 2), "—");
  assert.equal(partsCsv(list, ["Tweeter"], 100, "exact", 1), partsCsv(list, ["Tweeter"], 100, "exact"));
  const row = partsCsv(list, ["Tweeter"], 100, "exact", 2).split("\n")[2]!;
  assert.match(row, /^Tweeter,C1,C,In line,2,17\.4 µF,/);
  assert.match(partsCsv(list, ["Tweeter"], 100, "exact", 2).split("\n")[1]!, /^Way,Part,Kind,Position,Qty,Value,/);
  assert.match(partsCsv(list, ["Tweeter"], 100, "exact").split("\n")[2]!, /^Tweeter,C1,C,In line,1,17\.4 µF,/);
});

test("#1127: the FreeCAD macro models one cabinet and says it's for 2 speakers; nothing for one", () => {
  assert.deepEqual(pairNote(1), []);
  assert.deepEqual(pairNote(2), ["One cabinet, for 2 speakers: build it twice."]);
  const v = DEFAULT_STATE.volume;
  const one = freecadFor(v, null, "Box", null, []);
  const two = freecadFor(v, null, "Box", null, [], 2);
  assert.ok(typeof one !== "string" && typeof two !== "string");
  assert.deepEqual(freecadFor(v, null, "Box", null, [], 1), one);
  assert.ok(!one.text.includes("speakers"));
  assert.match(two.text, /^# One cabinet, for 2 speakers: build it twice\.$/m);
  assert.equal(two.text.replace(/^# One cabinet, for 2 speakers: build it twice\.\n/m, ""), one.text);
});
