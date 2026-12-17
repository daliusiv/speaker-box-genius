// #1119: a cone with a datasheet curve isn't usable to 20 kHz; its top is where it starts to beam (ka = 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultSpliceHz, suggestCrossovers } from "@sbg/engine";
import { usableRanges, type SpeakerResult, type WayResult } from "../src/speakerSim.ts";

type Way = Pick<WayResult, "role" | "fs" | "sd_cm2" | "noDataAboveHz" | "spliceHz">;
const result = (ways: Way[]) => ({ ways }) as unknown as SpeakerResult;
const kaThree = (sd: number) => 3 * defaultSpliceHz(sd);
// A cone on its box model with a datasheet curve spliced above: no end to the data before 20 kHz.
const spliced = (sd: number): Way => ({ role: "woofer", fs: 40, sd_cm2: sd, noDataAboveHz: null, spliceHz: Math.round(defaultSpliceHz(sd)) });
const tweeter: Way = { role: "tweeter", fs: 650, sd_cm2: 6.6, noDataAboveHz: null, spliceHz: 4000 };

test("a 6½\" woofer with a datasheet curve and a 650 Hz tweeter suggest about 2.1 kHz, not 5.7 kHz", () => {
  const ranges = usableRanges(result([spliced(118), tweeter]));
  const [hz] = suggestCrossovers(ranges).map((s) => s.hz);
  assert.ok(hz! >= 1800 && hz! <= 2600, `suggested ${hz}`);
  assert.equal(ranges[1]![0], 1625);
  assert.equal(ranges[1]![1], 20000);
});

test("no cone's top is above its ka = 3 frequency; tweeters still reach 20 kHz", () => {
  for (const sd of [53, 85, 118, 215, 340, 855]) {
    const top = usableRanges(result([spliced(sd)]))[0]?.[1];
    assert.ok(top! <= kaThree(sd) + 1e-9, `Sd ${sd}: ${top}`);
  }
  const measured: Way = { role: "mid", fs: 80, sd_cm2: 85, noDataAboveHz: null, spliceHz: null };
  assert.ok(usableRanges(result([spliced(340), measured]))[1]![1] <= kaThree(85));
  // A measured curve that ends below ka = 3 still ends there.
  assert.equal(usableRanges(result([{ ...measured, noDataAboveHz: 2000 }]))[0]![1], 2000);
});

test("the issue's table: tops and suggestions with a 650 Hz tweeter", () => {
  const rows: [number, number, number][] = [
    [85, 3100, 2300],
    [118, 2700, 2100],
    [215, 2000, 1800],
  ];
  for (const [sd, top, suggested] of rows) {
    const ranges = usableRanges(result([spliced(sd), tweeter]));
    assert.ok(Math.abs(ranges[0]![1] - top) / top < 0.05, `Sd ${sd}: top ${ranges[0]![1]}`);
    const [s] = suggestCrossovers(ranges);
    assert.ok(Math.abs(s!.hz - suggested) / suggested < 0.05, `Sd ${sd}: suggested ${s!.hz}`);
  }
  // 10" and 15": the cone beams below the tweeter's 1625 Hz, so the ranges don't meet (the gap notice).
  for (const sd of [340, 855]) assert.ok(usableRanges(result([spliced(sd), tweeter]))[0]![1] < 1625);
});

test("a way on its box model alone keeps the model's end as its top", () => {
  const modelOnly: Way = { role: "woofer", fs: 40, sd_cm2: 118, noDataAboveHz: 891, spliceHz: 891 };
  assert.equal(usableRanges(result([modelOnly, tweeter]))[0]![1], 891);
  // Even when the splice is set above ka = 3.
  assert.equal(usableRanges(result([{ ...modelOnly, noDataAboveHz: 4000, spliceHz: 4000 }]))[0]![1], 4000);
});
