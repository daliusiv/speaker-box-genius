import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { curvesFromZip } from "../src/zipCurves.ts";

const frd = "1000 90 0\n2000 91 -10\n";
const zma = "1000 6.2 10\n2000 7.1 20\n";

test("a maker's zip: the on-axis FRD and the ZMA, off-axis files left out by name", () => {
  const z = curvesFromZip(
    zipSync({
      "XT25/XT25 30deg.frd": strToU8(frd),
      "XT25/XT25 0deg.frd": strToU8(frd),
      "XT25/XT25.zma": strToU8(zma),
      "__MACOSX/XT25/._XT25.zma": strToU8("junk"),
      "XT25/readme.pdf": strToU8("%PDF"),
    }),
  );
  assert.equal(z.frd?.name, "XT25 0deg.frd");
  assert.equal(z.frd?.text, frd);
  assert.equal(z.zma?.name, "XT25.zma");
  assert.deepEqual(z.others, ["XT25 30deg.frd"]);
});

test("a zip with one FRD and named .txt impedance, or nothing usable", () => {
  const z = curvesFromZip(zipSync({ "a.frd": strToU8(frd), "impedance.txt": strToU8(zma) }));
  assert.equal(z.frd?.name, "a.frd");
  assert.equal(z.zma?.name, "impedance.txt");
  const none = curvesFromZip(zipSync({ "manual.pdf": strToU8("%PDF") }));
  assert.equal(none.frd, null);
  assert.equal(none.zma, null);
});

test("Dayton's @-angle names: the @0 file is on axis, whatever sorts first", () => {
  // Dayton data packs name their curves DRIVER@0.frd … DRIVER@45.frd; a stray off-axis file sorting
  // ahead of it must not be taken as on axis.
  const z = curvesFromZip(zipSync({ "FRD/A-extra@15.frd": strToU8(frd), "FRD/DSA215-8@0.frd": strToU8(frd), "FRD/DSA215-8@30.frd": strToU8(frd), "ZMA/DSA215-8.zma": strToU8(zma) }));
  assert.equal(z.frd?.name, "DSA215-8@0.frd");
  assert.deepEqual(z.others, ["A-extra@15.frd", "DSA215-8@30.frd"]);
});
