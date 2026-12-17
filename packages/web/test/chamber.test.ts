import { test } from "node:test";
import assert from "node:assert/strict";
import { netVolume } from "@sbg/engine";
import { setChamber } from "../src/cabinet.ts";
import { chambersOf, SHELF_LIMIT } from "../src/chamber.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { addWay, compactWayXo, newWay, newWayXo, removeWay, setWayXo, speakerFrom, viewOf, wayFieldsOf, type WayState } from "../src/speaker.ts";
import { linkedDesign, volumeFor } from "../src/sim.ts";
import { DEFAULT_STATE, decodeState, encodeState, newDesign, type AppState } from "../src/state.ts";
import type { LoadedDriver } from "../src/library.ts";

/** A 4-inch mid in a sealed box of `vb` litres (cone 50 cm², 0.11 L behind the baffle). */
const midFields = (vb: number): WayState =>
  newWay({
    driverName: "Test mid",
    ts: { ...DEFAULT_STATE.ts, fs: 70, qms: 3, qes: 0.5, vas_l: 3, re: 5.6, sd_cm2: 50 },
    designs: [{ ...newDesign("sealed", []), vb_l: vb }],
    volume: { ...DEFAULT_STATE.volume, driverDisp_l: 0.11 },
  });

/** Woofer (the example driver, its default 40 × 50 × 45 cm box) + mid + tweeter. */
function threeWay(vb = 2.4, base: AppState = DEFAULT_STATE): AppState {
  let r = addWay(base, "mid", midFields(vb));
  assert.ok(typeof r !== "string");
  r = addWay(r.state, "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, sd_cm2: 7 }, designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}
const hostId = (s: AppState) => s.speaker!.ways[0]!.id;

test("box inside the box: sized round the mid's cutout, as deep as its box needs, picked when a shelf would be far bigger", () => {
  const s0 = threeWay();
  const s = setWayXo(s0, 1, { chamberIn: hostId(s0) });
  const [c] = chambersOf(s);
  assert.ok(c);
  assert.equal(c.shape, "box");
  assert.equal(c.auto, true);
  // Cutout from 50 cm² = 89 mm; 25 mm clear each side, to 5 mm: 140 × 140.
  assert.deepEqual([c.inside.w, c.inside.h], [140, 140]);
  assert.ok(Math.abs(c.net_l - 2.4) < 0.05, `net ${c.net_l}`);
  assert.ok(c.net_l >= 2.4 - 1e-9);
  // Walls of the cabinet's 18 mm on five sides (the front is the cabinet's).
  assert.deepEqual([c.outer.w, c.outer.h, c.outer.d], [176, 176, c.inside.d + 18]);
  assert.ok(Math.abs(c.takes_l - (176 * 176 * (c.inside.d + 18)) / 1e6) < 1e-9);
  assert.deepEqual(c.panels.map((p) => [p.qty, p.a, p.b]), [[1, 176, 176], [2, 176, c.inside.d], [2, 140, c.inside.d]]);
  assert.ok(c.otherNet_l > SHELF_LIMIT * 2.4, "a shelf across 40 × 45 cm is far bigger than 2.4 L");
  // The default layout leaves room round a box chamber: no cutout reaches into it.
  assert.deepEqual(c.warnings, []);
});

test("shelf: across the cabinet, picked when it is close to the mid's box; one divider at the top, two in between", () => {
  // A narrow tower: 20 × 100 × 25 cm outside, 164 × 214 mm inside. The mid's frame needs 139 mm: 4.9 L.
  const tower: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, width_cm: 20, height_cm: 100, depth_cm: 25 } };
  const t0 = threeWay(4, tower);
  const s = setWayXo(t0, 1, { chamberIn: hostId(t0) });
  const [c] = chambersOf(s);
  assert.ok(c);
  assert.equal(c.shape, "shelf");
  assert.deepEqual([c.inside.w, c.inside.d], [164, 214]);
  assert.ok(c.net_l >= 4 - 1e-9 && c.net_l <= SHELF_LIMIT * 4);
  assert.equal(c.dividers, 2);
  assert.equal(c.panels[0]!.qty, 2);
  assert.ok(Math.abs(c.takes_l - ((c.inside.h + 2 * 18) * 164 * 214) / 1e6) < 1e-9);
  // Mid at the very top: one divider.
  const top = setWayXo(s, 1, { y_cm: 3 });
  assert.equal(chambersOf(top)[0]!.dividers, 1);
  // A shelf chosen where it is far too big says so.
  const big = setWayXo(threeWay(), 1, { chamberIn: hostId(threeWay()), chamberShape: "shelf" });
  const b = chambersOf(big)[0]!;
  assert.equal(b.shape, "shelf");
  assert.equal(b.auto, false);
  assert.match(b.warnings.join(" "), /can't be smaller than the Mid's frame/);
});

test("box inside the box at the cabinet's top: no top board of its own, the cabinet's top closes it (same inside)", () => {
  const s0 = threeWay();
  const s = setWayXo(s0, 1, { chamberIn: hostId(s0) });
  const mid = chambersOf(s)[0]!;
  assert.equal(mid.shape, "box");
  assert.deepEqual(mid.open, { top: false, bottom: false, left: false, right: false });
  assert.deepEqual(mid.panels.map((p) => [p.name, p.qty]), [["Mid chamber: back", 1], ["Mid chamber: top and bottom", 2], ["Mid chamber: sides", 2]]);
  // Mid near the top: the chamber's top would leave less than a board's gap under the cabinet's.
  const top = chambersOf(setWayXo(s, 1, { y_cm: 10 }))[0]!;
  assert.deepEqual(top.open, { top: true, bottom: false, left: false, right: false });
  assert.equal(top.outer.y, 18);
  assert.equal(top.outer.h, top.inside.h + 18);
  assert.deepEqual(top.inside, mid.inside);
  assert.ok(Math.abs(top.net_l - mid.net_l) < 1e-9);
  assert.ok(top.takes_l < mid.takes_l);
  assert.deepEqual(top.panels.map((p) => [p.name, p.qty]), [["Mid chamber: back", 1], ["Mid chamber: bottom", 1], ["Mid chamber: sides", 2]]);
  // Its sides run up to the cabinet's top: as tall as the inside.
  assert.equal(top.panels[2]!.a, Math.max(top.inside.h, top.inside.d));
  assert.ok(!top.warnings.some((w) => /sits outside/.test(w)));
});

test("the host's net volume takes the chamber off; the mid keeps its own box; setChamber keeps the host's net", () => {
  const s0 = threeWay();
  const before = volumeFor(s0, undefined).net_l;
  const s = setWayXo(s0, 1, { chamberIn: hostId(s0) });
  const c = chambersOf(s)[0]!;
  const r = volumeFor(s, undefined);
  assert.ok(Math.abs(before - r.net_l - c.takes_l) < 1e-9);
  assert.ok(r.deductions.some((d) => d.label === "Mid chamber"));
  // Only the host: the mid's and the tweeter's Build are as they were.
  for (const k of [1, 2]) assert.equal(volumeFor(viewOf(s, k), undefined).net_l, volumeFor(viewOf(s0, k), undefined).net_l);

  const linked: AppState = { ...s0, volume: { ...s0.volume, link: s0.designs[0]!.id } };
  const keep = volumeFor(linked, linkedDesign(linked)).net_l;
  const on = setChamber(linked, 1, 0);
  assert.ok(typeof on !== "string");
  assert.ok(Math.abs(volumeFor(on, linkedDesign(on)).net_l - keep) < 0.1, "the woofer's box stays the same size inside");
  assert.ok(on.volume.height_cm > linked.volume.height_cm, "the cabinet grows");
  const off = setChamber(on, 1, null);
  assert.ok(typeof off !== "string");
  assert.equal(off.speaker!.ways[1]!.chamberIn, null);
  assert.ok(Math.abs(volumeFor(off, linkedDesign(off)).net_l - keep) < 0.1);
  assert.equal(setChamber(s0, 2, 0), "Only a mid or mid-bass is built as a chamber.");
});

test("chambers that can't be are dropped: lowest way, a tweeter, a host that is itself a chamber; removing the host frees the mid", () => {
  const s = threeWay();
  const id = hostId(s);
  assert.equal(setWayXo(s, 2, { chamberIn: id }).speaker!.ways[2]!.chamberIn, null, "a tweeter");
  assert.equal(setWayXo(s, 0, { chamberIn: s.speaker!.ways[1]!.id }).speaker!.ways[0]!.chamberIn, null, "the lowest way");
  const on = setWayXo(s, 1, { chamberIn: id });
  assert.equal(on.speaker!.ways[1]!.chamberIn, id);
  // A link that claims more than can be: fixed on the way in.
  const raw = JSON.parse(JSON.stringify({ ...on.speaker, ways: on.speaker!.ways.map((w, i) => (i === 2 ? { ...w, chamberIn: id } : w)) }));
  const back = speakerFrom(raw, (w) => w as unknown as WayState)!;
  assert.deepEqual(back.ways.map((w) => w.chamberIn), [null, id, null]);
  const gone = removeWay(on, 0);
  assert.ok(gone.speaker!.ways.every((w) => w.chamberIn === null));
});

test("links and project files keep the chamber; links without one are as before", () => {
  const s = setWayXo(threeWay(), 1, { chamberIn: hostId(threeWay()), chamberShape: "box" });
  const d = decodeState(encodeState(s))!;
  assert.equal(d.speaker!.ways[1]!.chamberIn, s.speaker!.ways[1]!.chamberIn);
  assert.equal(d.speaker!.ways[1]!.chamberShape, "box");
  assert.ok(Math.abs(chambersOf(d)[0]!.takes_l - chambersOf(s)[0]!.takes_l) < 1e-9);
  // A way with no chamber writes nothing new.
  const plain = compactWayXo(newWayXo("w2", "mid"));
  assert.equal("chamberIn" in plain || "chamberShape" in plain, false);
});

test("an overlapping driver is named, with how far it reaches into the chamber", () => {
  const s = setWayXo(setWayXo(threeWay(), 1, { chamberIn: hostId(threeWay()) }), 0, { y_cm: 22 });
  const [c] = chambersOf(s);
  assert.match(c!.warnings.join(" "), /The Woofer's cutout reaches \d+\.\d cm into the Mid chamber/);
});

test("a new way's Build starts from its own driver and box, not the example project's", () => {
  const d: LoadedDriver = { id: "x/mid", name: "Test mid", brand: "Test", nominal_ohms: 8, ts: { fs: 70, qms: 3, qes: 0.5, vas_l: 3, re: 5.6, sd_cm2: 50 } };
  const w = newWayFields(DEFAULT_STATE, d, "sealed", 1);
  const v = { ...DEFAULT_STATE, ...wayFieldsOf({ ...DEFAULT_STATE, ...w } as AppState) } as AppState;
  const vb = (w.designs[0] as { vb_l: number }).vb_l;
  assert.equal(w.volume.link, "none");
  assert.ok(w.volume.driverDisp_l < 0.5, `displacement ${w.volume.driverDisp_l} L, not the example's 1.8 L`);
  assert.ok(Math.abs(volumeFor(v, w.designs[0]).net_l - vb) < 0.1, "sized for its box");
});

test("engine: chambers are deductions of their own", () => {
  const shape = { kind: "box" as const, width_cm: 40, height_cm: 50, depth_cm: 45 };
  const a = netVolume({ shape, wall_mm: 18 });
  const b = netVolume({ shape, wall_mm: 18, chambers: [{ label: "Mid chamber", litres: 4.5 }] });
  assert.ok(Math.abs(a.net_l - b.net_l - 4.5) < 1e-12);
  assert.deepEqual(b.deductions.at(-1), { label: "Mid chamber", litres: 4.5 });
});

test("UI helpers: the speaker bar says chamber, a shelf's size can become the mid's box, Add a way's chamber builds one", async () => {
  const { boxSummary } = await import("../src/wayStyle.ts");
  const { setSpeakerVb } = await import("../src/cabinet.ts");
  const s0 = threeWay();
  const on = setChamber(s0, 1, 0, "shelf");
  assert.ok(typeof on !== "string");
  const mid = viewOf(on, 1);
  assert.equal(boxSummary(mid, on.speaker!.ways[1]!.inSpeaker, undefined, true), "chamber 2.4 L");
  const c = chambersOf(on)[0]!;
  const grown = setSpeakerVb(on, 1, c.net_l);
  assert.equal((viewOf(grown, 1).designs[0] as { vb_l: number }).vb_l, Math.round(c.net_l * 10) / 10);
  // The woofer's box is untouched by the mid's Vb change.
  assert.deepEqual(grown.designs, on.designs);
  // "chamber" from Add a way: a sealed box for the driver, then setChamber.
  const d: LoadedDriver = { id: "x/mid", name: "Test mid", brand: "Test", nominal_ohms: 8, ts: { fs: 70, qms: 3, qes: 0.5, vas_l: 3, re: 5.6, sd_cm2: 50 } };
  const r = addWay(DEFAULT_STATE, "mid", newWayFields(DEFAULT_STATE, d, "chamber", 1));
  assert.ok(typeof r !== "string");
  assert.equal(viewOf(r.state, r.index).designs[0]!.kind, "sealed");
  const placed = setChamber(r.state, r.index, 0);
  assert.ok(typeof placed !== "string");
  assert.equal(chambersOf(placed).length, 1);
});

test("one cut list: the woofer's cabinet carries the chamber's panels and every way's cutout with its height", async () => {
  const { cabinetFront } = await import("../src/chamber.ts");
  const { cutList, baffleHolesOf } = await import("@sbg/engine");
  const s0 = threeWay();
  const s = setWayXo(s0, 1, { chamberIn: hostId(s0) });
  const f = cabinetFront(s);
  assert.equal(f.chambers.length, 1);
  assert.deepEqual(f.panels, chambersOf(s)[0]!.panels);
  // Mid into its chamber; the tweeter (no box) on the front, size from its datasheet; nothing for the mid's own Build.
  assert.deepEqual(f.holes.map((h) => [h.name, h.chamber, h.cutout_mm > 0]), [["Mid", true, true], ["Tweeter", false, false]]);
  assert.equal(f.own.length, 1);
  const ys = [f.holes[1]!.at[0]!.y, f.holes[0]!.at[0]!.y, f.own[0]!.y];
  assert.deepEqual([...ys].sort((a, b) => a - b), ys, "tweeter above mid above woofer");
  assert.deepEqual(cabinetFront(viewOf(s, 1)).holes, [], "the mid's own view carries nothing");
  const v = s.volume;
  const c = cutList({
    width: v.width_cm * 10, height: v.height_cm * 10, depth: v.depth_cm * 10, wall: v.wall_mm,
    drivers: { count: 1, cutout: 137, at: f.own },
    frontHoles: f.holes.map((h) => ({ name: `${h.name} cutout`, qty: h.at.length, diameter: h.cutout_mm, where: "Front", at: h.at })),
    extraPanels: f.panels,
  });
  assert.ok(c.panels.some((p) => p.name === "Mid chamber: back"));
  assert.deepEqual(c.holes.map((h) => h.name), ["Driver cutout", "Mid cutout", "Tweeter cutout"]);
  assert.deepEqual(c.holes[0]!.at, f.own);
  // FreeCAD: a cutout with no size yet is left out, and said so.
  const m = baffleHolesOf(c);
  assert.equal(m.holes.length, 2);
  assert.match(m.skipped.join(" "), /tweeter cutout: no size yet/);
});

test("3D and FreeCAD: the chamber's walls inside the box, every hole where Layout puts it, the port below", async () => {
  const { chamberPanels, freecadMacro, buildBoxPanels } = await import("@sbg/engine");
  const { frontLayout } = await import("../src/chamber.ts");
  const { meshForState } = await import("../src/preview3d.ts");
  // A 70 cm tall cabinet: room for the port below the 12-inch example woofer.
  const tall: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, height_cm: 70 } };
  const s0 = threeWay(2.4, tall);
  const s = setWayXo(s0, 1, { chamberIn: hostId(s0) });
  const c = chambersOf(s)[0]!;
  const v = s.volume;
  const box = { width: v.width_cm * 10, height: v.height_cm * 10, depth: v.depth_cm * 10, wall: v.wall_mm };
  const walls = chamberPanels({ name: "Mid", shape: c.shape, outer: c.outer, dividers: c.dividers }, box);
  assert.equal(walls.length, 5);
  assert.ok(walls.every((p) => p.inside && p.role === "chamber"));
  // Walls + the air inside = the chamber's outside (what it takes from the box).
  const vol = (p: (typeof walls)[number]) => {
    const xs = p.profile.map((q) => q[0]), ys = p.profile.map((q) => q[1]);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * (p.z1 - p.z0);
  };
  const air = c.inside.w * c.inside.h * c.inside.d;
  assert.ok(Math.abs((walls.reduce((a, p) => a + vol(p), 0) + air) / 1e6 - c.takes_l) < 1e-6);
  // Panel sizes match the cut list's.
  assert.deepEqual([...new Set(walls.map((p) => `${p.blank.a}×${p.blank.b}`))].sort(), [...new Set(c.panels.map((p) => `${p.a}×${p.b}`))].sort());
  // The port goes below the woofer, clear of the chamber.
  const lay = frontLayout(s, 137, [{ kind: "port", diameter: 96 }])!;
  const p = lay.holes.find((h) => h.kind === "port")!;
  const woofer = lay.holes.find((h) => h.kind === "driver" && h.diameter === 137)!;
  assert.equal(p.on, "front");
  assert.ok(p.y - 48 > woofer.y + 68.5 && p.y - 48 > c.outer.y + c.outer.h);
  // At 50 cm there's no room under it: the port goes on the back, and the cut list says why.
  const short = setWayXo(threeWay(), 1, { chamberIn: hostId(threeWay()) });
  const back = frontLayout(short, 137, [{ kind: "port", diameter: 96 }])!;
  assert.equal(back.holes.find((h) => h.kind === "port")!.on, "back");
  assert.match(back.notes.join(" "), /No room for the port below the drivers and the chamber/);
  // 3D: chamber pieces in the mesh.
  const m = meshForState(s);
  assert.equal(m.parts.filter((x) => x.role === "chamber").length, 5);
  // FreeCAD: the chamber's walls don't count towards the outer shell's volume check.
  const set = buildBoxPanels({ ...box, holes: [] });
  set.panels.push(...walls);
  const macro = freecadMacro(set, { name: "t" });
  assert.equal((macro.match(/pieces \+= shape\.Volume/g) ?? []).length, set.panels.length - 5);
});

test("shelf: one divider at the cabinet's top or bottom, two in between", async () => {
  const { chamberPanels } = await import("@sbg/engine");
  const box = { width: 200, height: 1000, depth: 250, wall: 18 };
  const mid = chamberPanels({ name: "Mid", shape: "shelf", outer: { x: 18, y: 300, w: 164, h: 175, d: 214 }, dividers: 2 }, box);
  assert.deepEqual(mid.map((p) => p.id), ["mid-divider-top", "mid-divider-bottom"]);
  const top = chamberPanels({ name: "Mid", shape: "shelf", outer: { x: 18, y: 18, w: 164, h: 157, d: 214 }, dividers: 1 }, box);
  assert.deepEqual(top.map((p) => p.id), ["mid-divider-bottom"]);
  assert.deepEqual(top[0]!.profile[0], [18, 1000 - 18 - 157]);
});

test("Add a way: a boxed way starts with a sealed box (in a box cabinet, its space in the one cabinet, #1052); tweeters with no box", async () => {
  const { defaultWayBox } = await import("../src/newWayFields.ts");
  assert.equal(defaultWayBox("mid", "box"), "sealed");
  assert.equal(defaultWayBox("mid", "cylinder"), "sealed");
  assert.equal(defaultWayBox("midbass", "box"), "sealed");
  assert.equal(defaultWayBox("tweeter", "box"), "none");
});
