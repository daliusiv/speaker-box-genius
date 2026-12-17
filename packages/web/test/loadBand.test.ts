// #1111 step 1: a subwoofer-only speaker's hard-load check looks only at the band a subwoofer is fed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBand, SUB_TOP_HZ } from "../src/systemCurves.ts";

test("load band: 20-200 Hz for subwoofers with no crossover parts, else 20 Hz - 20 kHz", () => {
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }]), [20, SUB_TOP_HZ]);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }, { role: "subwoofer", parts: 0 }]), [20, 200]);
  // A one-way woofer or full-range, a subwoofer with a network, any multi-way speaker: as before.
  assert.deepEqual(loadBand([{ role: "woofer", parts: 0 }]), [20, 20000]);
  assert.deepEqual(loadBand([{ role: "fullrange", parts: 0 }]), [20, 20000]);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 2 }]), [20, 20000]);
  assert.deepEqual(loadBand([{ role: "subwoofer", parts: 0 }, { role: "tweeter", parts: 2 }]), [20, 20000]);
  assert.deepEqual(loadBand([]), [20, 20000]);
});
