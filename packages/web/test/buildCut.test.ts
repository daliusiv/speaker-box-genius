import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCutOf, buildFindingsOf, cutListIssues, defaultBuildWhat, driverHardwareLines } from "../src/buildCut.ts";
import { addWay, newWay, setSolve, setWayXo, viewOf } from "../src/speaker.ts";
import { offCabinetWays } from "../src/chamber.ts";
import { lineFoldIssues } from "../src/checksBuild.ts";
import { boxCutOf, meshForState } from "../src/preview3d.ts";
import { cabinetStep } from "../src/cabinet.ts";
import { DEFAULT_STATE, decodeState, newDesign, type AppState, type LineDesign } from "../src/state.ts";

const none = new Map();

/** The default project with its box `w` × `h` cm on the front and the `kind` box linked to the volume calculator. */
function narrow(kind: "pr" | "vented", w: number, h: number): AppState {
  const d = DEFAULT_STATE.designs.find((x) => x.kind === kind)!;
  return { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, width_cm: w, height_cm: h, link: d.id } };
}

test("#900: Build's findings come from the project, not from which screen or Build view is open", () => {
  const s = narrow("vented", 15, 40);
  assert.equal(defaultBuildWhat(s), "box");
  const found = buildFindingsOf(s, "box", none, 500);
  // The cut list's warning, with the id the Cut list card shows its line by.
  const cut = cutListIssues(buildCutOf(s, "box", none, none, 500), s);
  assert.ok(cut.some((i) => /driver cutout needs \d+ mm across/.test(i.detail)), cut.map((i) => i.detail).join(" | "));
  assert.deepEqual(found.map((i) => i.id), cut.map((i) => i.id));
  // The same project, the same findings: nothing depends on a mounted screen.
  assert.deepEqual(buildFindingsOf(structuredClone(s), "box", none, 500), found);
});

test("#900: a 3D note the cut list also gives is one issue, not two", () => {
  const s = narrow("pr", 20, 25);
  const notes = meshForState(s).notes;
  const cut = cutListIssues(buildCutOf(s, "box", none, none, 500), s);
  const shared = notes.filter((n) => cut.some((i) => i.detail === n));
  assert.ok(shared.length > 0, "the case has a note both views give");
  const found = buildFindingsOf(s, "box", none, 500);
  assert.equal(new Set(found.map((i) => i.detail)).size, found.length);
  assert.equal(found.length, cut.length + notes.length - shared.length);
});

test("#900: a line that can't be folded is an issue with its card closed, under LineBody's id", () => {
  const l = newDesign("line", []) as LineDesign;
  const line: LineDesign = { ...l, fold: { ...l.fold, width_cm: 5 } };
  const s: AppState = { ...DEFAULT_STATE, designs: [...DEFAULT_STATE.designs, line] };
  const issues = lineFoldIssues({ id: "w0" }, s, s.designs);
  assert.ok(issues.length > 0);
  issues.forEach((i, n) => {
    assert.equal(i.id, `line_fold:w0:${line.id}:${n}`);
    assert.deepEqual(i.designIds, [line.id]);
  });
  // No line, nothing to fold.
  assert.deepEqual(lineFoldIssues({ id: "w0" }, DEFAULT_STATE, DEFAULT_STATE.designs), []);
});

test("#1133: one way, the bolt-holes and weight lines are that driver's, worded as before", () => {
  const s: AppState = { ...DEFAULT_STATE, driverOrigin: "w-1", drivers: 2 };
  const mech = new Map([["w-1", { physical: { bolt_holes: 8, bolt_hole_mm: 4, bolt_circle_mm: 219, weight_kg: 2.7 } }]]);
  const r = driverHardwareLines(s, mech, mech, 20, (mm) => `${Math.round(mm)}`, " mm");
  assert.deepEqual(r.bolts, ["Bolt holes: 8 per driver, ⌀ 4 mm, on a ⌀ 219 mm circle (from the datasheet)."]);
  assert.equal(r.weight, "Drivers 5.4 kg; about 25 kg built (panels as MDF).");
  // No data: no lines.
  assert.deepEqual(driverHardwareLines(s, none, none, 20, String, " mm"), { bolts: [], weight: null });
});

test("#1133: a 3-way's cut list gives each way's bolt holes, named, and weighs every way's drivers", () => {
  let r = addWay({ ...DEFAULT_STATE, driverOrigin: "woofer" }, "mid", newWay({ driverOrigin: "mid" }));
  assert.ok(typeof r !== "string");
  r = addWay(r.state, "tweeter", newWay({ driverOrigin: "tweeter", designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  // The mid in a chamber of the woofer's cabinet, the tweeter on its front with no box.
  const s = setWayXo(r.state, 1, { chamberIn: r.state.speaker!.ways[0]!.id });
  assert.deepEqual(offCabinetWays(s), { own: new Set(), unplaced: new Set() });
  const wayMech = new Map([
    ["woofer", { physical: { bolt_holes: 8, bolt_hole_mm: 4, bolt_circle_mm: 219, weight_kg: 2.7 } }],
    ["mid", { physical: { bolt_holes: 4, bolt_circle_mm: 112, weight_kg: 0.92 } }],
    ["tweeter", { physical: { weight_kg: 0.5 } }],
  ]);
  const len = (mm: number) => `${Math.round(mm)}`;
  const out = driverHardwareLines(s, wayMech, wayMech, 30, len, " mm");
  // The tweeter has no hole data: no line for it.
  assert.deepEqual(out.bolts, ["Woofer: 8 holes, ⌀ 4 mm, on a ⌀ 219 mm circle (from the datasheet).", "Mid: 4 holes, on a ⌀ 112 mm circle (from the datasheet)."]);
  assert.equal(out.weight, "Drivers 4.1 kg; about 34 kg built (panels as MDF).");
  // A mid in a box of its own isn't in this cut list: neither its holes nor its weight.
  const own = driverHardwareLines(r.state, wayMech, wayMech, 30, len, " mm");
  assert.deepEqual(own.bolts, [out.bolts[0]]);
  assert.equal(own.weight, "Drivers 3.2 kg; about 33 kg built (panels as MDF).");
  // The same from another way's view.
  assert.deepEqual(driverHardwareLines(viewOf(s, 2), wayMech, wayMech, 30, len, " mm"), out);
});

test("#1818: a multi-way's passive radiators go in the front: no note that the box alone would put them on the sides", () => {
  const raw = readFileSync(new URL("./fixtures/cabinet-d5pr.json", import.meta.url), "utf8");
  const s0 = cabinetStep(decodeState("#s=" + Buffer.from(raw).toString("base64url"))!);
  const s = cabinetStep(setSolve({ ...s0, volume: { ...s0.volume, width_cm: 28 } }, "none"));
  // The box alone moves them one on each side; the speaker's cut list cuts them in the front.
  assert.equal(boxCutOf(s)?.moved?.[0]?.placed, "sides");
  const cut = buildCutOf(s, "speaker", none, none, 500);
  assert.equal(cut.kind, "cut");
  if (cut.kind !== "cut") return;
  assert.deepEqual([...new Set(cut.c.holes.filter((h) => /^passive/i.test(h.name)).map((h) => h.wall))], ["front"]);
  assert.ok(!cut.c.notes.some((n) => /one on each side/.test(n)), cut.c.notes.join(" | "));
});
