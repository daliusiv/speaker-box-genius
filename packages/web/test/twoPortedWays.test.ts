// Two ported ways in one cabinet (#1751, #1752): each way's own port place, distance and tube.
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "./cabinetCases.ts";
import { bentLegs } from "../src/bentPort.ts";
import { bentOf, buildCutOf, wayPortsOf } from "../src/buildCut.ts";
import { cabinetSpotsOf, faceHolesOf } from "../src/preview3d.ts";
import { cabinetPlan } from "../src/sections.ts";
import { canonical, setWayDesign, speakerDesign, viewOf } from "../src/speaker.ts";
import { linkedDesign } from "../src/sim.ts";
import { holePlacesOf, onAxisPath, ventDistancesOf } from "../src/ventPlace.ts";
import type { AppState, VentedDesign } from "../src/state.ts";

const cutOf = (s: AppState) => {
  const r = buildCutOf(s, "box", new Map(), new Map(), s.ts.sd_cm2);
  if (r.kind !== "cut") throw new Error(r.kind);
  return r;
};

/** A ported subwoofer (port on the front) and a ported woofer (port on the back), a sealed mid and a dome. */
const speaker = () =>
  canonical(
    build({
      name: "two ported ways",
      ways: [{ role: "subwoofer", box: "ported" }, { role: "woofer", box: "ported", wall: "back" }, { role: "mid", box: "sealed" }, { role: "tweeter", box: "none" }],
      cabinet: { solve: "depth" },
    }),
  );
const woofer = (s: AppState) => speakerDesign(viewOf(s, 1), s.speaker.ways[1]!.inSpeaker) as VentedDesign;

test("#1752: each way's port has its own line, where the cut list cuts it", () => {
  const s = speaker();
  const rows = holePlacesOf(s);
  assert.deepEqual(rows.map((r) => r.name), ["SW port", "W port"]);
  const holes = cutOf(s).c.holes;
  for (const [row, hole] of [[rows[0]!, holes.find((h) => /^Port/.test(h.name))!], [rows[1]!, holes.find((h) => h.name === "Woofer port")!]] as const) {
    assert.equal(row.at.wall, hole.wall);
    assert.ok(Math.abs(row.at.x_cm * 10 - hole.at![0]!.x) <= 2.6, `${row.name} from left: ${row.at.x_cm} cm, cut at ${hole.at![0]!.x} mm`);
    assert.ok(Math.abs(row.at.y_cm * 10 - hole.at![0]!.y) <= 2.6, `${row.name} from top: ${row.at.y_cm} cm, cut at ${hole.at![0]!.y} mm`);
  }
});

test("#1752: the simulation takes the lowest way's port distance from its own port", () => {
  const s = speaker();
  const { W, H, D, spots } = cabinetSpotsOf(s)!;
  assert.equal(spots.length, 1);
  const hole = cutOf(s).c.holes.find((h) => /^Port/.test(h.name))!;
  // The back's from-left is marked from behind; its distance is to the nearest edge, so either side does.
  const own = onAxisPath({ wall: hole.wall!, x: hole.at![0]!.x, y: hole.at![0]!.y, z: 0 }, { W, H, D }) / 10;
  assert.ok(Math.abs(ventDistancesOf(s, linkedDesign(s)!, "on-axis")![0]! - own) <= 0.1);
});

test("#1752: Build draws each port once, each its own way's", () => {
  assert.deepEqual(faceHolesOf(speaker()).map((h) => h.way).sort(), [0, 1]);
});

test("#1751: the cut list has every way's port tube", () => {
  const s = speaker();
  const { port, morePorts } = cutOf(s);
  assert.equal(port!.length, (linkedDesign(s) as VentedDesign).length_cm * 10);
  assert.deepEqual(morePorts.map((p) => [p.way, p.port.count, p.port.length]), [[1, woofer(s).count, woofer(s).length_cm * 10]]);
  const slot = setWayDesign(s, 1, woofer(s).id, { shape: "slot" } as Partial<VentedDesign>);
  assert.ok(cutOf(slot).morePorts[0]!.port.slot);
});

test("one ported way: its line is still just Port, and there are no more tubes", () => {
  const s = canonical(build({ name: "one ported way", ways: [{ role: "woofer", box: "ported" }, { role: "mid", box: "sealed" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  assert.deepEqual(holePlacesOf(s).map((r) => r.name), ["Port"]);
  assert.equal(cutOf(s).morePorts.length, 0);
});

test("a ported woofer above a sealed subwoofer: its line and its tube are listed", () => {
  const s = canonical(build({ name: "sealed sub", ways: [{ role: "subwoofer", box: "sealed" }, { role: "woofer", box: "ported" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  assert.deepEqual(holePlacesOf(s).map((r) => r.name), ["W port"]);
  assert.deepEqual(cutOf(s).morePorts.map((p) => p.way), [1]);
});

test("#1751: a higher way's bent port has the legs that fit its own space, from its own hole", () => {
  for (const builtAs of [undefined, "box"] as const) {
    const s0 = canonical(build({ name: "bent woofer port", ways: [{ role: "subwoofer", box: "ported" }, { role: "woofer", box: "ported", wall: "back", ...(builtAs ? { builtAs } : {}) }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
    const s = setWayDesign(s0, 1, woofer(s0).id, { shape: "round", count: 1, diameter_cm: 5, length_cm: 35, bend: 1 } as Partial<VentedDesign>);
    const sp = cabinetPlan(s)!.spaces.find((x) => x.way === 1)!;
    const t = s.volume.wall_mm, v = sp.vents[0]!;
    const own = sp.shape !== "main";
    const inside = { w: sp.inside.w / 10, h: sp.inside.h / 10, d: sp.inside.d / 10 };
    const start = { width: (v.x - sp.outer.x - (own && !sp.open.left ? t : 0)) / 10, height: (v.y - sp.outer.y - (own && !sp.open.top ? t : 0)) / 10 };
    const legs = bentLegs(inside, v.on, 5, 35, start)!;
    const { bent } = cutOf(s).morePorts[0]!.port;
    assert.ok(bent, `${sp.shape}: bent`);
    assert.deepEqual([bent.leg1, bent.leg2], [legs.leg1_cm * 10, legs.leg2_cm * 10]);
    // Its open end keeps a port diameter clear of the space's own wall, whatever the way's calculator box is.
    const span = { width: inside.w, height: inside.h, depth: inside.d }[legs.along2];
    const at = legs.along2 === "height" ? start.height : start.width;
    assert.ok(bent.leg2 / 10 + 5 <= Math.max(at, span - at) + 0.1);
    // The way's own calculator box plays no part.
    const other: AppState = { ...s, speaker: { ...s.speaker, others: s.speaker.others.map((w, i) => (i === 0 ? { ...w, volume: { ...w.volume, width_cm: 90, height_cm: 90, depth_cm: 90 } } : w)) } };
    assert.deepEqual(cutOf(other).morePorts[0]!.port.bent, bent);
  }
});

test("#1801: the lowest way's bent port stays in its own space, clear of the other ways' boxes", () => {
  for (const builtAs of ["section", "box"] as const)
    for (const wall of ["front", "back"] as const) {
      const s0 = canonical(build({ name: "bent sub port", ways: [{ role: "subwoofer", box: "ported", wall }, { role: "woofer", box: "ported", wall: "back", builtAs }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
      const s = setWayDesign(s0, 0, linkedDesign(s0)!.id, { shape: "round", count: 1, diameter_cm: 7, length_cm: 50, bend: 1 } as Partial<VentedDesign>);
      const cut = cutOf(s);
      const bent = cut.port!.bent;
      const plan = cabinetPlan(s)!;
      const hole = cut.c.holes.find((h) => /^Port/.test(h.name))!;
      const what = `${builtAs}, ${hole.wall}`;
      assert.ok(bent, `${what}: bent`);
      assert.ok(Math.abs(bent.leg1 + bent.leg2 - 500) < 0.2, what);
      // Leg 2, up or down from the hole, ends a port diameter short of its space's end and of any other way's space in its line.
      const own = plan.spaces.find((x) => x.way === 0)!;
      const y = hole.at![0]!.y, r = 38;
      const x = hole.wall === "back" ? s.volume.width_cm * 10 - hole.at![0]!.x : hole.at![0]!.x;
      const depth = hole.wall === "back" ? own.inside.d - bent.leg1 : bent.leg1;
      const others = plan.spaces.filter((o) => o !== own && o.outer.x < x + r && o.outer.x + o.outer.w > x - r && depth - r < o.outer.d);
      const down = Math.min(own.outer.y + own.outer.h, ...others.filter((o) => o.outer.y >= y).map((o) => o.outer.y)) - y;
      const up = y - Math.max(own.outer.y, ...others.filter((o) => o.outer.y < y).map((o) => o.outer.y + o.outer.h));
      assert.ok(bent.leg2 + 70 <= Math.max(up, down) + 1, `${what}: second length ${bent.leg2} mm, room up ${up}, down ${down}`);
    }
});

test("#1801: a bent port with no pair of lengths clear of the other ways' boxes stays bent, never a straight tube", () => {
  let none = 0;
  for (const n of [3, 4, 5]) {
    const roles = ["subwoofer", "woofer", "midbass", "mid", "tweeter"] as const;
    const picked = [...roles.slice(0, n - 1), "tweeter"] as (typeof roles)[number][];
    const s0 = canonical(build({ name: `bent, ${n}-way`, ways: picked.map((role, i) => ({ role, box: i === 0 ? "ported" : role === "tweeter" ? "none" : "sealed", ...(i === 0 ? { wall: "back" as const } : {}) })), cabinet: { solve: "depth" } }));
    const s = setWayDesign(s0, 0, linkedDesign(s0)!.id, { shape: "round", count: 1, diameter_cm: 7, length_cm: 50, bend: 1 } as Partial<VentedDesign>);
    const d = linkedDesign(s) as VentedDesign;
    const bent = cutOf(s).port!.bent;
    assert.ok(bent, `${n}-way: bent`);
    assert.ok(Math.abs(bent.leg1 + bent.leg2 - 500) < 0.2, `${n}-way`);
    if (bent.leg1 === bentOf(s, d)!.bent.leg1 && bent.leg2 === bentOf(s, d)!.bent.leg2) none++;
  }
  assert.ok(none > 0, "one of them has no pair that fits its own space");
});

test("#1793: the Side section takes each way's port from the same place as the cut list: its length, shape and legs", () => {
  const bend = (s: AppState, way: number, d: VentedDesign) => setWayDesign(s, way, d.id, { shape: "round", count: 1, diameter_cm: 5, length_cm: 35, bend: 1 } as Partial<VentedDesign>);
  const s0 = speaker();
  for (const s of [s0, setWayDesign(s0, 1, woofer(s0).id, { shape: "slot" } as Partial<VentedDesign>), bend(bend(s0, 0, linkedDesign(s0) as VentedDesign), 1, woofer(s0))]) {
    const ports = wayPortsOf(s);
    const { port, morePorts } = cutOf(s);
    assert.deepEqual([...ports.keys()], [0, 1]);
    for (const [way, cut] of [[0, port!], [1, morePorts[0]!.port]] as const) {
      const { d, legs } = ports.get(way)!;
      assert.equal(d.length_cm * 10, cut.length);
      assert.equal(d.shape === "slot", Boolean(cut.slot));
      assert.deepEqual(legs && { leg1: legs.leg1_cm * 10, leg2: legs.leg2_cm * 10 }, cut.bent ?? null);
    }
  }
  // Only a higher way ported: its port alone.
  const sealedSub = canonical(build({ name: "sealed sub", ways: [{ role: "subwoofer", box: "sealed" }, { role: "woofer", box: "ported" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  assert.deepEqual([...wayPortsOf(sealedSub).keys()], [1]);
});
