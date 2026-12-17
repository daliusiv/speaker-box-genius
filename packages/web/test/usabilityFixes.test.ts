// Regressions from the 29 Nov usability re-test (#771, #772, #773, #777).
import { test } from "node:test";
import assert from "node:assert/strict";
import { insideLongest_cm } from "@sbg/engine";
import { cabinetFor } from "../src/cabinet.ts";
import { throatSpeed } from "../src/ports.ts";
import { shapeOf, volumeFor } from "../src/sim.ts";
import { tooSoon, TOAST_GUARD_MS } from "../src/notify.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

/** The default project with its volume calculator not linked to any box (Build never opened). */
const unlinked = (): AppState => ({ ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, link: "none" } });
const ported = (s: AppState) => s.designs.find((d) => d.kind === "vented")!;

test("#771: a flared port's throat runs faster than its mouths by the area ratio", () => {
  // 10 cm throat with 2.5 cm round-overs: 15 cm mouths, 2.25 × the area.
  assert.equal(throatSpeed(10, 10, 2.5), 22.5);
  assert.equal(throatSpeed(17, 15, 0), 17);
});

test("#772: the box in the speaker gets the cabinet Build will size, before Build is opened", () => {
  const s = unlinked();
  const d = ported(s);
  const v = cabinetFor(s, d.id, d.id);
  assert.ok(v, "a cabinet for the box in the speaker");
  // Sized for the box's own volume, like Build's link.
  const net = volumeFor({ ...s, volume: v! }, d).net_l;
  assert.ok(Math.abs(net / d.vb_l - 1) < 0.01, `net ${net} L vs ${d.vb_l} L`);
  // So the port check measures the real inside, not a cube of the volume less a wall.
  assert.ok(insideLongest_cm(shapeOf(v!), v!.wall_mm) > 0);
});

test("#772: a box that isn't in the speaker has no known cabinet; a linked one keeps its own", () => {
  const s = unlinked();
  const d = ported(s);
  const other = s.designs.find((x) => x.id !== d.id)!;
  assert.equal(cabinetFor(s, other.id, d.id), null);
  assert.equal(cabinetFor(s, d.id, undefined), null);
  const linked = { ...s, volume: { ...s.volume, link: other.id } };
  assert.equal(cabinetFor(linked, other.id, d.id), linked.volume);
});

test("#777: a toast's buttons ignore clicks in the first moments after it appears", () => {
  assert.equal(tooSoon(1000, 1000 + TOAST_GUARD_MS - 1), true);
  assert.equal(tooSoon(1000, 1000 + TOAST_GUARD_MS), false);
});

test("#777: search results put the model that matches first; loose letter matches go by how spread out they are", async () => {
  const { matchRank } = await import("../src/searchMatch.ts");
  const um = matchRank("UMII15-22", "Dayton Audio UMII15-22 15", ["um15"]);
  const far = matchRank("6NMB420 (16 Ω)", "18 Sound 6NMB420 (16 Ω) 6.5 woofer midbass 16 ohm 15 years", ["um15"]);
  assert.ok(um < far, `${um} vs ${far}`);
  assert.equal(matchRank("MX15-22", "Dayton Audio MX15-22", ["mx15"]), 0);
  assert.ok(matchRank("RSS390-PR", "Dayton Audio RSS390-PR", ["390"]) < matchRank("DS90-PR", "Dayton Audio DS90-PR 390 cm", ["390"]));
  assert.equal(matchRank("DS90", "Dayton DS90", ["zzz"]), Infinity);
});
