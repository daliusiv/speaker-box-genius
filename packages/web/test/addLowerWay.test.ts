/** #1795: a way added below a speaker of two or more ways keeps the speaker's cabinet. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDriver } from "../src/assistant.ts";
import { addWayStep } from "../src/addWayStep.ts";
import { cabinetStep } from "../src/cabinet.ts";
import { frontMinimum } from "../src/placement.ts";
import { canonical, setWayXo, type WayRole } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { drv } from "./smokeFiveWay.ts";

const SUBS = ["18-sound/8cx401f", "dayton-audio/rss315ho-4", "sb-acoustics/sb34nrx75-6"];

function add(s: AppState, role: WayRole, id: string, box: "sealed" | "none" = "sealed"): AppState {
  const r = addWayStep(s, { role, id, box, drivers: 1 }, drv(id));
  if (typeof r === "string") throw new Error(r);
  return cabinetStep(r.least?.state ?? r.state);
}

const one = () => cabinetStep(withDriver(DEFAULT_STATE, drv("sb-acoustics/sb23nrxs45-8")));
const speakers: [string, () => AppState][] = [
  ["two woofers", () => add(one(), "woofer", "sb-acoustics/sb23nrxs45-8")],
  ["woofer and tweeter", () => add(one(), "tweeter", "sb-acoustics/sb29rdac-c000-4", "none")],
];

for (const [name, make] of speakers)
  for (const sub of SUBS)
    test(`#1795: ${name}, then ${sub} below: the front stays as wide, unless a driver needs more`, () => {
      const was = make();
      const now = add(was, "subwoofer", sub);
      assert.equal(canonical(now).speaker.ways[0]!.role, "subwoofer");
      assert.equal(now.volume.width_cm, Math.max(was.volume.width_cm, frontMinimum(now)!.width_cm));
      assert.ok(now.volume.height_cm >= was.volume.height_cm, "never lower");
    });

test("#1795: woofers moved by a few mm: the same width and nearly the same height and depth", () => {
  const two = canonical(speakers[0]![1]());
  const sizes = [0, 0.3, 0.6, 1].map((dy) => {
    const ways = two.speaker.ways.map((w, i) => ({ ...w, x_cm: 20, y_cm: (i === 0 ? 41 : 14) - (i === 0 ? dy : 0) }));
    return add(cabinetStep({ ...two, speaker: { ...two.speaker, ways } }), "subwoofer", SUBS[0]!).volume;
  });
  for (const v of sizes) {
    assert.equal(v.width_cm, sizes[0]!.width_cm);
    assert.ok(Math.abs(v.height_cm - sizes[0]!.height_cm) < 3, `height ${v.height_cm}, ${sizes[0]!.height_cm}`);
    assert.ok(Math.abs(v.depth_cm - sizes[0]!.depth_cm) < 3, `depth ${v.depth_cm}, ${sizes[0]!.depth_cm}`);
  }
});

test("#1795: typed walls, bracing, sheet and saw kerf stay; the driver's own fields are the new way's", () => {
  const s = speakers[1]![1]();
  const was = cabinetStep({ ...s, volume: { ...s.volume, wall_mm: 25, bracing_pct: 6, sheetW_mm: 2500, sheetH_mm: 1250, kerf_mm: 4.5 } });
  const now = add(was, "subwoofer", SUBS[1]!);
  const { wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm } = now.volume;
  assert.deepEqual({ wall_mm, bracing_pct, sheetW_mm, sheetH_mm, kerf_mm }, { wall_mm: 25, bracing_pct: 6, sheetW_mm: 2500, sheetH_mm: 1250, kerf_mm: 4.5 });
  assert.notEqual(now.volume.driverDisp_l, was.volume.driverDisp_l);
});

test("#1795: typed width and depth (the height worked out) stay as typed", () => {
  const s = canonical(speakers[1]![1]());
  const was = cabinetStep({ ...s, speaker: { ...s.speaker, cabinet: { ...s.speaker.cabinet, solve: "height" } }, volume: { ...s.volume, width_cm: 36, depth_cm: 42 } });
  const now = add(was, "subwoofer", SUBS[1]!);
  assert.equal(now.volume.width_cm, 36);
  assert.equal(now.volume.depth_cm, 42);
});

test("#1795: a cabinet with all three sides typed stays as typed", () => {
  const s = canonical(speakers[1]![1]());
  const was = cabinetStep({ ...s, speaker: { ...s.speaker, cabinet: { ...s.speaker.cabinet, solve: "none" } }, volume: { ...s.volume, width_cm: 45, height_cm: 110, depth_cm: 48 } });
  const { width_cm, height_cm, depth_cm } = add(was, "subwoofer", SUBS[1]!).volume;
  assert.deepEqual({ width_cm, height_cm, depth_cm }, { width_cm: 45, height_cm: 110, depth_cm: 48 });
});

/** The woofer and tweeter with the woofer in no box: an open baffle, a line or in a wall. */
function boxless(kind: "ob" | "line" | "ib", wall_mm = 18): AppState {
  const s = canonical(speakers[1]![1]());
  // The example project's own size, as such a speaker keeps it: nothing ever sized it.
  const { width_cm, height_cm, depth_cm } = DEFAULT_STATE.volume;
  const open = { ...s, designs: [{ ...newDesign(kind, []), id: "open" }], volume: { ...s.volume, width_cm, height_cm, depth_cm, wall_mm } } as AppState;
  return cabinetStep(setWayXo(open, 0, { inSpeaker: "open" }));
}

for (const kind of ["ob", "line", "ib"] as const)
  test(`#1812: a subwoofer below a lowest way with no box of its own (${kind}): the cabinet is sized for the subwoofer`, () => {
    const now = add(boxless(kind), "subwoofer", SUBS[1]!).volume;
    // The size it gets in a speaker that never had another cabinet: whatever was kept makes no difference.
    const s = boxless(kind);
    const other = add({ ...s, volume: { ...s.volume, width_cm: 60, height_cm: 70, depth_cm: 80 } }, "subwoofer", SUBS[1]!).volume;
    assert.deepEqual([now.width_cm, now.height_cm, now.depth_cm], [other.width_cm, other.height_cm, other.depth_cm]);
    assert.ok(now.width_cm < 40, `${now.width_cm} cm wide: not the example project's 40`);
  });

test("#1812: the walls such a speaker's line was cut from stay", () => {
  assert.equal(add(boxless("line", 25), "subwoofer", SUBS[1]!).volume.wall_mm, 25);
});

test("#1812: a cabinet with all three sides typed before the woofer left its box stays as typed", () => {
  for (const kind of ["ob", "line", "ib"] as const) {
    const s = canonical(boxless(kind));
    const typed = { ...s, speaker: { ...s.speaker, cabinet: { ...s.speaker.cabinet, solve: "none" as const } }, volume: { ...s.volume, width_cm: 45, height_cm: 110, depth_cm: 48 } };
    const { width_cm, height_cm, depth_cm } = add(typed as AppState, "subwoofer", SUBS[1]!).volume;
    assert.deepEqual({ width_cm, height_cm, depth_cm }, { width_cm: 45, height_cm: 110, depth_cm: 48 }, kind);
  }
});
