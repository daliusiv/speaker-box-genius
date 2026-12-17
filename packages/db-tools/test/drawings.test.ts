import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyAll, applyDrawing } from "../src/drawings.ts";
import { validateDriver } from "../../schema/src/index.ts";
import { REPO_ROOT } from "../src/load.ts";

const base = JSON.parse(readFileSync(join(REPO_ROOT, "docs/examples/drivers/example-audio/ex10-4.json"), "utf8"));
const { physical: _p, ...bare } = base;

test("drawing sizes: added where missing, the entry's own kept, clashing ones left out", () => {
  const entry = { ...bare, physical: { cutout_mm: 232, depth_mm: 135, frame_od_mm: 260 } };
  const { physical, applied } = applyDrawing(entry, { frame_od_mm: 262, flange_mm: 8, magnet_od_mm: 300, magnet_h_mm: 62, bolt_circle_mm: 246, bolt_holes: 8, _note: "x" }, "ex10-4");
  assert.equal(physical.frame_od_mm, 260, "the entry's own frame stays");
  assert.deepEqual(applied.kept, ["frame_od_mm"]);
  assert.equal(physical.magnet_od_mm, undefined, "a magnet wider than the frame is left out");
  assert.deepEqual(applied.dropped, ["magnet_od_mm"]);
  assert.deepEqual(applied.added.sort(), ["bolt_circle_mm", "bolt_holes", "flange_mm", "magnet_h_mm"]);
  assert.deepEqual(validateDriver({ ...entry, physical }), []);
});

test("drawing sizes: applying a values file writes the entry once, then nothing changes", () => {
  const root = mkdtempSync(join(tmpdir(), "drawings-"));
  mkdirSync(join(root, "drivers/example-audio"), { recursive: true });
  mkdirSync(join(root, "packages/db-tools/drawings"), { recursive: true });
  writeFileSync(join(root, "drivers/example-audio/ex10-4.json"), JSON.stringify({ ...bare }, null, 2) + "\n");
  writeFileSync(join(root, "packages/db-tools/drawings/example-audio.json"), JSON.stringify({ source: "Example drawings", drivers: { "ex10-4": { cutout_mm: 232, frame_od_mm: 260, depth_mm: 135, magnet_od_mm: 156, magnet_h_mm: 62 }, missing: { frame_od_mm: 100 } } }));
  const first = applyAll({ write: true, root });
  assert.equal(first.changed.length, 1);
  assert.match(first.report, /1 not in the database/);
  const written = JSON.parse(readFileSync(join(root, "drivers/example-audio/ex10-4.json"), "utf8"));
  assert.equal(written.physical.magnet_od_mm, 156);
  // `physical` goes after `ts`, as in the other entries.
  const keys = Object.keys(written);
  assert.equal(keys.indexOf("physical"), keys.indexOf("ts") + 1);
  assert.deepEqual(validateDriver(written), []);
  assert.deepEqual(applyAll({ write: false, root }).changed, []);
});

test("the database matches the drawing values files", () => {
  assert.deepEqual(applyAll({ write: false }).changed, []);
});

test("re-imports keep sizes the source doesn't list (drawings, the form), and drop one that now disagrees", async () => {
  const { keepExisting } = await import("../src/dayton.ts");
  const fresh = { ...bare, physical: { cutout_mm: 232, depth_mm: 135 } };
  keepExisting(fresh, { physical: { cutout_mm: 230, frame_od_mm: 260, flange_mm: 8, magnet_od_mm: 156, displacement_l: 1.8 } });
  assert.deepEqual(fresh.physical, { cutout_mm: 232, depth_mm: 135, frame_od_mm: 260, flange_mm: 8, magnet_od_mm: 156, displacement_l: 1.8 });
  // A kept frame smaller than the fresh cutout goes.
  const clash = { ...bare, physical: { cutout_mm: 270 } };
  keepExisting(clash, { physical: { frame_od_mm: 260, flange_mm: 8 } });
  assert.deepEqual(clash.physical, { cutout_mm: 270, flange_mm: 8 });
});
