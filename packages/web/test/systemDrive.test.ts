// #791: one drive level on System; one amplifier voltage for every way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { addWay, newWay, viewOf } from "../src/speaker.ts";
import { ampVoltsOf, driverInputOf, simOptionsOf, solveDriver, speakerVoltsOf, switchDrive, systemVoltsOf, wayNetworkOf } from "../src/sim.ts";
import { xmaxBelowHz } from "../src/systemLevel.ts";

const at = (s: AppState) => ({ ...s, drive: "watts" as const, power: 500 });
/** The example woofer with a tweeter whose Re is half the woofer's. */
function twoWay(): AppState {
  const r = addWay(at(DEFAULT_STATE), "tweeter", newWay({ ts: { ...DEFAULT_STATE.ts, re: (DEFAULT_STATE.ts.re ?? 6) / 2, sd_cm2: 7 } }));
  assert.equal(typeof r, "object");
  return (r as { state: AppState }).state;
}
const ownVolts = (v: AppState) => {
  const solved = solveDriver(v);
  return ampVoltsOf(driverInputOf(v, solved), { ...simOptionsOf({ ...v, speaker: { ...v.speaker, viewWay: undefined } } as AppState), network: wayNetworkOf(v) });
};

test("one way: System is at the way's own voltage; no shared voltage", () => {
  const s = at(DEFAULT_STATE);
  assert.equal(speakerVoltsOf(s), null);
  assert.ok(Math.abs(systemVoltsOf(s) - ownVolts(s)) < 1e-9);
  assert.equal(systemVoltsOf({ ...s, drive: "volts", volts: 12.5 }), 12.5);
});

test("several ways: every way hears the lowest way's voltage", () => {
  const s = twoWay();
  const woofer = viewOf(s, 0);
  const tweeter = viewOf(s, 1);
  const v = speakerVoltsOf(tweeter)!;
  assert.ok(Math.abs(v - ownVolts(woofer)) < 1e-9, `${v} vs the woofer's ${ownVolts(woofer)}`);
  // The tweeter's own Re would give another voltage: it isn't used.
  assert.ok(Math.abs(ownVolts(tweeter) - v) > 1, `${ownVolts(tweeter)} vs ${v}`);
  const o = simOptionsOf(tweeter);
  assert.equal(o.convention, "volts");
  assert.ok(Math.abs(o.power - v) < 1e-9);
  // The lowest way keeps converting its own watts.
  assert.equal(simOptionsOf(woofer).convention, undefined);
  assert.ok(Math.abs(systemVoltsOf(s) - v) < 1e-9);
  // Volts mode: everyone gets the volts, as before.
  assert.equal(speakerVoltsOf({ ...tweeter, drive: "volts", volts: 10 }), null);
});

test("W ↔ V on any tab converts with the lowest way", () => {
  const s = twoWay();
  const fromTweeter = switchDrive(viewOf(s, 1), "volts");
  const fromWoofer = switchDrive(viewOf(s, 0), "volts");
  assert.equal(fromTweeter.volts, fromWoofer.volts);
});

test("the reference's notice: where excursion last passes Xmax going down", () => {
  const f = Float64Array.from([10, 20, 40, 57, 80, 200, 3000]);
  assert.equal(xmaxBelowHz(f, Float64Array.from([400, 300, 150, 101, 90, 10, 1])), 57);
  assert.equal(xmaxBelowHz(f, Float64Array.from([90, 80, 70, 60, 50, 10, 1])), null);
  // A peak far up (a tweeter's own resonance above 2 kHz) isn't the bass warning.
  assert.equal(xmaxBelowHz(f, Float64Array.from([90, 80, 70, 60, 50, 10, 150])), null);
});
