// Regressions from the 29 Nov usability session (#747).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutList, DEFAULT_END_CORRECTION, STANDARD_AIR, ventedFb } from "@sbg/engine";
import { portOf } from "../src/sim.ts";
import { switchPortShape } from "../src/ports.ts";
import { looseToken, matchToken, norm } from "../src/searchMatch.ts";
import type { PortFields } from "../src/state.ts";

const ec = DEFAULT_END_CORRECTION;
const air = STANDARD_AIR;
// The session's box: 140 L, a 15 cm flared round port tuned to 22 Hz; the stored slot is 20 × 5 cm.
const round: PortFields = { shape: "round", diameter_cm: 15, flare_cm: 2.5, slotWidth_cm: 20, slotHeight_cm: 5, length_cm: 70.2, count: 1, targetFb: 22 };
const fbOf = (v: PortFields) => ventedFb(140, portOf(v), v.count, ec, air);
const area = (v: PortFields) => (v.shape === "round" ? (Math.PI * v.diameter_cm ** 2) / 4 : v.slotWidth_cm * v.slotHeight_cm);

test("B1: Round → Slot keeps the port area and the tuning", () => {
  const before = fbOf(round);
  const slot = { ...round, ...switchPortShape(round, "slot", 140, ec, air) };
  assert.equal(slot.shape, "slot");
  assert.ok(Math.abs(area(slot) / area(round) - 1) < 0.02, `area ${area(slot)} vs ${area(round)}`);
  assert.ok(slot.slotWidth_cm >= slot.slotHeight_cm);
  assert.ok(Math.abs(fbOf(slot) - before) < 0.1, `Fb ${fbOf(slot)} vs ${before}`);
});

test("B1: Slot → Round keeps the area and the tuning (the round port's flare included)", () => {
  const slot: PortFields = { ...round, shape: "slot", slotWidth_cm: 30, slotHeight_cm: 6, length_cm: 68.2 };
  const before = fbOf(slot);
  const back = { ...slot, ...switchPortShape(slot, "round", 140, ec, air) };
  assert.equal(back.shape, "round");
  assert.ok(Math.abs(area(back) / area(slot) - 1) < 0.02);
  assert.ok(Math.abs(fbOf(back) - before) < 0.1, `Fb ${fbOf(back)} vs ${before}`);
});

test("B1: a narrow stored slot becomes square rather than taller than wide", () => {
  const p = switchPortShape({ ...round, slotHeight_cm: 30 }, "slot", 140, ec, air);
  assert.ok(p.slotWidth_cm! >= p.slotHeight_cm! - 0.1);
});

test("B3: the cut list never tells a slot port to use a slot port", () => {
  const base = { width: 523, height: 654, depth: 589, wall: 18 };
  // Since #776 one slot longer than the box is deep folds along the walls: no warning at all.
  const slot = cutList({ ...base, ports: { count: 1, length: 682, slot: { width: 300, height: 60 } } });
  assert.equal(slot.fold?.kind, "L");
  assert.doesNotMatch(slot.warnings.join(" "), /slot/i);
  // Two slots still get the advice, and it never says to use a slot port.
  const two = cutList({ ...base, ports: { count: 2, length: 682, slot: { width: 200, height: 60 } } });
  const w = two.warnings.join(" ");
  assert.doesNotMatch(w, /use a slot port/);
  assert.match(w, /run it along the height|longer than any inside dimension/);
  // Round ports: bend it once along the height.
  const tall = cutList({ width: 523, height: 900, depth: 589, wall: 18, ports: { count: 1, length: 682, holeDiameter: 110 } });
  assert.match(tall.warnings.join(" "), /run it along the height/);
});

test("B5: a plain number matches whole numbers only (sizes and model numbers)", () => {
  const row = (brand: string, model: string, size: number) => `${brand} ${model} subwoofer ${size}in`;
  const has = (text: string, q: string) => q.split(/\s+/).map(norm).filter(Boolean).every(matchToken(text));
  assert.ok(has(row("Dayton Audio", "SS15-22", 15), "dayton 15"));
  assert.ok(has(row("Dayton Audio", "DC380-8", 15), "dayton 15"));
  assert.ok(!has(row("Dayton Audio", "DA115-8", 4), "dayton 15"));
  assert.ok(!has(row("Dayton Audio", "CFC150-4", 5.25), "dayton 15"));
  assert.ok(has(row("SB Acoustics", "SB17NRX2C35-8", 6.5), "6.5"));
  assert.ok(!has(row("SB Acoustics", "SB17NRX2C35-8", 6.5), "6"));
  assert.ok(has(row("Dayton Audio", "RSS315HF-4", 12), "rss315hf4"));
});

test("B5: letters in order are the fallback when nothing matches as typed", () => {
  const hay = norm("Dayton Audio UMII15-22 15in");
  assert.ok(!hay.includes("um15"));
  assert.ok(looseToken(hay)("um15"));
  assert.ok(!looseToken(hay)("xum"));
});
