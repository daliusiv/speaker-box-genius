/**
 * Fixes from the 27 Nov 3-way usability session (#657), checked where they're logic.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chambersOf, EDGE_MM } from "../src/chamber.ts";
import { placements, frameFromCutoutCm } from "../src/placement.ts";
import { sizeForNewDriver } from "../src/quickStart.ts";
import { addWay, newWay, setWayXo } from "../src/speaker.ts";
import { linkVolume, volumeFor } from "../src/sim.ts";
import { gapText } from "../src/speakerSim.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";

test("Build's Used by sizes the box for the design first: its volume doesn't jump", () => {
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  // A Build box far bigger than the design (the session had 66 L against a 33.2 L design).
  const big: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, width_cm: 60, height_cm: 70, depth_cm: 60, link: "none" } };
  const v = linkVolume(big, vented.id);
  assert.equal(v.link, vented.id);
  const net = volumeFor({ ...big, volume: v }, vented).net_l;
  assert.ok(Math.abs(net - vented.vb_l) <= 0.2, `${net} vs ${vented.vb_l}`);
  // Unlinking leaves the size alone.
  assert.deepEqual(linkVolume({ ...big, volume: v }, "none"), { ...v, link: "none" });
});

test("a new driver from the launcher resizes an unlinked Build box for its first box", () => {
  const s: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, width_cm: 60, height_cm: 70, depth_cm: 60, link: "none" } };
  const r = sizeForNewDriver(s, null);
  const first = r.state.designs.find((d) => d.on && (d.kind === "sealed" || d.kind === "vented" || d.kind === "pr"))!;
  assert.ok("vb_l" in first);
  assert.ok(Math.abs(volumeFor(r.state, first).net_l - first.vb_l) <= 0.3);
  assert.equal(r.state.volume.link, "none");
});

/** Woofer (example driver and box) + a 4-inch mid in a chamber + a dome tweeter with a 78 mm cutout. */
function threeWay(base: AppState = DEFAULT_STATE): AppState {
  let r = addWay(base, "mid", newWay({
    driverName: "Test mid",
    ts: { ...DEFAULT_STATE.ts, fs: 70, qms: 3, qes: 0.5, vas_l: 3, re: 5.6, sd_cm2: 50 },
    designs: [{ ...newDesign("sealed", []), vb_l: 2.9 }],
    volume: { ...DEFAULT_STATE.volume, driverDisp_l: 0.11 },
  }));
  assert.ok(typeof r !== "string");
  r = addWay(r.state, "tweeter", newWay({
    ts: { ...DEFAULT_STATE.ts, sd_cm2: 6.6 },
    designs: [{ ...newDesign("ib", []), name: "No box" }],
    volume: { ...DEFAULT_STATE.volume, driverCutout_mm: 78 },
  }));
  assert.ok(typeof r !== "string");
  return setWayXo(r.state, 1, { chamberIn: r.state.speaker!.ways[0]!.id });
}

test("the default stack spaces a dome by its cutout, not its cone", () => {
  const s = threeWay();
  const p = placements(s, [210, 50, 6.6], { width_cm: 40, height_cm: 50 });
  const tweeter = p[2]!;
  // Frame from the 78 mm cutout: 10.1 cm, so its centre is at least half that from the top.
  assert.ok(tweeter.y_cm >= frameFromCutoutCm(78) / 2, `${tweeter.y_cm}`);
  assert.ok(tweeter.y_cm - 3.9 >= EDGE_MM / 10, "the cutout isn't at the top edge");
});

test("a chamber overlap fix never moves a driver off the front", () => {
  // The session: on a 42.9 cm tall front the fix put the woofer's centre at 37.7 cm (its cutout ran off the bottom).
  const short: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, width_cm: 34.3, height_cm: 42.9, depth_cm: 38.7 } };
  const s = setWayXo(setWayXo(setWayXo(threeWay(short), 1, { y_cm: 22 }), 2, { y_cm: 9 }), 0, { y_cm: 30 });
  const all = chambersOf(s).flatMap((c) => c.overlaps);
  assert.ok(all.length > 0, "the woofer reaches into the chamber");
  for (const c of chambersOf(s)) {
    for (const o of c.overlaps) {
      if (o.clearY_cm === null) {
        assert.ok(o.needH_cm > 42.9, "no room: it says how tall the cabinet must be");
        continue;
      }
      const cut = o.way === 0 ? 137 : 78;
      assert.ok(o.clearY_cm * 10 - cut / 2 >= EDGE_MM - 1 && o.clearY_cm * 10 + cut / 2 <= 429 - EDGE_MM + 1, `way ${o.way} at ${o.clearY_cm}`);
    }
  }
});

test("a crossover point in the gap between two ways says so", () => {
  assert.equal(
    gapText("Mid", "Tweeter", 1600, 2260, 1, 2),
    "The Mid's response is only reliable up to 1.6 kHz and the Tweeter's from 2.3 kHz: point 2 falls in the gap between them.",
  );
});
