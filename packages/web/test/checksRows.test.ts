// Checks' rows about what Build can't make: a bandpass's tweeter (#1976), a driver deeper than its line (#1983), a line's fold once (#1970 line 9), a bent port's legs (#1853).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withDriver } from "../src/assistant.ts";
import { asBuilt, buildCutOf, buildFindingsOf } from "../src/buildCut.ts";
import { cabinetIssues, lineFoldIssues, portIssues } from "../src/checksBuild.ts";
import { checkIssuesOf, checkWaysOf } from "../src/checksAll.ts";
import { newDesignFor } from "../src/newLine.ts";
import { portContextOf } from "../src/portContext.ts";
import { linkedDesign, linkVolume } from "../src/sim.ts";
import { canonical, setWayDesign, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign, type VentedDesign } from "../src/state.ts";
import { bentLegs } from "../src/bentPort.ts";
import { build } from "./cabinetCases.ts";
import { drv } from "./smokeFiveWay.ts";

const none = new Map();

/** A two-way whose lowest way's box is `kind`. */
function twoWay(kind: "bandpass" | "sealed"): AppState {
  const s = canonical(build({ name: kind, ways: [{ role: "woofer", box: "sealed" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  if (kind === "sealed") return s;
  const d = newDesign("bandpass", s.designs);
  const next = canonical({ ...s, designs: [...s.designs, d], speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } });
  return { ...next, volume: linkVolume(next, d.id) };
}

test("#1976: a bandpass in the lowest way: Checks says Build leaves the tweeter out, as its cut list does", () => {
  const holes = (s: AppState) => {
    const cut = buildCutOf(s, "box", none, none, s.ts.sd_cm2);
    return cut.kind === "cut" ? cut.c.holes.map((h) => h.name) : [];
  };
  const s = twoWay("bandpass");
  assert.ok(!holes(s).some((h) => /tweeter/i.test(h)));
  const rows = cabinetIssues(s).filter((i) => i.kind === "way_left_out");
  assert.deepEqual(rows.map((i) => [i.id, i.title]), [[`way_left_out:${s.speaker.ways[1]!.id}`, "The tweeter isn't in the cabinet"]]);
  const sealed = twoWay("sealed");
  assert.ok(holes(sealed).some((h) => /tweeter/i.test(h)));
  assert.deepEqual(cabinetIssues(sealed).filter((i) => i.kind === "way_left_out"), []);
});

/** One way in a line: a 12-inch driver 146 mm deep, unless its depth is given. */
function lineProject(patch: Partial<LineDesign> = {}, depth_mm?: number): { s: AppState; d: LineDesign } {
  const one = withDriver(DEFAULT_STATE, drv("dayton-audio/rss315hf-4"));
  const d = { ...(newDesignFor(one, "line") as LineDesign), ...patch };
  const s = canonical({ ...one, designs: [d], volume: { ...one.volume, link: "none", ...(depth_mm !== undefined ? { driverDepth_mm: depth_mm } : {}) } });
  return { s: { ...s, speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, inSpeaker: d.id }] } }, d };
}
const deepRows = (s: AppState, d: LineDesign) => lineFoldIssues({ id: "w0" }, s, [d]).filter((i) => /deeper than the line/.test(i.title));

test("#1983: a driver deeper than the run behind it has a row with both depths, and the width it names clears it", () => {
  const { s, d } = lineProject();
  assert.equal(s.volume.driverDepth_mm, 146);
  const rows = deepRows(s, d);
  assert.equal(rows.length, 1);
  // 146 mm less the 18 mm board it stands in.
  assert.match(rows[0]!.detail, /^It reaches 128 mm behind the front, and the line's first run is \d+ mm deep\. /);
  // The same area in a narrower fold is deeper; no width narrower than the cutout is named.
  const wide = { ...d, closedArea_cm2: 600, sections: d.sections.map((x) => ({ ...x, endArea_cm2: 600 })), fold: { ...d.fold, width_cm: 60 } };
  const width = Number(/An Inside width of (\d+) cm/.exec(deepRows(s, wide)[0]!.detail)![1]);
  assert.ok(width * 10 >= s.volume.driverCutout_mm);
  assert.deepEqual(deepRows(s, { ...wide, fold: { ...wide.fold, width_cm: width } }), []);
});

test("#1983: no row for a shallow driver, a depth nobody gave, or a horn's", () => {
  assert.deepEqual(deepRows(...Object.values(lineProject({}, 40)) as [AppState, LineDesign]), []);
  const { s, d } = lineProject();
  assert.deepEqual(deepRows({ ...s, driverOrigin: undefined, volume: { ...s.volume, driverDepth_mm: 0 } } as AppState, d), []);
  assert.deepEqual(deepRows(s, { ...d, end: "horn" }), []);
  assert.deepEqual(deepRows(s, { ...d, end: "tapped" }), []);
});

test("#1983: under 40 mm the row takes the place of the fold's guess about the magnet", () => {
  const { s, d } = lineProject();
  const thin = { ...d, fold: { ...d.fold, width_cm: 200 } };
  const titles = lineFoldIssues({ id: "w0" }, s, [thin]).map((i) => i.title);
  assert.deepEqual(titles.filter((t) => /magnet|very shallow|deeper than/.test(t)), ["The driver is deeper than the line behind it"]);
});

/** Checks' whole list for a one-way line project. */
const listOf = (s: AppState, d: LineDesign, inSpeaker: string | null) => {
  const stored = { ...s, speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, inSpeaker }] } } as AppState;
  const runs = s.designs.map((x) => ({ design: x, label: x.name, color: "#fff", vb_l: x.vb_l, result: { summary: {} } }) as never);
  const ways = checkWaysOf(stored, [{ k: 0, view: viewOf(stored, 0), designs: runs }]).map((w) => ({ ...w, silent: true }));
  return checkIssuesOf({ stored, ways, front: { offFront: [], frameClashes: [], motorRoom: [] }, buildFindings: buildFindingsOf(asBuilt(stored), d.id, none, s.ts.sd_cm2), systemFindings: [] });
};

test("#1970 line 9: a line's fold warning is one row, under its box, and Build's line opens the same one", () => {
  const { s, d } = lineProject({ driverAt_cm: 0 });
  const about = <T extends { detail: string }>(rows: readonly T[]) => rows.filter((i) => /closed end/.test(i.detail));
  const found = about(buildFindingsOf(asBuilt(s), d.id, none, s.ts.sd_cm2));
  assert.equal(found.length, 1, "Build still has it, for its Views card");
  const rows = about(listOf(s, d, d.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.group.kind, "box");
  assert.ok(!rows[0]!.alt);
  assert.equal(rows[0]!.id, found[0]!.id);
});

test("#1970 line 9: a line built while another box is in the speaker keeps the row that counts", () => {
  const { s, d } = lineProject({ driverAt_cm: 0 });
  const other = newDesign("sealed", [d]);
  const rows = listOf({ ...s, designs: [d, other] }, d, other.id).filter((i) => /closed end/.test(i.detail));
  assert.deepEqual(rows.map((i) => [i.group.kind, Boolean(i.alt)]), [["build", false]]);
});

test("#1853: the lowest of several ways: Boxes and Checks take the cut list's lengths for a bent port", () => {
  let differ = 0;
  for (const builtAs of ["section", "box"] as const) {
    const s0 = canonical(build({ name: "bent sub port", ways: [{ role: "subwoofer", box: "ported", wall: "back" }, { role: "woofer", box: "ported", wall: "back", builtAs }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
    const s = setWayDesign(s0, 0, linkedDesign(s0)!.id, { shape: "round", count: 1, diameter_cm: 7, length_cm: 50, bend: 1 } as Partial<VentedDesign>);
    const d = linkedDesign(s) as VentedDesign;
    const cut = buildCutOf(s, "box", none, none, s.ts.sd_cm2);
    const bent = cut.kind === "cut" ? cut.port!.bent! : null;
    const ctx = portContextOf(viewOf(s, 0), undefined, d.id, s.speaker.ways[0]!.inSpeaker);
    assert.deepEqual([ctx.legs!.leg1_cm * 10, ctx.legs!.leg2_cm * 10], [bent!.leg1, bent!.leg2], builtAs);
    assert.deepEqual(portIssues({ id: "w0", label: "Subwoofer" }, d, "#fff", d.vb_l, { internalMax_cm: 30, folds: false, inside_cm: { w: 5, h: 5, d: 5 }, legs: ctx.legs }), [], "it fits, as the cut list says");
    // A box that isn't the one in the speaker has no cut list: its own cabinet's lengths, as before.
    const copy = { ...d, id: "copy" };
    assert.equal(portContextOf(viewOf({ ...s, designs: [...s.designs, copy] }, 0), undefined, "copy", d.id).legs, null);
    const alone = bentLegs(ctx.inside_cm!, ctx.portWall, d.diameter_cm, d.length_cm, ctx.bentStart_cm);
    if (alone?.leg1_cm !== ctx.legs!.leg1_cm) differ++;
  }
  assert.ok(differ > 0, "the whole cabinet's lengths, shown before, are others");
});

test("no box picked: a line's two fold warnings are two rows, and the same one on two lines is one", () => {
  const { s, d } = lineProject({ driverAt_cm: 0 });
  const twin = { ...d, id: "twin", name: "Twin" };
  const rows = listOf({ ...s, designs: [d, twin] }, d, null).filter((i) => i.kind === "line_fold");
  const keys = (title: RegExp) => rows.filter((i) => title.test(i.title)).map((i) => i.mergeKey);
  assert.equal(keys(/closed end/).length, 2);
  assert.equal(new Set(keys(/closed end/)).size, 1);
  assert.equal(new Set([...keys(/closed end/), ...keys(/deeper than/)]).size, 2);
});

test("#1983: a line built while another box is in the speaker: Checks gives the depths there too", () => {
  const { s, d } = lineProject();
  const thin = { ...d, fold: { ...d.fold, width_cm: 200 } };
  const other = newDesign("sealed", [thin]);
  const rows = listOf({ ...s, designs: [thin, other] }, thin, other.id).filter((i) => !i.alt && /shallow|deeper/.test(i.title));
  assert.deepEqual(rows.map((i) => i.title), ["The driver is deeper than the line behind it"]);
});
