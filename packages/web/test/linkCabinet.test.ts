/**
 * #1049: the cabinet follows the woofer's box in the speaker on every change, not on opening Build.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkCabinet, volumeFor } from "../src/sim.ts";
import { addWay, newWay, setWayXo, viewOf } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";

/** A 3-way whose cabinet isn't linked yet: the state a new project was in until Build was opened. */
function unlinked(): AppState {
  const base: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: "none" } };
  let r = addWay(base, "mid", newWay({ designs: [{ ...newDesign("sealed", []), vb_l: 3 }] }));
  assert.ok(typeof r !== "string");
  r = addWay(r.state, "tweeter", newWay({ designs: [{ ...newDesign("ib", []), name: "No box" }] }));
  assert.ok(typeof r !== "string");
  return r.state;
}

test("an unlinked cabinet is linked to the woofer's box in the speaker, keeping that box's volume", () => {
  const s = unlinked();
  const sealed = s.designs.find((d) => d.kind === "sealed")!;
  const picked = setWayXo(s, 0, { inSpeaker: sealed.id });
  const linked = linkCabinet(picked);
  assert.equal(linked.volume.link, sealed.id);
  const net = volumeFor(viewOf(linked, 0), linked.designs.find((d) => d.id === sealed.id)).net_l;
  assert.ok(Math.abs(net - sealed.vb_l) < 0.5, `net ${net} vs Vb ${sealed.vb_l}`);
});

test("linking is idempotent, and another box in the speaker re-links the cabinet", () => {
  const s = unlinked();
  const [a, b] = s.designs.filter((d) => d.on && d.kind !== "line" && d.kind !== "ib" && d.kind !== "ob");
  const one = linkCabinet(setWayXo(s, 0, { inSpeaker: a!.id }));
  assert.equal(linkCabinet(one), one, "nothing to do: the same object back");
  const two = linkCabinet(setWayXo(one, 0, { inSpeaker: b!.id }));
  assert.equal(two.volume.link, b!.id);
});

test("#1251 T-095: opening Build on one way stores nothing; Build shows the cabinet for the box, and an edit there links it", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /The cabinet is built for the/, "no link (or toast) made just by opening Build");
  const { shownInBuild } = await import("../src/buildCut.ts");
  const { cabinetStep } = await import("../src/cabinet.ts");
  const { canonical, speakerDesign } = await import("../src/speaker.ts");
  const s = cabinetStep({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: "none" } });
  assert.equal(s.volume.link, "none", "one way: nothing links it on its own");
  const d = speakerDesign(canonical(s), canonical(s).speaker.ways[0]?.inSpeaker)!;
  const shown = shownInBuild(s);
  assert.equal(s.volume.link, "none", "the project is left as it was");
  assert.equal(shown.volume.link, d.id);
  assert.ok(Math.abs(volumeFor(shown, d).net_l - d.vb_l) < 0.5, "the cabinet worked out for the box's Vb");
  assert.equal(shownInBuild(shown), shown);
  // A cabinet field edited in Build: the edit starts from what Build shows, so the link is stored then.
  const edited = cabinetStep(canonical({ ...viewOf(shown, 0), volume: { ...shown.volume, wall_mm: 25 } }));
  assert.equal(edited.volume.link, d.id);
});
