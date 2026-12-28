/** Built as › A box inside is built as one, or Checks says why it can't be (#1969). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addWayStep } from "../src/addWayStep.ts";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, setBuiltAs } from "../src/cabinet.ts";
import { cabinetIssues } from "../src/checksBuild.ts";
import { driverFromRecord, type LoadedDriver } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { cabinetPlan } from "../src/sections.ts";
import { canonical, setRole, setSolve, type WayRole } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { build } from "./cabinetCases.ts";
import { CABINETS, caseOf, picks } from "./cabinetMatrix.ts";

const driver = (file: string): LoadedDriver => driverFromRecord(file, JSON.parse(readFileSync(new URL(`../../../drivers/${file}.json`, import.meta.url), "utf8")));

/** The issue's 4-way: a 16 L woofer, a tweeter, a small mid, then a 10" subwoofer below them. */
function fourWay(): AppState {
  const d = driver("sb-acoustics/sb17nrx2c35-8");
  const own = withDriver(DEFAULT_STATE, d);
  let s = cabinetStep(setRole({ ...own, ...newWayFields(own, d, "sealed", 1) }, 0, "woofer") as AppState);
  const ways: [WayRole, string, "sealed" | "none"][] = [
    ["tweeter", "sb-acoustics/sb26adc-c000-4", "none"],
    ["mid", "sb-acoustics/sb12pac25-4", "sealed"],
    ["subwoofer", "dayton-audio/rss265hf-4", "sealed"],
  ];
  for (const [role, file, box] of ways) {
    const r = addWayStep(s, { role, id: file, box, drivers: 1 } as Parameters<typeof addWayStep>[1], driver(file));
    if (typeof r === "string") throw new Error(r);
    s = cabinetStep(r.least?.state ?? r.state);
  }
  return s;
}
const wooferOf = (s: AppState) => canonical(s).speaker.ways.findIndex((w) => w.role === "woofer");
const spaceOf = (s: AppState) => cabinetPlan(s)!.spaces.find((sp) => sp.way === wooferOf(s))!;
const rowOf = (s: AppState) => cabinetIssues(s).find((i) => i.kind === "section_small");

test("a box inside the user picks is built at its volume, the cabinet as deep as it needs", () => {
  const auto = fourWay();
  assert.equal(spaceOf(auto).shape, "section");
  const s = cabinetStep(setBuiltAs(auto, wooferOf(auto), "box"));
  const sp = spaceOf(s);
  assert.equal(sp.shape, "box");
  assert.ok(Math.abs(sp.net_l - 16) < 0.1, `${sp.net_l} L`);
  assert.equal(rowOf(s), undefined);
  const plan = cabinetPlan(s)!;
  assert.match(plan.floor!.why, /the woofer's box/);
  assert.ok(plan.size.depth_cm - cabinetPlan(auto)!.size.depth_cm < 1, `${plan.size.depth_cm} cm`);
  // Back to Worked out: the cabinet it had.
  assert.equal(cabinetPlan(cabinetStep(setBuiltAs(s, wooferOf(s), "auto")))!.size.depth_cm, cabinetPlan(auto)!.size.depth_cm);
});

test("with the depth typed too small for it, Checks names the depth a box inside needs", () => {
  const auto = fourWay();
  const typed = setSolve(setBuiltAs(auto, wooferOf(auto), "box"), "none");
  const s = { ...typed, volume: { ...typed.volume, depth_cm: 38 } };
  assert.equal(spaceOf(s).shape, "section");
  const row = rowOf(s)!;
  assert.match(row.title, /box inside doesn't fit the cabinet/);
  const need = Number(/needs the cabinet ([\d.]+) cm deep, not 38\.0/.exec(row.detail)![1]);
  assert.ok(row.actions!.some((a) => a.id === "solve_depth"));
  const deep = { ...s, volume: { ...s.volume, depth_cm: need } };
  assert.equal(spaceOf(deep).shape, "box");
  assert.equal(rowOf(deep), undefined);
});

test("a section the app picks says it is bigger because it runs across the cabinet, not because of its driver", () => {
  const row = rowOf(fourWay())!;
  assert.match(row.title, /section is bigger than its box/);
  assert.doesNotMatch(row.detail, /its driver/);
  assert.match(row.detail, /build it as A box inside/);
});

/** A case of the cabinet matrix by its name, the depth worked out. */
function matrixCase(name: string): AppState {
  const p = picks(700).find((x) => caseOf(x).name === name);
  assert.ok(p, `no matrix case "${name}"`);
  const c = caseOf(p);
  const f = build(c).volume;
  return setSolve(build({ ...c, cabinet: { width_cm: f.width_cm, height_cm: f.height_cm, ...CABINETS[p.cabinet]!.of(f) } }), "depth");
}

for (const name of [
  "5-way · PRs on the front · lowest way a box · narrow tower · placed by Layout",
  "4-way · ported on the front · lowest way a box · 12 mm walls · placed by Layout",
])
  test(`the room closed off at the bottom leaves a box inside a box, and the depth Checks names holds: ${name}`, () => {
    const s = matrixCase(name);
    const plan = cabinetPlan(s)!;
    const sub = plan.spaces.find((sp) => sp.way === 0)!;
    assert.equal(sub.shape, "box");
    assert.ok(Math.abs(sub.net_l - sub.vb_l) < 0.5, `${sub.net_l} L of ${sub.vb_l}`);
    assert.equal(rowOf(s), undefined);
    // Typed too shallow, then at the depth the row names.
    const at = (depth_cm: number) => ({ ...setSolve(s, "none"), volume: { ...s.volume, depth_cm } });
    const need = Number(/needs the cabinet ([\d.]+) cm deep, not 60\.0/.exec(rowOf(at(60))!.detail)![1]);
    assert.equal(cabinetPlan(at(need))!.spaces.find((sp) => sp.way === 0)!.shape, "box");
  });
