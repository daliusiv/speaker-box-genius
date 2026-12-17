/** Multi-way start (plan-3way-shadow-fixes §2 E): the Add-a-way lists filtered and sorted for the way's job. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { roleFit } from "../src/wayStyle.ts";

test("a mid: 3–5″ under 150 Hz passes; low Fs and some Xmax score higher; no T/S last", () => {
  assert.equal(roleFit("mid", { size_in: 4, fs: 80 })!.ok, true);
  assert.equal(roleFit("mid", { size_in: 6.5, fs: 45 })!.ok, false);
  assert.equal(roleFit("mid", { size_in: 4, fs: 180 })!.ok, false);
  const low = roleFit("mid", { size_in: 4, fs: 60, qts: 0.4, xmax_mm: 3 })!.score;
  const high = roleFit("mid", { size_in: 4, fs: 120, qts: 0.4, xmax_mm: 3 })!.score;
  const noTs = roleFit("mid", { size_in: 4, fs: 60, xmax_mm: 3 })!.score;
  assert.ok(low > high && low > noTs);
});

test("a tweeter: up to 1.25″ passes; low Fs first; any driver (Not sure) has no filter", () => {
  assert.equal(roleFit("tweeter", { size_in: 1 })!.ok, true);
  assert.equal(roleFit("tweeter", { size_in: 1.5 })!.ok, false);
  assert.ok(roleFit("tweeter", { fs: 600, qts: 0.8 })!.score > roleFit("tweeter", { fs: 1500, qts: 0.8 })!.score);
  assert.equal(roleFit("driver", { size_in: 10 }), null);
  // No size in the database: judged by Sd (an 18″ woofer listed as a midrange stays out).
  assert.equal(roleFit("mid", { sd_cm2: 1200, fs: 32 })!.ok, false);
  assert.equal(roleFit("mid", { sd_cm2: 55, fs: 60 })!.ok, true);
});

test("a subwoofer (#1301 item 9): 8″ and up under 50 Hz passes (a 260 Hz 8″ midrange stays out); low Fs and big Vd first", () => {
  assert.equal(roleFit("subwoofer", { size_in: 8, fs: 260, qts: 0.3, sd_cm2: 220, xmax_mm: 3 })!.ok, false);
  assert.equal(roleFit("subwoofer", { size_in: 6.5, fs: 40 })!.ok, false);
  assert.equal(roleFit("subwoofer", { size_in: 12, fs: 25 })!.ok, true);
  assert.equal(roleFit("subwoofer", { sd_cm2: 500, fs: 28 })!.ok, true);
  const deep = roleFit("subwoofer", { size_in: 12, fs: 22, qts: 0.4, sd_cm2: 500, xmax_mm: 15 })!.score;
  const higher = roleFit("subwoofer", { size_in: 12, fs: 40, qts: 0.4, sd_cm2: 500, xmax_mm: 15 })!.score;
  const short = roleFit("subwoofer", { size_in: 12, fs: 22, qts: 0.4, sd_cm2: 500, xmax_mm: 3 })!.score;
  assert.ok(deep > higher && deep > short, `${deep} ${higher} ${short}`);
});

test("a woofer (#1286 item 6, T-018): 5″ and up passes (a 4″ stays out, Show all lists it); low Fs and some Xmax first", () => {
  assert.equal(roleFit("woofer", { size_in: 4 })!.ok, false);
  assert.equal(roleFit("woofer", { size_in: 5 })!.ok, true);
  assert.equal(roleFit("woofer", { size_in: 10 })!.ok, true);
  assert.equal(roleFit("woofer", { sd_cm2: 50 })!.ok, false);
  assert.equal(roleFit("woofer", { sd_cm2: 130 })!.ok, true);
  const low = roleFit("woofer", { size_in: 6.5, fs: 30, qts: 0.4, xmax_mm: 6 })!.score;
  const high = roleFit("woofer", { size_in: 6.5, fs: 60, qts: 0.4, xmax_mm: 6 })!.score;
  const noTs = roleFit("woofer", { size_in: 6.5, fs: 30, xmax_mm: 6 })!.score;
  assert.ok(low > high && low > noTs);
});
