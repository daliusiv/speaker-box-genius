// #1806: removing the lowest way of a speaker of three or more ways keeps its cabinet (the other way round: #1795).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addWayStep, type NewWay } from "../src/addWayStep.ts";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, removeWayAt } from "../src/cabinet.ts";
import { cabinetIssues } from "../src/checksBuild.ts";
import { cabinetPlan } from "../src/sections.ts";
import { canonical, setRole, setSolve, speakerDesign, wayCount } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { volumeInputOf } from "../src/volumeInput.ts";
import { netVolume } from "@sbg/engine";
import { drv } from "./smokeFiveWay.ts";

const SUB = "dayton-audio/rss315ho-4";
const MID = "sb-acoustics/sb15nrxc30-8";
const TWEETER = "sb-acoustics/sb29rdac-c000-4";
const BOARDS = ["wall_mm", "bracing_pct", "sheetW_mm", "sheetH_mm", "kerf_mm"] as const;

function add(s: AppState, role: NewWay["role"], id: string, box: NewWay["box"]): AppState {
  const r = addWayStep(s, { role, id, box, drivers: 1 }, drv(id));
  if (typeof r === "string") throw new Error(r);
  return cabinetStep(r.least?.state ?? r.state);
}

/** The issue's speaker: a 12-inch subwoofer, a 5-inch mid and a tweeter in 25 mm boards. */
function threeWay(mid = MID): AppState {
  const one = withDriver(DEFAULT_STATE, drv(SUB));
  const s = setRole({ ...one, volume: { ...one.volume, wall_mm: 25, bracing_pct: 7, sheetW_mm: 1250, sheetH_mm: 2500, kerf_mm: 4 } }, 0, "subwoofer");
  if (typeof s === "string") throw new Error(s);
  return add(add(s, "mid", mid, "sealed"), "tweeter", TWEETER, "none");
}

/** The new lowest way's box is the cabinet, at its own volume, with nothing closed off empty and nothing for Checks. */
function built(s: AppState) {
  const plan = cabinetPlan(s)!;
  const main = plan.spaces[0]!;
  // The depth is rounded up to a whole millimetre: at most that much air over the box's volume.
  const perMm = (main.inside.w * main.inside.h) / 1e6;
  assert.ok(main.net_l > main.vb_l - 0.05 && main.net_l - main.vb_l <= perMm, `${main.net_l} L for a ${main.vb_l} L box, ${perMm} L per mm of depth`);
  assert.equal(plan.spare_cm, 0);
  assert.deepEqual(cabinetIssues(s).map((i) => i.title), []);
}

test("removing the lowest way keeps the cabinet's front and boards; its depth is worked out for the boxes left", () => {
  const was = threeWay("sb-acoustics/sb23nrxs45-8"); // a 40 L box is left
  const s = cabinetStep(removeWayAt(was, 0));
  assert.deepEqual(canonical(s).speaker.ways.map((w) => w.role), ["mid", "tweeter"]);
  for (const k of [...BOARDS, "width_cm", "height_cm"] as const) assert.equal(s.volume[k], was.volume[k], k);
  assert.ok(s.volume.depth_cm < was.volume.depth_cm, `${was.volume.depth_cm} to ${s.volume.depth_cm} cm deep`);
  built(s);
});

test("a front far too big for the boxes left is sized for them, in the same boards", () => {
  const was = threeWay(MID); // a 5.8 L box is left: 40 x 66 cm would be half empty
  const s = cabinetStep(removeWayAt(was, 0));
  for (const k of BOARDS) assert.equal(s.volume[k], was.volume[k], k);
  assert.ok(s.volume.width_cm < 25 && s.volume.height_cm < 35, `${s.volume.width_cm} x ${s.volume.height_cm} cm`);
  built(s);
});

test("a lowest way that isn't built in the cabinet leaves nothing to keep: the next way's own is taken", () => {
  const was = canonical(threeWay());
  const ob = newDesign("ob", []);
  const s = canonical({ ...was, designs: [ob], speaker: { ...was.speaker, ways: was.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: ob.id } : w)) } });
  const next = removeWayAt(s, 0);
  assert.equal(next.volume.wall_mm, s.speaker.others[0]!.volume.wall_mm);
  assert.equal(wayCount(next), 2);
});

test("a cabinet with all three sides typed stays as typed, however small the box left", () => {
  const was = cabinetStep(setSolve(threeWay(MID), "none"));
  const s = cabinetStep(removeWayAt(was, 0));
  for (const k of [...BOARDS, "width_cm", "height_cm", "depth_cm"] as const) assert.equal(s.volume[k], was.volume[k], k);
  const main = cabinetPlan(s)!.spaces[0]!;
  assert.ok(main.net_l > main.vb_l - 0.2, `${main.net_l} L for a ${main.vb_l} L box`);
});

test("with the height worked out, the width, depth and boards stay", () => {
  const was = cabinetStep(setSolve(threeWay(MID), "height"));
  const s = cabinetStep(removeWayAt(was, 0));
  for (const k of [...BOARDS, "width_cm", "depth_cm"] as const) assert.equal(s.volume[k], was.volume[k], k);
  assert.ok(s.volume.height_cm < was.volume.height_cm, `${was.volume.height_cm} to ${s.volume.height_cm} cm high`);
});

test("removing the lower of two ways keeps the boards; the box left is sized for its own volume in them (#1829)", () => {
  const one = withDriver(DEFAULT_STATE, drv(SUB));
  const sub = setRole({ ...one, volume: { ...one.volume, wall_mm: 25, bracing_pct: 7, sheetW_mm: 1250, sheetH_mm: 2500, kerf_mm: 4 } }, 0, "subwoofer");
  if (typeof sub === "string") throw new Error(sub);
  const was = add(sub, "woofer", "sb-acoustics/sb23nrxs45-8", "sealed");
  const s = canonical(cabinetStep(removeWayAt(was, 0)));
  assert.equal(wayCount(s), 1);
  for (const k of BOARDS) assert.equal(s.volume[k], was.volume[k], k);
  const d = speakerDesign(s, s.speaker.ways[0]!.inSpeaker)!;
  assert.ok("vb_l" in d);
  const net = netVolume(volumeInputOf(s, d)).net_l;
  assert.ok(Math.abs(net - d.vb_l) < 0.01 * d.vb_l, `${net} L for a ${d.vb_l} L box`);
  assert.ok(s.volume.width_cm < was.volume.width_cm, "sized for the box left, not the subwoofer's cabinet");
});
