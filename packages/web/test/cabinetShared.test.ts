import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "./cabinetChecks.ts";
import { build as buildCabinetCase } from "./cabinetCases.ts";
import { CABINETS, caseOf } from "./cabinetMatrix.ts";
import { cabinetPlan } from "../src/sections.ts";
import { canonical, viewOf } from "../src/speaker.ts";

// The app matrix's designs that broke a rule in the nightly (#1684), with drivers drawn from the whole
// database: set before the matrix's modules load, which read it once.
process.env.APP_MATRIX_DRIVERS = "all";
const { SIZES, build, valid } = await import("./appMatrix/cases.ts");

type AppPick = Parameters<typeof build>[0];
/** A project from its key (appMatrix/cases.ts keyOf). */
function ofKey(key: string) {
  const p = Object.fromEntries(Object.keys(SIZES).map((k) => [k, 0])) as unknown as AppPick;
  for (const part of key.split(".")) {
    const [, name, n] = /^([a-z]+)(\d+)$/.exec(part)!;
    p[name as keyof AppPick] = Number(n);
  }
  return build(valid(p));
}
/** A project of the cabinet matrix from its pick: the way set, the boxes, Built as, the cabinet and the pinned drivers. */
function ofPick(set: number, boxes: number, built: number, cabinet: number, pin: number) {
  const c = caseOf({ set, boxes, built, cabinet, pin });
  const front = buildCabinetCase(c).volume;
  return buildCabinetCase({ ...c, cabinet: { width_cm: front.width_cm, height_cm: front.height_cm, ...CABINETS[cabinet]!.of(front) } });
}

test("#1687: a box two ways share is built round both ways' drivers, less both ways' displacement", () => {
  for (const key of [
    "set5.variant1.box0.upper0.drive0.coil2.count0.units0.topo1.source3.xo10.fork14",
    "set5.variant2.box0.upper0.drive0.coil2.count0.units1.topo1.xo13.fork11",
    "set5.variant2.box1.upper1.drive1.coil2.count0.units0.topo1.xo8.fork7",
  ]) {
    const s = ofKey(key);
    const plan = cabinetPlan(s)!;
    const ways = canonical(s).speaker.ways;
    const shared = ways.findIndex((w) => w.sharesBoxWith);
    const box = plan.spaces.find((sp) => sp.holds.includes(shared))!;
    const y = plan.places[shared]!.y_cm * 10, r = viewOf(s, shared).volume.driverCutout_mm / 2;
    assert.ok(r > 0 && y - r >= box.outer.y && y + r <= box.outer.y + box.outer.h, `${key}: the shared way's cutout is inside its box`);
    assert.deepEqual(check(s).broken, [], key);
  }
});

test("#1688: a box next to a section keeps a board at each end, the section the cabinet's whole depth, and no back stands just short of the cabinet's", () => {
  for (const key of ["set7.variant3.box1.upper1.drive1.coil2.count0.units0.source3.xo7.fork13", "set7.variant2.box1.upper0.drive3.coil2.count0.units0.source3.xo4.fork14", "set8.variant0.box0.upper0.drive2.coil1.count0.units1.topo4.xo10.fork1", "set7.variant0.box0.upper2.drive3.coil1.count0.units0.xo12"]) assert.deepEqual(check(ofKey(key)).broken, [], key);
  const picks: [number, number, number, number, number][] = [
    [7, 8, 3, 9, 0],
    [7, 3, 3, 0, 0],
    [8, 4, 5, 7, 0],
  ];
  for (const pick of picks) {
    const s = ofPick(...pick);
    assert.deepEqual(check(s).broken, [], pick.join("."));
    const plan = cabinetPlan(s)!, t = s.volume.wall_mm, Di = plan.spaces[0]!.inside.d;
    for (const sp of plan.spaces) if (sp.shape === "box" && !sp.open.back) assert.ok(Di - sp.outer.d >= t - 1, `${pick.join(".")}: way ${sp.way + 1}'s back is ${Di - sp.outer.d} mm from the cabinet's`);
  }
});

test("#1689: a tweeter with no box counts in the box it sits in once the boxes are in place", () => {
  for (const key of ["set6.variant0.box2.upper1.drive3.coil2.count0.units0.xo6.fork1", "set5.variant1.box2.upper2.drive1.coil0.count0.units1.source1.xo12.fork6", "set6.variant2.box2.upper1.drive0.coil0.count0.units0.xo14.fork10"]) {
    const s = ofKey(key);
    assert.deepEqual(check(s).broken, [], key);
    const plan = cabinetPlan(s)!;
    const top = canonical(s).speaker.ways.length - 1;
    assert.equal(plan.spaces.filter((sp) => sp.holds.includes(top)).length, 1, `${key}: in one space`);
  }
});
