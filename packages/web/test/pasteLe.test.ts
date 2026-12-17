// #1301 item 8 (Dalius, 8 Dec): Paste from datasheet without Le estimated it from database drivers of
// the same size and Re, and says so; it set 0 mH (no coil inductance in the model).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDatasheet } from "@sbg/engine";
import { driverExtras } from "../src/importReport.ts";
import { estimatedLe } from "../src/leEstimate.ts";

const PASTE = "Fs 27 Hz\nQts 0.32\nQes 0.35\nQms 3.9\nVas 62 L\nRe 5.6 ohm\nSd 220 cm2\nXmax 7 mm";

test("a paste without Le gets an estimated Le, listed as estimated", () => {
  const { values } = readDatasheet(PASTE);
  assert.equal(values.le_mh, undefined);
  const x = driverExtras({ le_mh: values.le_mh, xmax_mm: values.xmax_mm }, { leEstimate: estimatedLe(values.sd_cm2, values.re) });
  assert.ok(x.le_mh > 0, `Le ${x.le_mh} mH`);
  const le = x.assumed.find((a) => a.field === "Le");
  assert.equal(le?.value, `≈ ${x.le_mh} mH`);
  assert.match(le?.note ?? "", /estimated/);
});

test("a paste with Le keeps it; without an Sd there is nothing to go by (0 mH, as before)", () => {
  assert.equal(driverExtras({ le_mh: 0.9 }, { leEstimate: 0.5 }).le_mh, 0.9);
  assert.equal(estimatedLe(undefined, 5.6), null);
  assert.equal(driverExtras({}, { leEstimate: estimatedLe(undefined, 5.6) }).le_mh, 0);
});

test("the estimate is within a factor of 2 of known drivers' Le", () => {
  for (const p of ["sb-acoustics/sb23nrxs45-8", "purifi/ptt5-25x04-naa-05", "18-sound/8cx401f"]) {
    const ts = JSON.parse(readFileSync(new URL(`../../../drivers/${p}.json`, import.meta.url), "utf8")).ts;
    const est = estimatedLe(ts.sd_cm2, ts.re)!;
    assert.ok(est / ts.le_mh < 2 && ts.le_mh / est < 2, `${p}: estimated ${est} mH, datasheet ${ts.le_mh} mH`);
  }
});
