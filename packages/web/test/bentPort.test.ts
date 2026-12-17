// #1113: a round port bent once: its legs, the fit check, the cut list, the link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bentLegs, insideOf } from "../src/bentPort.ts";
import { bentOf, buildCutOf } from "../src/buildCut.ts";
import { portIssues } from "../src/checksBuild.ts";
import { decodeState, DEFAULT_STATE, encodeState, type AppState, type VentedDesign } from "../src/state.ts";

// The 5 Dec session's cabinet, inside: 44.8 × 56.9 × 50.9 cm.
const INSIDE = { w: 44.8, h: 56.9, d: 50.9 };

test("legs: a 15 cm port 73.3 cm long fits the session's cabinet bent once with its hole near the top, not from the middle", () => {
  // Hole centre 8.5 cm below the inside top: leg 1 along the depth, leg 2 down the height.
  const l = bentLegs(INSIDE, "back", 15, 73.3, { height: 8.5 })!;
  assert.deepEqual([l.along1, l.along2], ["depth", "height"]);
  assert.ok(Math.abs(l.leg1_cm + l.leg2_cm - 73.3) < 1e-9, "the centre line is the length that tunes");
  assert.ok(l.leg1_cm <= INSIDE.d - 7.5 - 1 && l.leg2_cm <= INSIDE.h - 8.5 - 15 && l.leg2_cm >= 15);
  // From the middle of the height leg 2 has only half of it: doesn't fit.
  assert.equal(bentLegs(INSIDE, "back", 15, 73.3), null);
  // From a side, leg 1 runs across the width.
  assert.equal(bentLegs(INSIDE, "left", 15, 45, { height: 8.5 })!.along1, "width");
  assert.equal(bentLegs(INSIDE, "back", 15, 90, { height: 8.5 }), null);
  assert.deepEqual(insideOf(null, 1), { w: 10, h: 10, d: 10 });
});

const vented = (patch: Partial<VentedDesign>): VentedDesign => ({ ...(DEFAULT_STATE.designs.find((d) => d.kind === "vented") as VentedDesign), vb_l: 110, shape: "round", diameter_cm: 15, flare_cm: 2.5, length_cm: 73.3, ...patch });

test("fit check: no port-fit row once the bent port fits; today's row when it's straight", () => {
  const room = { internalMax_cm: 56.9, folds: false, inside_cm: INSIDE, portWall: "back" as const, bentStart_cm: { height: 8.5 } };
  assert.equal(portIssues({ id: "w1", label: "Subwoofer" }, vented({}), "#f97316", 110, room).filter((i) => i.kind === "port_fit").length, 1);
  assert.deepEqual(portIssues({ id: "w1", label: "Subwoofer" }, vented({ bend: 1 }), "#f97316", 110, room).filter((i) => i.kind === "port_fit"), []);
});

test("cut list: the legs instead of the straight-length warning; the link keeps the bend", () => {
  const d = vented({ bend: 1, vent: { wall: "back", y_cm: 10.3 } });
  const s: AppState = { ...DEFAULT_STATE, designs: [d], volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 48.4, height_cm: 60.5, depth_cm: 54.5, wall_mm: 18, link: d.id } };
  const legs = bentOf(s, d)!;
  assert.ok(legs.bent.leg1 > 0 && Math.abs(legs.bent.leg1 + legs.bent.leg2 - 733) < 1e-6);
  const cut = buildCutOf(s, "box", new Map(), new Map());
  assert.equal(cut.kind, "cut");
  if (cut.kind === "cut") assert.ok(!cut.c.warnings.some((w) => /longer than (any inside dimension|the \d+ mm inside depth)/.test(w)), cut.c.warnings.join(" | "));
  const back = decodeState(encodeState(s))!;
  assert.equal((back.designs[0] as VentedDesign).bend, 1);
  // A slot (or a value other than 1) carries no bend.
  const slot = decodeState(encodeState({ ...s, designs: [{ ...d, shape: "slot" }] }))!;
  assert.equal((slot.designs[0] as VentedDesign).bend, undefined);
});
