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
  // RSS315HO-4-like: a 282 mm cutout, so a 36.7 cm frame and a 36.7 cm square front.
  const one: AppState = { ...DEFAULT_STATE, ts: { ...DEFAULT_STATE.ts, sd_cm2: 506 }, volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 282, link: "none" } };
  const min = frontMinimum(one)!;
  const s: AppState = { ...one, volume: { ...one.volume, width_cm: min.width_cm, height_cm: min.height_cm } };
  const [p] = placements(s, [506], { width_cm: min.width_cm, height_cm: min.height_cm });
  assert.ok(Math.abs(p!.y_cm - min.height_cm / 2) < 0.06, `From top ${p!.y_cm} cm on a ${min.height_cm} cm front`);
  assert.ok(cutoutsFit(s));
  // A tall front keeps the default: 2 cm below the top edge.
  const [tall] = placements(s, [506], { width_cm: min.width_cm, height_cm: 60 });
  assert.ok(Math.abs(tall!.y_cm - (2 + 36.66 / 2)) < 0.05, `From top ${tall!.y_cm} cm`);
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
