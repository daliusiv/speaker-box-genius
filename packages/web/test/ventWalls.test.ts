// #1065: a box's port row or PR groups cut on the wall and at the centre the box asks for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, decodeState, type AppState, type PrDesign, type VentedDesign } from "../src/state.ts";
import "../src/ventPlace.ts";
import { shownPlaceOf, ventDistancesOf, ventSpacingsOf, wallChoicesOf, withVent } from "../src/ventPlace.ts";
import { enclosureOf, enclosureOptsOf } from "../src/sim.ts";
import { boxCutOf, boxCutSet, cabinetSpotsOf, sideHolesOf } from "../src/preview3d.ts";
import { readFileSync } from "node:fs";
import { cutList } from "@sbg/engine";
import { cabinetStep } from "../src/cabinet.ts";
import { canonical, setSolve, speakerDesign, viewOf } from "../src/speaker.ts";
import { frontRowAt } from "../src/ventCut.ts";
import { TUBE_WARNING, ventIssues } from "../src/ventChecks.ts";

function ported(vent?: VentedDesign["vent"]): { s: AppState; d: VentedDesign } {
  const d0 = DEFAULT_STATE.designs.find((d) => d.kind === "vented") as VentedDesign;
  const d = { ...d0, ...(vent ? { vent } : {}) };
  let s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === d.id ? d : x)) };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: d.id } };
  return { s, d };
}
const portPanel = (s: AppState) =>
  boxCutSet(s)
    .set.panels.filter((p) => p.holes?.some((h) => h.kind === "port"))
    .map((p) => ({ id: p.id, at: p.holes!.filter((h) => h.kind === "port").map((h) => h.center.map(Math.round)) }));

test("the mockup's port on the back, 12 cm from the left seen from behind: cut there, 57 cm farther than the cone", () => {
  const { s, d } = ported({ wall: "back", x_cm: 12, y_cm: 37.5 });
  // 3D frame: x depth from the back, y height from the bottom, z across from the left seen from the front.
  assert.deepEqual(portPanel(s), [{ id: "back", at: [[0, 125, 280]] }]);
  assert.deepEqual(ventDistancesOf(s, d), [57]);
});

test("a side, the top and the bottom: the cut list places the row, the 3D view and the distance follow", () => {
  const left = ported({ wall: "left", x_cm: 10, y_cm: 40 });
  assert.deepEqual(boxCutOf(left.s)!.holes.find((h) => /Port/.test(h.name))!.at, [{ x: 100, y: 400 }]);
  assert.deepEqual(portPanel(left.s), [{ id: "side-left", at: [[350, 100, 0]] }]);
  assert.deepEqual(ventDistancesOf(left.s, left.d), [10]);
  const top = ported({ wall: "top" });
  assert.deepEqual(portPanel(top.s), [{ id: "top", at: [[225, 500, 200]] }]);
  assert.deepEqual(ventDistancesOf(top.s, top.d), [22.5]);
  const bottom = ported({ wall: "bottom", x_cm: 10, y_cm: 30 });
  assert.deepEqual(portPanel(bottom.s), [{ id: "bottom", at: [[150, 0, 100]] }]);
  assert.deepEqual(cabinetSpotsOf(bottom.s)!.spots.map((x) => x.wall), ["bottom"]);
});

test("a front row typed at a centre moves there; the distance stays 0 on axis", () => {
  const { s, d } = ported({ wall: "front", x_cm: 10, y_cm: 40 });
  assert.deepEqual(portPanel(s), [{ id: "baffle", at: [[450, 100, 100]] }]);
  assert.deepEqual(ventDistancesOf(s, d), [0]);
});

test("mixed PR groups on two walls: each group's own place and distance", () => {
  const pr0 = DEFAULT_STATE.designs.find((x) => x.kind === "pr") as PrDesign;
  const pr: PrDesign = { ...pr0, count: 2, vent: { wall: "sides", y_cm: 25 }, extra: [{ prName: "B", count: 1, addedMass_g: 0, params: { ...pr0.params, sd_cm2: 150 }, vent: { wall: "back" } }] };
  let s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === pr.id ? pr : x)) };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: pr.id } };
  const walls = cabinetSpotsOf(s)!.spots.map((x) => `${x.group}:${x.wall}`).sort();
  assert.deepEqual(walls, ["0:left", "0:right", "1:back"]);
  const [g0, g1] = ventDistancesOf(s, pr)!;
  assert.ok(g0! > 0 && g0! < 45 && g1! >= 45, `${g0}, ${g1}`);
});

test("Checks: moved off the wall asked for, a typed hole over the driver or off the front, a tube that doesn't fit behind a side", async () => {
  const { ventIssues } = await import("../src/ventChecks.ts");
  // The 29 Nov session's two 15" PRs don't fit beside the driver: moved, with the line by Wall.
  const pr0 = DEFAULT_STATE.designs.find((x) => x.kind === "pr") as PrDesign;
  const pr: PrDesign = { ...pr0, vb_l: 167, count: 2, extra: [], params: { ...pr0.params, sd_cm2: 829.6 } };
  let s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === pr.id ? pr : x)) };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 53.6, height_cm: 67.1, depth_cm: 60.3, wall_mm: 18, driverCutout_mm: 356, prCutout_mm: 355.8, link: pr.id } };
  const moved = ventIssues(s).find((i) => i.kind === "vent_moved")!;
  assert.equal(moved.id, `vent_moved:${s.speaker.ways[0]!.id}:0`);
  assert.equal(moved.title, "2 passive radiators don't fit beside the driver");
  // A port typed over the driver, then off the front.
  const over = ventIssues(ported({ wall: "front", x_cm: 20, y_cm: 20 }).s).map((i) => i.kind);
  assert.ok(over.includes("vent_overlap"), over.join());
  const off = ventIssues(ported({ wall: "front", x_cm: 39, y_cm: 45 }).s).map((i) => i.kind);
  assert.ok(off.includes("vent_off_wall"), off.join());
  assert.deepEqual(ventIssues(ported({ wall: "back", x_cm: 12, y_cm: 37.5 }).s), []);
  // A 21.5 cm tube in from the left side of a 36.4 cm-wide inside fits; a 38 cm one stays there with a row by Wall (D14).
  assert.deepEqual(ventIssues(ported({ wall: "left" }).s), []);
  const long = ported({ wall: "left" });
  const s2 = { ...long.s, designs: long.s.designs.map((x) => (x.id === long.d.id ? { ...long.d, length_cm: 38 } : x)) };
  assert.deepEqual(ventIssues(s2).map((i) => i.id), [`vent_tube:${s2.speaker.ways[0]!.id}:0`]);
});

// Review fixes (5 Dec).

test("a typed centre is for its own wall: a row Build moved to the other face keeps Build's place", () => {
  const { d } = ported({ wall: "back", x_cm: 12, y_cm: 37.5 });
  assert.deepEqual(frontRowAt(d, 0, 400, "back"), { x: 280, y: 375 });
  assert.equal(frontRowAt(d, 0, 400, "front"), undefined);
});

test("one cabinet: a higher way's Port block reads its own placement, and a box short of the back can't pick it", () => {
  const raw = readFileSync(new URL("./fixtures/cabinet-d5.json", import.meta.url), "utf8");
  let s = cabinetStep(decodeState("#s=" + Buffer.from(raw).toString("base64url"))!);
  const c = canonical(s);
  const v = viewOf(c, 1);
  const d = speakerDesign(v, c.speaker.ways[1]!.inSpeaker)!;
  assert.equal(d.kind, "vented");
  // The woofer's box runs wall to wall, short of the back (sections.test.ts example A).
  assert.equal(shownPlaceOf(v, d, 0)?.wall, "front");
  assert.ok(wallChoicesOf(v, d, 0).find((x) => x.wall === "back")!.off);
  assert.equal(wallChoicesOf(v, d, 0).find((x) => x.wall === "front")!.off, undefined);
  // An older link that asks for the back anyway: Build cuts it in the front and Checks says so.
  s = canonical({ ...v, designs: v.designs.map((x) => (x.id === d.id ? withVent(x, 0, { wall: "back" }) : x)) });
  const issue = ventIssues(s).find((i) => i.id === `vent_moved:${c.speaker.ways[1]!.id}:0`);
  assert.ok(issue, JSON.stringify(ventIssues(s).map((i) => i.id)));
});

test("a row on the right side only is drawn in the Side section (seen through the box) and can be dragged there", () => {
  const right = ported({ wall: "right", x_cm: 15, y_cm: 20 });
  const holes = sideHolesOf(right.s);
  assert.equal(holes.length, 1);
  assert.equal(holes[0]!.far, true);
  assert.deepEqual([holes[0]!.x_cm, holes[0]!.y_cm], [15, 20]);
  assert.equal(shownPlaceOf(right.s, right.d, 0)?.wall, "right");
});

test("ports split over both sides face each other: each tube has half the inside width", () => {
  const base = { width: 400, height: 500, depth: 450, wall: 18 };
  const tube = (length: number) => cutList({ ...base, ports: { count: 2, length, holeDiameter: 60, on: "sides" } }).warnings.filter((w) => TUBE_WARNING.test(w));
  // 364 mm inside: 182 mm each, less half the clearance.
  assert.equal(tube(140).length, 0);
  assert.equal(tube(200).length, 1);
  assert.match(tube(200)[0]!, /half the inside width/);
  // A single side keeps the whole width.
  assert.equal(cutList({ ...base, ports: { count: 1, length: 200, holeDiameter: 60, on: "left" } }).warnings.filter((w) => TUBE_WARNING.test(w)).length, 0);
});

// #1076 follow-ups.

const mixedOnSides = (): { s: AppState; pr: PrDesign } => {
  const pr0 = DEFAULT_STATE.designs.find((x) => x.kind === "pr") as PrDesign;
  const pr: PrDesign = { ...pr0, count: 1, vent: { wall: "left" }, extra: [{ prName: "B", count: 1, addedMass_g: 0, params: { ...pr0.params, sd_cm2: 150 }, vent: { wall: "right" } }] };
  let s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === pr.id ? pr : x)) };
  s = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: pr.id } : w)) } };
  s = { ...s, volume: { ...s.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: pr.id } };
  return { s, pr };
};

test("radiated power: two PR groups on opposite sides at the same distance are counted the box's width apart, not side by side", () => {
  const { s, pr } = mixedOnSides();
  const power = { ...s, settings: { ...s.settings, lineSpl: "power" as const } };
  const sp = ventSpacingsOf(power, pr)!;
  assert.ok(sp[0]![1]! > 39 && sp[0]![1]! <= 40, JSON.stringify(sp));
  const box = enclosureOf(pr, pr.vb_l, power.settings.losses, 18, power.volume, enclosureOptsOf(power));
  assert.ok(box.kind === "passive-radiator" && box.groupSpacing_cm?.[0]?.[1] === sp[0]![1]);
  // On axis it isn't sent: each group's delay is its own distance.
  const onAxis = enclosureOf(pr, pr.vb_l, s.settings.losses, 18, s.volume, enclosureOptsOf(s));
  assert.ok(onAxis.kind === "passive-radiator" && onAxis.groupSpacing_cm === undefined);
});

test("a typed side row on top of another row there: a cut list warning", () => {
  const base = { width: 400, height: 500, depth: 450, wall: 18 };
  const prs = (at2: { x: number; y: number }) => cutList({ ...base, prs: { count: 2, cutout: 150, groups: [{ count: 1, cutout: 150, on: "left", at: { x: 200, y: 200 } }, { count: 1, cutout: 150, on: "left", at: at2 }] } }).warnings.filter((w) => /overlap on the left side/.test(w));
  assert.equal(prs({ x: 250, y: 220 }).length, 1);
  assert.equal(prs({ x: 200, y: 400 }).length, 0);
});

test("a wall the box can't use any more: a Checks row by Wall that says why", () => {
  // A slot asked for the top (picked before the port became a slot): Build cuts it in the front.
  const { s, d } = ported({ wall: "top" });
  const slot = { ...d, shape: "slot" as const };
  const s2 = { ...s, designs: s.designs.map((x) => (x.id === d.id ? slot : x)) };
  const row = ventIssues(s2).find((i) => i.kind === "vent_moved");
  assert.ok(row, JSON.stringify(ventIssues(s2)));
  assert.match(row!.detail!, /A slot is built against a wall/);
  // Both sides with one passive radiator.
  const pr0 = DEFAULT_STATE.designs.find((x) => x.kind === "pr") as PrDesign;
  const one: PrDesign = { ...pr0, count: 1, extra: [], vent: { wall: "sides" } };
  let s3: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((x) => (x.id === one.id ? one : x)) };
  s3 = { ...s3, speaker: { ...s3.speaker, ways: s3.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: one.id } : w)) } };
  s3 = { ...s3, volume: { ...s3.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: one.id } };
  assert.match(ventIssues(s3).find((i) => i.kind === "vent_moved")?.detail ?? "", /Needs 2 or more/);
});

test("#1884: a multi-way's passive radiators go in the front: Checks has no row that they go one on each side", () => {
  const raw = readFileSync(new URL("./fixtures/cabinet-d5pr.json", import.meta.url), "utf8");
  const s0 = cabinetStep(decodeState("#s=" + Buffer.from(raw).toString("base64url"))!);
  const s = cabinetStep(setSolve({ ...s0, volume: { ...s0.volume, width_cm: 28 } }, "none"));
  // The box alone would move them one on each side; the speaker's front carries them.
  assert.equal(boxCutOf(s)?.moved?.[0]?.placed, "sides");
  const rows = ventIssues(s);
  assert.ok(!rows.some((x) => x.kind === "vent_moved" || /one on each side/.test(x.detail ?? "")), JSON.stringify(rows));
});
