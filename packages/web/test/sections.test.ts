import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cabinetStep, joinCabinet, setBuiltAs } from "../src/cabinet.ts";
import { chambersOf } from "../src/chamber.ts";
import { cabinetPlan, fitCabinet, isCovered, mainSpaceOff, ventsOf, type CabinetPlan, type SpaceVent } from "../src/sections.ts";
import { builtVbOf, volumeFor } from "../src/sim.ts";
import { canonical, setRole, setSolve, setWayXo, speakerDesign, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, type AppState } from "../src/state.ts";
import { readProjectFile } from "../src/formats/project.ts";
import { addWayStep } from "../src/addWayStep.ts";
import { withDriver } from "../src/assistant.ts";
import { buildCutOf } from "../src/buildCut.ts";
import { driverFromRecord } from "../src/library.ts";
import { sizeForNewDriver } from "../src/quickStart.ts";
import { check } from "./cabinetChecks.ts";

const load = (name: string): AppState => {
  const raw = readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8");
  return decodeState("#s=" + Buffer.from(raw).toString("base64url"))!;
};
const role = (s: AppState, i: number) => canonical(s).speaker.ways[i]!.role;
const spaceOf = (p: CabinetPlan, s: AppState, r: string) => p.spaces.find((sp) => role(s, sp.way) === r)!;
const withVb = (s: AppState, i: number, vb: number): AppState => {
  const v = viewOf(s, i);
  const d = speakerDesign(v, canonical(s).speaker.ways[i]!.inSpeaker)!;
  return canonical({ ...v, designs: v.designs.map((x) => (x.id === d.id && "vb_l" in x ? { ...x, vb_l: vb } : x)) });
};
/** Every space gets its Vb within 0.5 % (the depth is rounded up to the mm), unless it can't be built that small. */
const atVb = (p: CabinetPlan) => {
  for (const sp of p.spaces) {
    if (sp.least_l !== null) continue;
    // Held at its floor with no room to close off below the drivers: the main space keeps the rest (Checks: cabinet_spare).
    if (sp.shape === "main" && p.floor && sp.net_l > sp.vb_l) continue;
    assert.ok(Math.abs(sp.net_l - sp.vb_l) <= Math.max(0.005 * sp.vb_l, 0.05) + 0.25, `way ${sp.way}: ${sp.net_l} L for ${sp.vb_l} L`);
  }
};

/** Every boxed way's driver sits in its own space: none inside another way's section (#1181). */
const ownAir = (p: CabinetPlan, s: AppState) => {
  for (const sec of p.spaces.filter((sp) => sp.shape === "section")) {
    for (const sp of p.spaces) {
      if (sp === sec || sec.within?.includes(sp.way)) continue;
      const place = p.places[sp.way]!;
      const y = place.y_cm * 10;
      assert.ok(y < sec.outer.y || y > sec.outer.y + sec.outer.h, `the ${role(s, sp.way)}'s driver (${y} mm) is in the ${role(s, sec.way)}'s section (${sec.outer.y}–${sec.outer.y + sec.outer.h} mm)`);
      // Nor does its divider cut through another box.
      if (sp.shape !== "box") continue;
      const lo = sp.outer.y, hi = sp.outer.y + sp.outer.h, e = sec.open.bottom ? sec.outer.y : sec.outer.y + sec.outer.h;
      assert.ok(hi <= e + 0.5 || lo >= e - 0.5, `the ${role(s, sec.way)}'s divider cuts the ${role(s, sp.way)}'s box`);
    }
  }
};

test("example A (D5): a ported subwoofer and a ported woofer in one cabinet, each at its own Vb", () => {
  const s = cabinetStep(withVb(cabinetStep(load("cabinet-d5")), 0, 70));
  const p = cabinetPlan(s)!;
  assert.ok(p);
  assert.equal(spaceOf(p, s, "subwoofer").shape, "main");
  const woofer = spaceOf(p, s, "woofer");
  assert.equal(woofer.shape, "box");
  // A narrow tower: the woofer's box runs wall to wall, leaving the subwoofer a passage behind it.
  assert.ok(woofer.open.left && woofer.open.right && !woofer.open.back);
  assert.ok(woofer.passage && woofer.passage.area_cm2 > woofer.passage.cone_cm2);
  const mid = spaceOf(p, s, "mid");
  assert.equal(mid.shape, "box");
  assert.equal(mid.inside.w, 175);
  // It ends a board above the woofer's box: it stands on the woofer box's top (#1185, one board).
  assert.ok(mid.open.bottom && mid.outer.y + mid.outer.h === woofer.outer.y, `mid ${mid.outer.y}+${mid.outer.h}, woofer ${woofer.outer.y}`);
  // The dome tweeter has no box: it opens into the space behind it.
  const tweeter = canonical(s).speaker.ways.findIndex((w) => w.role === "tweeter");
  assert.ok(p.spaces.some((sp) => sp.holds.includes(tweeter)));
  assert.ok(!p.spaces.some((sp) => sp.way === tweeter));
  atVb(p);
  // The depth is the worked-out side: about 39 cm outside for 70 + 15 + 4.4 L in a 30 × 114 cm front.
  assert.ok(p.size.depth_cm > 36 && p.size.depth_cm < 42, `${p.size.depth_cm}`);
  assert.equal(s.volume.depth_cm, p.size.depth_cm);
});

test("the 4 Dec 5-way file joins one cabinet: the lowest way keeps what it was simulated in (D7), places stay (D3)", () => {
  const old = load("cabinet-5way");
  assert.equal(isCovered(old), false, "not joined until its first step");
  const s = cabinetStep(old);
  const c = canonical(s);
  assert.equal(c.speaker.cabinet?.solve, "depth");
  assert.ok(c.speaker.ways.every((w) => w.chamberIn === null && typeof w.y_cm === "number"));
  const sub = speakerDesign(c, c.speaker.ways[0]!.inSpeaker)!;
  assert.ok("vb_l" in sub && Math.abs(sub.vb_l - 73.2) < 0.15, `sub ${"vb_l" in sub ? sub.vb_l : "?"} L`);
  const p = cabinetPlan(s)!;
  // No section reaches past another way's driver (#1181: it used to swallow the woofer's).
  ownAir(p, s);
  // The mid-bass's 0.8 L can't be built behind its driver: built at the least size.
  const mb = spaceOf(p, s, "midbass");
  assert.ok(mb.least_l !== null && mb.least_l > 1.5);
  // The places as drawn leave the woofer's 40 L only a deep wall-to-wall box (a section would have
  // to reach below its driver): the main space gets the spare air (Checks: cabinet_spare).
  atVb({ ...p, spaces: p.spaces.slice(1) });
  // Simulated in the typed Vb, not the built volume.
  const view = viewOf(s, 0);
  assert.equal(builtVbOf(view, sub), (sub as { vb_l: number }).vb_l);
  // Joined once: a second step changes nothing.
  assert.equal(cabinetStep(s), s);
});

test("a way forced to a section can come out bigger than its box; Built as main moves the main space", () => {
  const s = cabinetStep(load("cabinet-3way-section"));
  const p = cabinetPlan(s)!;
  const mid = spaceOf(p, s, "mid");
  assert.equal(mid.shape, "section");
  assert.ok(mid.least_l !== null && mid.least_l > mid.vb_l);
  const auto = cabinetStep(setBuiltAs(s, 1, "auto"));
  assert.equal(spaceOf(cabinetPlan(auto)!, auto, "mid").shape, "box");
  const m = cabinetStep(setBuiltAs(auto, 1, "main"));
  assert.equal(cabinetPlan(m)!.spaces[0]!.way, 1);
  // One main space: making another way main takes it from the mid.
  const back = setBuiltAs(m, 0, "main");
  assert.equal(canonical(back).speaker.ways[1]!.chamberShape, null);
});

test("worked out: height, or nothing (room left is spare, too small is short)", () => {
  const s = cabinetStep(withVb(cabinetStep(load("cabinet-d5")), 0, 70));
  const byHeight = cabinetStep(setSolve({ ...s, volume: { ...s.volume, depth_cm: 45 } }, "height"));
  const ph = cabinetPlan(byHeight)!;
  assert.equal(ph.solved, "height");
  assert.equal(byHeight.volume.depth_cm, 45);
  assert.ok(byHeight.volume.height_cm < s.volume.height_cm);
  atVb(ph);
  const typed = setSolve({ ...s, volume: { ...s.volume, depth_cm: 60 } }, "none");
  const big = cabinetPlan(cabinetStep(typed))!;
  assert.ok(big.spare_cm > 5, `spare ${big.spare_cm}`);
  const small = cabinetPlan(cabinetStep(setSolve({ ...s, volume: { ...s.volume, depth_cm: 25 } }, "none")))!;
  assert.ok(small.spaces[0]!.net_l < small.spaces[0]!.vb_l - 5);
});

test("the depth is held by the deepest driver or port: the room left is closed off below", () => {
  const s = cabinetStep(withVb(cabinetStep(load("cabinet-d5")), 0, 20));
  const p = cabinetPlan(s)!;
  assert.ok(p.floor, "held");
  assert.ok(p.spare_cm > 0);
  atVb(p);
});

test("Build's volumes come from the spaces; chambers are the spaces but the main one", () => {
  const s = cabinetStep(withVb(cabinetStep(load("cabinet-d5")), 0, 70));
  const p = cabinetPlan(s)!;
  for (const sp of p.spaces) {
    const v = viewOf(s, sp.way);
    const d = speakerDesign(v, canonical(s).speaker.ways[sp.way]!.inSpeaker)!;
    assert.ok(Math.abs(volumeFor(v, d).net_l - sp.net_l) < 0.3, `way ${sp.way}: ${volumeFor(v, d).net_l} vs ${sp.net_l}`);
  }
  assert.equal(chambersOf(s).length, p.spaces.length - 1);
});

test("not the solver's: one way, another cabinet shape", () => {
  assert.equal(cabinetPlan(DEFAULT_STATE), null);
  const s = cabinetStep(load("cabinet-d5"));
  assert.equal(cabinetPlan({ ...s, volume: { ...s.volume, shape: "cylinder" } }), null);
  assert.equal(joinCabinet(DEFAULT_STATE), DEFAULT_STATE);
  assert.equal(fitCabinet(DEFAULT_STATE), DEFAULT_STATE);
});

test("Checks: the 5-way file's mid-bass can't be built at its 0.8 L; a too-small cabinet is red with its fixes", async () => {
  const { cabinetIssues } = await import("../src/checksBuild.ts");
  const s = cabinetStep(load("cabinet-5way"));
  const rows = cabinetIssues(s);
  const small = rows.find((r) => r.kind === "section_small");
  assert.ok(small && small.actions?.some((a) => a.id === "use_vb" && (a.data ?? 0) > 1.5));
  const tight = cabinetStep(setSolve({ ...s, volume: { ...s.volume, depth_cm: 25 } }, "none"));
  const short = cabinetIssues(tight).find((r) => r.kind === "cabinet_short");
  assert.ok(short && short.tone === "over" && short.actions?.some((a) => a.id === "solve_depth"));
  assert.deepEqual(cabinetIssues(DEFAULT_STATE), []);
});

test("a project joined without old chambers keeps the default stack: highest way on top, centred as the width changes (#1081)", () => {
  // The d5 file with nothing typed on the front and no chamber: what a new project looks like when it
  // gets more ways (Add a way's "In the cabinet" gives each its own space, not a chamber).
  const raw = load("cabinet-d5");
  const c = canonical(raw);
  const fresh: AppState = { ...c, speaker: { ...c.speaker, ways: c.speaker.ways.map((w) => ({ ...w, x_cm: null, y_cm: null, chamberIn: null })) } };
  const s = cabinetStep(fresh);
  assert.ok(canonical(s).speaker.ways.every((w) => w.x_cm === null && w.y_cm === null), "nothing pinned");
  const order = (st: AppState) => {
    const p = cabinetPlan(st)!;
    return p.places.map((pl, i) => ({ role: role(st, i), y: pl.y_cm, x: pl.x_cm })).sort((a, b) => a.y - b.y);
  };
  assert.deepEqual(order(s).map((o) => o.role), ["tweeter", "mid", "woofer", "subwoofer"]);
  // Narrower: every driver stays centred.
  const narrow = cabinetStep(setSolve({ ...s, volume: { ...s.volume, width_cm: 28 } }, "height"));
  for (const o of order(narrow)) assert.equal(o.x, narrow.volume.width_cm / 2, o.role);
});

test("mainSpaceOff (#1120): short past max(0.3 L, 1 %), spare past max(0.5 L, 2 %), else at volume", () => {
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 12 }), null);
  // Small boxes: the litre floors.
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 11.75 }), null);
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 11.6 }), "short");
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 12.45 }), null);
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 12.6 }), "spare");
  // Big boxes: the percentages.
  assert.equal(mainSpaceOff({ vb_l: 100, net_l: 99.1 }), null);
  assert.equal(mainSpaceOff({ vb_l: 100, net_l: 98.9 }), "short");
  assert.equal(mainSpaceOff({ vb_l: 100, net_l: 101.9 }), null);
  assert.equal(mainSpaceOff({ vb_l: 100, net_l: 102.1 }), "spare");
  // The session's woofer (#1117): 16.4 L built for a 12 L box.
  assert.equal(mainSpaceOff({ vb_l: 12, net_l: 16.4 }), "spare");
});

test("#1181: in the 7 Dec 5-way, the subwoofer gets the air round the boxes, and no section swallows a driver", () => {
  const r = readProjectFile(readFileSync(new URL("./fixtures/cabinet-5way-braces.sbgenius", import.meta.url), "utf8"))!;
  const s = r.state;
  const p = cabinetPlan(s)!;
  ownAir(p, s);
  // The subwoofer is the main space at its Vb; the mid-bass has a box of its own.
  assert.equal(role(s, p.spaces[0]!.way), "subwoofer");
  atVb(p);
  assert.equal(spaceOf(p, s, "midbass").shape, "box");
  // The woofer's wall-to-wall box leaves the subwoofer's air a passage, checked against its cone.
  assert.equal(spaceOf(p, s, "woofer").passage?.cone_cm2, 350);
});

/** No two boxes overlap (#1185). */
const apart = (p: CabinetPlan) => {
  const boxes = p.spaces.filter((sp) => sp.shape === "box");
  for (const a of boxes)
    for (const b of boxes) {
      if (a === b) continue;
      const across = a.outer.x < b.outer.x + b.outer.w && b.outer.x < a.outer.x + a.outer.w;
      const up = a.outer.y < b.outer.y + b.outer.h && b.outer.y < a.outer.y + a.outer.h;
      assert.ok(!(across && up), `ways ${a.way} and ${b.way} overlap`);
    }
};

test("#1185: boxes between close drivers share a board at less clearance; too close, Checks offers to move the lower one", async () => {
  const { cabinetIssues } = await import("../src/checksBuild.ts");
  const s = readProjectFile(readFileSync(new URL("./fixtures/cabinet-5way-braces.sbgenius", import.meta.url), "utf8"))!.state;
  const p = cabinetPlan(s)!;
  // The mid-bass and woofer drivers are 61 mm apart: the mid-bass box stands on the woofer box's top.
  apart(p);
  assert.deepEqual(p.overlaps, []);
  const mb = spaceOf(p, s, "midbass"), wf = spaceOf(p, s, "woofer");
  assert.ok(mb.open.bottom && !wf.open.top);
  assert.equal(mb.outer.y + mb.outer.h, wf.outer.y);
  // The mid box (deeper) and the mid-bass box (wider) touch: one board, the mid's bottom made to cover both.
  const mid = spaceOf(p, s, "mid");
  assert.ok(mb.open.top && !mid.open.bottom);
  assert.deepEqual(mid.board, { x: mb.outer.x, w: mb.outer.w, d: mid.outer.d });
  assert.equal(mid.outer.y + mid.outer.h, mb.outer.y);
  assert.ok(mid.panels.some((x) => x.name === "bottom, shared with the mid-bass's box" && x.a === 266));
  assert.equal(mb.least_l, Math.round(mb.net_l * 10) / 10);
  // Each cutout keeps at least 10 mm to the board.
  const mbLow = mb.centres[0]!.y + mb.cutout_mm / 2, wfHigh = wf.centres[0]!.y - wf.cutout_mm / 2;
  assert.ok(wf.outer.y - mbLow >= 10 && wfHigh - (wf.outer.y + s.volume.wall_mm) >= 10);
  // Each box still gets its Vb (the mid-bass is held at its driver's depth).
  assert.ok(Math.abs(wf.net_l - wf.vb_l) < 0.1);
  assert.ok(!cabinetIssues(s).some((i) => i.kind === "box_overlap"));
  // The woofer 3 cm higher: no room even sharing a board.
  const close = setWayXo(s, 1, { y_cm: 65.7 });
  const pc = cabinetPlan(close)!;
  assert.equal(pc.overlaps.length, 1);
  const row = cabinetIssues(close).find((i) => i.kind === "box_overlap")!;
  assert.ok(row, "a Checks row");
  assert.equal(row.title, "The mid-bass's and woofer's boxes overlap");
  const move = row.actions!.find((a) => a.id === "move_way")!;
  assert.match(move.label, /^Move the woofer down \d+\.\d cm$/);
  // Its action clears it.
  const moved = setWayXo(close, 1, { y_cm: move.data! });
  assert.deepEqual(cabinetPlan(moved)!.overlaps, []);
  apart(cabinetPlan(moved)!);
});

/** The 16 Dec 3-way (#1717): an 8″ woofer ported in 55 L, a 6″ mid in its own sealed box, a dome; `width_cm` widens the cabinet. */
function backPort(shape: "round" | "slot", width_cm?: number): { s: AppState; vents: SpaceVent[]; warnings: string[] } {
  const drv = (id: string) => driverFromRecord(`sb-acoustics/${id}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${id}.json`, import.meta.url), "utf8")));
  let s = sizeForNewDriver({ ...withDriver(DEFAULT_STATE, drv("sb23nrxs45-8")), drivers: 1 }, null).state;
  const named = setRole(s, 0, "woofer");
  assert.ok(typeof named !== "string");
  s = named;
  const id = s.designs.find((d) => d.kind === "vented")!.id;
  const port = shape === "round" ? { shape, count: 1, diameter_cm: 10, length_cm: 37.8, flare_cm: 2 } : { shape, count: 1, slotWidth_cm: 20, slotHeight_cm: 3, length_cm: 34 };
  s = { ...s, designs: s.designs.map((d) => (d.id === id ? ({ ...d, vb_l: 55, ...port } as typeof d) : d)) };
  s = cabinetStep(setWayXo(s, 0, { inSpeaker: id }));
  for (const [role, file, box] of [["mid", "sb15nrxc30-8", "sealed"], ["tweeter", "sb26adc-c000-4", "none"]] as const) {
    const r = addWayStep(s, { role, id: `sb-acoustics/${file}`, box, drivers: 1 }, drv(file));
    assert.ok(typeof r !== "string");
    s = cabinetStep(r.least?.state ?? r.state);
  }
  if (width_cm) s = cabinetStep({ ...s, volume: { ...s.volume, width_cm } });
  s = canonical(s);
  const plan = cabinetPlan(s)!;
  const cut = buildCutOf(s, "box", new Map(), new Map(), s.ts.sd_cm2);
  return { s, vents: ventsOf(viewOf(s, 0), plan.spaces.find((x) => x.way === 0)!, s.volume.wall_mm, plan), warnings: cut.kind === "cut" ? cut.c.warnings : [] };
}

test("#1717, #1690: a port on the back keeps clear of the mid's box and the woofer's motor, or Checks says there is no room", () => {
  // The cabinet Build makes has no free place for the 37.8 cm tube: it used to run 10 cm through the mid's box, unsaid.
  const narrow = backPort("round");
  assert.deepEqual(check(narrow.s).broken, []);
  assert.ok(narrow.vents[0]!.tight);
  // Its hole stays on the back, where the wall has room, not across the woofer on the front.
  assert.deepEqual([narrow.vents[0]!.on, narrow.vents[0]!.x], ["back", 172]);
  assert.ok(narrow.warnings.some((w) => w.startsWith("No room for the port in the woofer's own space")), narrow.warnings.join("; "));
  // Wide enough: beside the mid's box, with nothing to say.
  for (const shape of ["round", "slot"] as const) {
    const wide = backPort(shape, 80);
    assert.deepEqual(check(wide.s).broken, [], shape);
    assert.ok(!wide.vents[0]!.tight, shape);
    assert.ok(!wide.warnings.some((w) => w.startsWith("No room")), shape);
  }
});
