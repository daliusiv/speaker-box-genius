import { test } from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { ZIP_MAX_FILES, curvesFromZip, responsesFromZip, unzipCurveFiles } from "../src/zipCurves.ts";

const frd = "20 80 0\n20000 80 0\n";

test("a ZIP with thousands of response files is refused, not expanded", () => {
  // Each entry is just under the 2 MB per-file limit and compresses to ~2 KB:
  // ~1.9 GB of text from a ~4 MB file without the total cap.
  const big = new Uint8Array(1_900_000).fill(0x20);
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < ZIP_MAX_FILES + 1; i++) entries[`a/${i}.frd`] = big;
  const bomb = zipSync(entries, { level: 9 });
  assert.throws(() => unzipCurveFiles(bomb), /too many or too large/);
  assert.throws(() => curvesFromZip(bomb), /too many or too large/);
  assert.throws(() => responsesFromZip(bomb), /too many or too large/);
});

test("a maker's ZIP still opens", () => {
  const zip = zipSync({ "d/x_0deg.frd": new TextEncoder().encode(frd), "d/x.zma": new TextEncoder().encode(frd) });
  const z = curvesFromZip(zip);
  assert.equal(z.frd?.name, "x_0deg.frd");
  assert.equal(z.zma?.name, "x.zma");
});
