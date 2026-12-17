import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, fitFrontForWays } from "../src/cabinet.ts";
import { buildIssues, cabinetIssues } from "../src/checksBuild.ts";
import { historyReducer, initHistory } from "../src/history.ts";
import { driverFromRecord } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { cutoutFromSd, EDGE_MM, frontMinimum, placements } from "../src/placement.ts";
import { sizeForNewDriver } from "../src/quickStart.ts";
import { cabinetPlan } from "../src/sections.ts";
import { addWay, allWays, canonical, setRole, setWayXo, wayCount } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, encodeState, type AppState } from "../src/state.ts";

// Add a way fits the front to the drivers now on it (#1132, A).

const driver = (file: string) => driverFromRecord(`sb-acoustics/${file}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${file}.json`, import.meta.url), "utf8")));
const WOOFER = driver("sb23nrxs45-8");
const MID = driver("sb12nrx25-8");
const TWEETER = driver("sb26adc-c000-4");

/** The session's start: the 8" woofer's sealed, ported and PR boxes, the ported one in the speaker. */
function wooferProject(): AppState {
  const s = setRole(sizeForNewDriver(withDriver(DEFAULT_STATE, WOOFER), null).state, 0, "woofer");
  if (typeof s === "string") throw new Error(s);
  const ported = s.designs.find((d) => d.kind === "vented")!;
  return cabinetStep(setWayXo(s, 0, { inSpeaker: ported.id }));
}

/** Add a way as the app does it: the way, the front fitted, then the cabinet step (useUndoable's normalize). */
function add(s: AppState, role: "mid" | "tweeter", box: "sealed" | "none"): AppState {
  const r = addWay(s, role, newWayFields(s, role === "mid" ? MID : TWEETER, box, 1));
  if (typeof r === "string") throw new Error(r);
  return cabinetStep(fitFrontForWays(r.state));
}

/** Ways whose cutout runs off the front: Build's Front view's rule (SpeakerBuild offBaffleOf), on Layout's default stack. */
function offFront(s0: AppState) {
  const s = canonical(s0);
  const views = allWays(s);
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  const W = s.volume.width_cm;
  const H = s.volume.height_cm;
  return placements(s, sd, { width_cm: W, height_cm: H }).flatMap((p, k) => {
    const v = views[k]!;
    const rad = (v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(sd[k]!)) / 20 + EDGE_MM / 10;
    const n = v.drivers > 1 ? p.spacing_cm / 2 : 0;
    const by = Math.max(rad - (p.y_cm - n), p.y_cm + n + rad - H, rad - p.x_cm, p.x_cm + rad - W);
    return by > 0.05 ? [{ way: k, edge: "bottom", by_cm: Math.round(by * 10) / 10 }] : [];
  });
}

const kinds = (s: AppState) => [...buildIssues(s, offFront(s)), ...cabinetIssues(s)].map((i) => i.kind);

test("#1132: an 8\" woofer, then a 4\" mid in the cabinet, then a tweeter: the front carries them, each way's space at its Vb", () => {
  const one = wooferProject();
  const two = add(one, "mid", "sealed");
  const three = add(two, "tweeter", "none");
  for (const s of [two, three]) {
    const min = frontMinimum(s)!;
    assert.ok(s.volume.height_cm >= min.height_cm - 0.05, `height ${s.volume.height_cm} ≥ ${min.height_cm}`);
    assert.ok(s.volume.width_cm >= min.width_cm - 0.05, `width ${s.volume.width_cm} ≥ ${min.width_cm}`);
    const issues = kinds(s);
    assert.ok(!issues.includes("front_short"), issues.join());
    assert.ok(!issues.includes("cutout_off"), issues.join());
    const plan = cabinetPlan(s)!;
    assert.equal(plan.solved, "depth");
    for (const sp of plan.spaces) assert.ok(Math.abs(sp.net_l - sp.vb_l) < 0.15, `way ${sp.way}: ${sp.net_l} L in a ${sp.vb_l} L box`);
  }
  // The width was enough for the 8": only the height grew, and the depth came down to keep 75.6 L.
  assert.equal(three.volume.width_cm, one.volume.width_cm);
  assert.ok(three.volume.height_cm > one.volume.height_cm);
  // Without the fit (as before #1132): the woofer's cutout ran off the bottom of the 3-way's front.
  const r = addWay(two, "tweeter", newWayFields(two, TWEETER, "none", 1));
  if (typeof r === "string") throw new Error(r);
  const unfitted = cabinetStep({ ...r.state, volume: { ...r.state.volume, height_cm: one.volume.height_cm } });
  assert.ok(kinds(unfitted).includes("cutout_off"));
});

test("#1132: a 2-way whose typed front already carries both drivers: adding the tweeter changes only the worked-out side", () => {
  const r = addWay(DEFAULT_STATE, "mid", newWayFields(DEFAULT_STATE, MID, "sealed", 1));
  if (typeof r === "string") throw new Error(r);
  // The example woofer and the mid in its own box, a 40 × 60 cm front typed, the depth worked out.
  const two = cabinetStep({ ...r.state, volume: { ...r.state.volume, width_cm: 40, height_cm: 60 } });
  assert.equal(cabinetPlan(two)!.solved, "depth");
  // The tweeter: the front still carries all three, so it stays; the depth is worked out as today.
  const t = addWay(two, "tweeter", newWayFields(two, TWEETER, "none", 1));
  if (typeof t === "string") throw new Error(t);
  assert.ok(60 >= frontMinimum(t.state)!.height_cm);
  assert.equal(fitFrontForWays(t.state), t.state, "nothing to fit: the state itself");
  const three = cabinetStep(fitFrontForWays(t.state));
  assert.equal(three.volume.width_cm, 40);
  assert.equal(three.volume.height_cm, 60);
  assert.deepEqual(three, cabinetStep(t.state));
});

test("#1132: one undo after Add a way takes the way and the grown front back together", () => {
  const two = add(wooferProject(), "mid", "sealed");
  let h = initHistory(two);
  const r = addWay(two, "tweeter", newWayFields(two, TWEETER, "none", 1));
  if (typeof r === "string") throw new Error(r);
  h = historyReducer(h, { type: "set", update: () => cabinetStep(fitFrontForWays(r.state)), now: 1000, step: true });
  assert.equal(wayCount(h.present), 3);
  assert.ok(h.present.volume.height_cm > two.volume.height_cm);
  h = historyReducer(h, { type: "undo" });
  assert.equal(wayCount(h.present), 2);
  assert.deepEqual(h.present.volume, two.volume);
});

test("#1132: a project or link from before, its front too small, opens as it was (only Add a way fits the front)", () => {
  const one = wooferProject();
  const r = addWay(one, "mid", newWayFields(one, MID, "sealed", 1));
  if (typeof r === "string") throw new Error(r);
  const r3 = addWay(r.state, "tweeter", newWayFields(r.state, TWEETER, "none", 1));
  if (typeof r3 === "string") throw new Error(r3);
  // Saved before #1132: the 1-way box's front kept, the depth worked out.
  const old = cabinetStep(r3.state);
  assert.ok(old.volume.height_cm < frontMinimum(old)!.height_cm);
  const opened = cabinetStep(decodeState(encodeState(old))!);
  assert.equal(opened.volume.height_cm, old.volume.height_cm);
  assert.equal(opened.volume.width_cm, old.volume.width_cm);
  assert.equal(opened.volume.depth_cm, old.volume.depth_cm);
});

test("#1132: a cabinet whose height is worked out, or a one-way project, isn't touched", () => {
  assert.equal(fitFrontForWays(DEFAULT_STATE), DEFAULT_STATE);
  const two = add(wooferProject(), "mid", "sealed");
  const byHeight = { ...two, speaker: { ...two.speaker, cabinet: { ...two.speaker.cabinet, solve: "height" as const } } };
  const r = addWay(byHeight, "tweeter", newWayFields(byHeight, TWEETER, "none", 1));
  if (typeof r === "string") throw new Error(r);
  assert.equal(fitFrontForWays(r.state), r.state);
});
