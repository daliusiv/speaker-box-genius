// #1828 (B): a way on its datasheet or measured curve alone shows its group delay only where the
// file has data and where the way plays no more than 40 dB below its own loudest level.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileWayDelay, groupDelayMs } from "../src/systemCurves.ts";

test("a file-only way's group delay: none outside the file's range, none 40 dB or more below its loudest", () => {
  const f = Array.from({ length: 200 }, (_, k) => 10 * 2000 ** (k / 199));
  // A tweeter-like way: 0 dB in band, down 24 dB/oct below 2 kHz, so far down in the bass.
  const h = f.map((x) => {
    const m = 1 / (1 + (2000 / x) ** 4);
    return { re: m, im: 0 };
  });
  const gd = Float64Array.from(f, () => 1);
  const y = fileWayDelay(f, h, gd, 105, 20000);
  f.forEach((x, k) => {
    const db = 20 * Math.log10(h[k]!.re);
    if (x < 105) assert.ok(Number.isNaN(y[k]!), `${x.toFixed(0)} Hz: below the file`);
    else if (db < -40) assert.ok(Number.isNaN(y[k]!), `${x.toFixed(0)} Hz: ${db.toFixed(1)} dB`);
    else assert.equal(y[k], 1, `${x.toFixed(0)} Hz: shown`);
  });
  // Above the file's top too.
  assert.ok(Number.isNaN(fileWayDelay(f, h, gd, 0, 5000)[199]!));
  // The real delay passes through where it is shown.
  const real = groupDelayMs(f, h);
  const k = f.findIndex((x) => x > 3000);
  assert.equal(fileWayDelay(f, h, real, 0, 20000)[k], real[k]);
});
