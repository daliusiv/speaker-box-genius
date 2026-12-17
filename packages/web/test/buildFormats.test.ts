import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPORT_FORMATS } from "../src/formats/registry.ts";
import { partsCsvFormat, partsCsvText } from "../src/formats/build.ts";
import { GROUPS } from "../src/formats/types.ts";
import { addWay, newWay, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, newDesign, type AppState, type IbDesign } from "../src/state.ts";

const twoWay = () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  return r.state;
};

test("Save & Export lists Build (#1128): workshop pack, cut list, parts list and FreeCAD macro", () => {
  assert.equal(GROUPS.build, "Build");
  const build = EXPORT_FORMATS.filter((f) => f.group === "build");
  assert.deepEqual(
    build.map((f) => [f.label, f.ext, f.icon]),
    [
      ["Workshop pack", "PDF", "print"],
      ["Cut list", "PDF", "print"],
      ["Parts list", ".csv", "download"],
      ["FreeCAD macro", ".FCMacro", "cad"],
    ],
  );
  // The three of Build's cut list run there (App); the parts list writes its file here.
  assert.deepEqual(build.filter((f) => f.app).map((f) => f.id), ["workshop-pack", "cut-list", "freecad"]);
  // A box: Build's export menu is there.
  for (const f of build.filter((x) => x.app)) assert.equal(f.shown!(DEFAULT_STATE), true, f.id);
  // An infinite baffle: Build has its mounting board instead (no Export menu there).
  const ib = { ...(newDesign("ib", []) as IbDesign), id: "ib" };
  const s0: AppState = { ...DEFAULT_STATE, designs: [ib] };
  const onIb: AppState = { ...s0, speaker: { ...s0.speaker, ways: s0.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "ib" } : w)) } };
  for (const f of build.filter((x) => x.app)) assert.equal(f.shown!(onIb), false, f.id);
});

test("the parts list is listed with a passive network, and is System › Parts' CSV", () => {
  const s = twoWay();
  assert.equal(partsCsvFormat.shown!(DEFAULT_STATE), false);
  assert.equal(partsCsvFormat.shown!(s), false, "no parts yet");
  const withParts = setWayXo(s, 1, { network: [{ pos: "series", kind: "C", C: 6.8 }] });
  assert.equal(partsCsvFormat.shown!(withParts), true);
  const r = partsCsvFormat.run({ state: withParts, designs: [], shareUrl: "" }, [], {});
  assert.ok(typeof r !== "string" && "files" in r, String(r));
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0]!.name, "crossover-parts.csv");
  assert.equal(r.files[0]!.data, partsCsvText(withParts));
  assert.match(String(r.files[0]!.data), /^"# Speaker Box Genius parts list · values as typed · 100 W amplifier/);
  assert.match(String(r.files[0]!.data), /\nTweeter,C1,C,In line,1,6\.8 µF,/);
});
