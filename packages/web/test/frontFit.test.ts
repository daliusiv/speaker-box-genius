/**
 * A box sized for its volume carries its drivers on the front: a new DSA175 + SB21 two-way's
 * cabinet was 17.9 cm wide (14.3 cm inside) for a 144 mm cutout (30 Nov).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readProjectJson } from "../src/formats/project.ts";
import { EDGE_MM, frontMinimum, placements } from "../src/placement.ts";
import { dimensionsFor, linkVolume, volumeFor } from "../src/sim.ts";
import { allWays, canonical } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const project = readProjectJson(readFileSync(new URL("./fixtures/dsa175-sb21-2way.sbgenius", import.meta.url), "utf8"))!;
const sealed = project.designs.find((d) => d.id === "d1")!;

/** Every way's cutout on the outside front, EDGE_MM clear of its edges. */
function cutoutsFit(s: AppState): boolean {
  const views = allWays(s);
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  const p = placements(s, sd, { width_cm: s.volume.width_cm, height_cm: s.volume.height_cm });
  return views.every((v, i) => {
    const cut = v.volume.driverCutout_mm;
    if (!(cut > 0)) return true;
    const r = cut / 20 + EDGE_MM / 10;
    return p[i]!.x_cm - r >= -0.05 && p[i]!.x_cm + r <= s.volume.width_cm + 0.05 && p[i]!.y_cm - r >= -0.05 && p[i]!.y_cm + r <= s.volume.height_cm + 0.05;
  });
}

test("Build's cabinet for a two-way carries the woofer and the tweeter, at the woofer's volume", () => {
  assert.ok(project, "the project opens");
  // As before Build links it: the example project's box, not yet sized.
  const c = canonical({ ...project, volume: { ...project.volume, width_cm: 40, height_cm: 50, depth_cm: 45, link: "none" } });
  const v = linkVolume(c, "d1");
  const s = { ...c, volume: v };
  const inside = v.width_cm - (2 * v.wall_mm) / 10;
  assert.ok(inside * 10 >= 144 + 2 * EDGE_MM, `${inside} cm inside for a 144 mm cutout`);
  assert.ok(cutoutsFit(s), `${v.width_cm} × ${v.height_cm} cm front`);
  const net = volumeFor(s, sealed).net_l;
  assert.ok(Math.abs(net - 3.9) <= 0.1, `${net} L for 3.9 L`);
  assert.ok(v.depth_cm * 10 - 2 * v.wall_mm >= v.driverDepth_mm, "room for the magnet behind the front");
});

test("one way: the box is no narrower than its driver needs; a big box keeps its proportions", () => {
  const one: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 144, link: "none" } };
  const d = one.designs.find((x) => x.kind === "sealed")!;
  const small = dimensionsFor(one, d, 3.9)!;
  const min = frontMinimum({ ...one, volume: small })!;
  assert.ok(small.width_cm >= min.width_cm && small.height_cm >= min.height_cm, `${small.width_cm} × ${small.height_cm}`);
  // Already big enough: scaled as a whole, as before.
  const big = dimensionsFor(one, d, 60)!;
  const k = big.width_cm / one.volume.width_cm;
  assert.ok(Math.abs(big.height_cm / one.volume.height_cm - k) < 0.01 && Math.abs(big.depth_cm / one.volume.depth_cm - k) < 0.01);
  // The calculator's own sizing keeps the proportions asked for.
  const asked = dimensionsFor(one, d, 3.9, "keep", false)!;
  assert.ok(asked.width_cm < min.width_cm);
});

test("one way: a big driver on a front only just big enough for it sits inside it, centred (#1565)", () => {
  // RSS315HO-4-like: a 282 mm cutout, so a 31.9 cm frame on a square front as wide as the cutout, its margins and the walls need.
  const one: AppState = { ...DEFAULT_STATE, ts: { ...DEFAULT_STATE.ts, sd_cm2: 506 }, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 282, link: "none" } };
  const min = frontMinimum(one)!;
  const s: AppState = { ...one, volume: { ...one.volume, width_cm: min.width_cm, height_cm: min.height_cm } };
  const [p] = placements(s, [506], { width_cm: min.width_cm, height_cm: min.height_cm });
  assert.ok(Math.abs(p!.y_cm - min.height_cm / 2) < 0.06, `From top ${p!.y_cm} cm on a ${min.height_cm} cm front`);
  assert.ok(cutoutsFit(s));
  // A tall front keeps the default: 2 cm below the top edge.
  const [tall] = placements(s, [506], { width_cm: min.width_cm, height_cm: 60 });
  assert.ok(Math.abs(tall!.y_cm - (2 + (1.09 * 28.2 + 1.2) / 2)) < 0.05, `From top ${tall!.y_cm} cm`);
});

test("Size to volume and linking a design stop at 5 m a side, as a typed size does, keeping the proportions (#1609)", async () => {
  const { MAX_SIZE_CM } = await import("../src/state.ts");
  const s = DEFAULT_STATE;
  const d = s.designs[0]!;
  // 1,000,000 L: about 10 m a side at the default proportions.
  const big = dimensionsFor(s, d, 1e6, "keep")!;
  const sides = [big.width_cm, big.height_cm, big.depth_cm];
  assert.ok(Math.max(...sides) <= MAX_SIZE_CM, `${sides.join(" × ")} cm`);
  assert.ok(Math.max(...sides) > MAX_SIZE_CM - 1, "the largest side is the limit");
  const k = (v: AppState["volume"]) => [v.width_cm / v.depth_cm, v.height_cm / v.depth_cm];
  const at = k(dimensionsFor(s, d, 100, "keep")!);
  for (const [i, r] of k(big).entries()) assert.ok(Math.abs(r - at[i]!) < 0.02, `proportion ${i}: ${r} vs ${at[i]}`);
  const linked = linkVolume({ ...s, designs: s.designs.map((x) => (x.id === d.id ? { ...x, vb_l: 1e6 } : x)), volume: { ...s.volume, link: "none" } }, d.id);
  assert.ok(Math.max(linked.width_cm, linked.height_cm, linked.depth_cm) <= MAX_SIZE_CM);
  // A real box is untouched.
  const real = dimensionsFor(s, d, 100, "keep")!;
  assert.ok(Math.max(real.width_cm, real.height_cm, real.depth_cm) < 100);
});

// #1692: Build's frames are the engine's estimate, the one Checks and the Side section use.
test("a driver's frame on the front is the engine's estimate; neighbours keep room for a box's board between their cutouts", async () => {
  const { frameFromCutoutCm, wayFrameCm } = await import("../src/placement.ts");
  const { driverShape } = await import("@sbg/engine");
  for (const cut of [98, 205, 282, 496]) {
    const f = driverShape({ physical: { cutout_mm: cut } }).frame as { d: number };
    assert.ok(Math.abs(frameFromCutoutCm(cut) * 10 - f.d) < 0.06, `${cut} mm`);
  }
  assert.ok(frameFromCutoutCm(496) < 56, "a 21-inch driver's front isn't 64.5 cm any more");
  const noCutout = driverShape({ sd_cm2: 220 }).frame as { d: number };
  assert.ok(Math.abs(wayFrameCm("woofer", 0, 220) * 10 - noCutout.d) < 1);
  // A small mid in its own box over a small woofer: 25 mm round the mid, its 18 mm board, 15 mm to the woofer's cutout.
  const { build } = await import("./cabinetCases.ts");
  const { allWays, canonical } = await import("../src/speaker.ts");
  const s = canonical(build({ name: "gap", ways: [{ role: "midbass", box: "sealed" }, { role: "mid", box: "sealed" }], cabinet: { solve: "depth" } }));
  const views = allWays(s);
  const ps = placements(s, views.map((v) => v.ts.sd_cm2!), { width_cm: s.volume.width_cm, height_cm: s.volume.height_cm });
  const gap = (ps[0]!.y_cm - ps[1]!.y_cm) * 10 - views[0]!.volume.driverCutout_mm / 2 - views[1]!.volume.driverCutout_mm / 2;
  assert.ok(gap >= 57.9, `${gap} mm between the cutouts`);
});

test("a cabinet saved when frames were taken as 1.3 x the cutout still holds its drivers: they sit no farther apart (#1692)", async (t) => {
  const { readFileSync } = await import("node:fs");
  const { build, DRIVERS } = await import("./cabinetCases.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { allWays, canonical } = await import("../src/speaker.ts");
  const { cabinetIssues } = await import("../src/checksBuild.ts");
  // Two small cutouts: the old frames left less than a board's room between them.
  const sb = (id: string) => driverFromRecord(`sb-acoustics/${id}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${id}.json`, import.meta.url), "utf8")));
  const was = { ...DRIVERS };
  Object.assign(DRIVERS, { midbass: sb("sb17nrxc35-8"), mid: sb("sb65wbac25-4") });
  t.after(() => Object.assign(DRIVERS, was));
  // The front the old frames gave: 2 cm above, between and below them.
  const now = canonical(build({ name: "saved", ways: [{ role: "midbass", box: "sealed" }, { role: "mid", box: "sealed" }], cabinet: { solve: "depth" } }));
  const [low, mid] = allWays(now).map((v) => v.volume.driverCutout_mm / 10) as [number, number];
  assert.ok(low > 0 && mid > 0);
  const height_cm = Math.ceil((1.3 * (low + mid) + 6) * 10) / 10;
  assert.ok(height_cm < now.volume.height_cm - 0.1, `${height_cm} cm then, ${now.volume.height_cm} cm now`);
  const s = canonical({ ...now, volume: { ...now.volume, height_cm } });
  const ps = placements(s, allWays(s).map((v) => v.ts.sd_cm2!), { width_cm: s.volume.width_cm, height_cm });
  assert.ok(ps[0]!.y_cm - ps[1]!.y_cm <= 0.65 * (low + mid) + 2 + 0.01, "no farther apart than they were");
  assert.ok(ps[0]!.y_cm <= height_cm - 2 - 0.65 * low + 0.01, "no lower than they were");
  assert.ok(!cabinetIssues(s).some((i) => i.kind === "front_short"), "the front still holds them");
});

test("a saved cabinet with a space below, an MTM pair or a 2.5-way keeps its drivers no lower than they were (#1692)", async (t) => {
  const { readFileSync } = await import("node:fs");
  const { build, DRIVERS } = await import("./cabinetCases.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { allWays, canonical, setBelow } = await import("../src/speaker.ts");
  const was = { ...DRIVERS };
  t.after(() => Object.assign(DRIVERS, was));
  const sb = (id: string) => driverFromRecord(`sb-acoustics/${id}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${id}.json`, import.meta.url), "utf8")));
  // A small woofer without a cutout in its datasheet: its frame is taken larger now than it was.
  const bare = (id: string) => ({ ...sb(id), cutout_mm: undefined });
  const placesOf = (s: AppState) => placements(s, allWays(s).map((v) => v.ts.sd_cm2!), { width_cm: s.volume.width_cm, height_cm: s.volume.height_cm });
  const at = (s: AppState, height_cm: number) => canonical({ ...s, volume: { ...s.volume, height_cm } });
  const before = (cut_cm: number) => 1.3 * cut_cm;
  const coneBefore = (sd: number) => 1.3 * 2 * Math.sqrt(sd / Math.PI);

  // 10 cm below: the front the old frames gave, and the divider.
  Object.assign(DRIVERS, { midbass: sb("sb17nrxc35-8"), mid: sb("sb65wbac25-4") });
  const two = canonical(setBelow(build({ name: "below", ways: [{ role: "midbass", box: "sealed" }, { role: "mid", box: "sealed" }], cabinet: { solve: "depth" } }), 10));
  const [low, mid] = allWays(two).map((v) => v.volume.driverCutout_mm / 10) as [number, number];
  const drivers_cm = before(low) + before(mid) + 6;
  const held = placesOf(at(two, drivers_cm + 10 + two.volume.wall_mm / 10))[0]!.y_cm;
  assert.ok(held <= 2 + before(mid) + 2 + before(low) / 2 + 0.01, `space below: the woofer at ${held} cm`);

  // Two woofers either side of the tweeter, then a 2.5-way's two, one over the other.
  Object.assign(DRIVERS, { midbass: bare("sb12nrx25-8"), woofer: bare("sb12nrx25-8") });
  const pair = canonical(build({ name: "mtm", ways: [{ role: "midbass", box: "sealed", drivers: 2 }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  const half = canonical(build({ name: "2.5", ways: [{ role: "woofer", box: "sealed" }, { role: "woofer", box: "none", shares: true }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  for (const [name, s] of [["MTM", pair], ["2.5-way", half]] as const) {
    const views = allWays(s);
    const f = coneBefore(views[0]!.ts.sd_cm2!);
    const tweeter = views.at(-1)!;
    const g = tweeter.volume.driverCutout_mm > 0 ? before(tweeter.volume.driverCutout_mm / 10) : Math.max(7, coneBefore(tweeter.ts.sd_cm2!));
    assert.equal(views[0]!.volume.driverCutout_mm, 0, "no cutout given");
    const gaps = name === "MTM" ? 3 : 4;
    const ps = placesOf(at(s, 2 + 2 * f + g + gaps + 2));
    const lowest = ps[0]!.y_cm + (name === "MTM" ? ps[0]!.spacing_cm / 2 : 0);
    assert.ok(lowest <= 2 + f + g + gaps + f / 2 + 0.01, `${name}: the lowest driver at ${lowest} cm, ${2 + f + g + gaps + f / 2} before`);
  }
});
