import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { loadDatabase, REPO_ROOT } from "../src/load.ts";

test("the real database is valid", () => {
  const db = loadDatabase();
  assert.deepEqual(db.errors, []);
});

test("records fixed against their own sources stay fixed (#1254 T-018)", () => {
  const db = loadDatabase();
  const rec = (id: string) => db.drivers.find((d) => d.id === id)!.data;
  // PCS115-4: Vas from its published Mms, Fs and Sd (1.77 L), not 625 L.
  assert.equal(rec("dayton-audio/pcs115-4").ts.vas_l, 1.77);
  // Dayton's pages call these extended-range drivers, not woofers (they were offered as subwoofers).
  assert.equal(rec("dayton-audio/ce28n-4").type, "full-range");
  assert.equal(rec("dayton-audio/ce140-30s-8").type, "full-range");
  // A product page's "-speaker" slug isn't part of a model name.
  assert.deepEqual(db.drivers.filter((d) => /[- ]speaker$/i.test(d.data.model)).map((d) => d.id), []);
});

test("the documented examples are valid", () => {
  const db = loadDatabase(join(REPO_ROOT, "docs/examples"));
  assert.deepEqual(db.errors, []);
  assert.deepEqual(db.warnings, []);
  assert.equal(db.drivers.length, 2);
  assert.equal(db.passiveRadiators.length, 1);
  assert.deepEqual(db.drivers.map((d) => d.id).sort(), ["example-audio/ex10-4", "example-audio/ext25-4"]);
  assert.equal(db.brands.get("example-audio")?.name, "Example Audio");
});

test("bad entries are reported with useful messages", () => {
  const db = loadDatabase(join(import.meta.dirname, "fixtures/bad"));
  const all = db.errors.join("\n");
  const expect = (re: RegExp) => assert.match(all, re);

  expect(/Bad_Brand: folder name must be a lowercase slug/);
  expect(/Bad_Brand: missing _brand.json/);
  expect(/x\.json: model: required/);
  expect(/x\.json: sources: at least one source is required/);
  expect(/u8\.json: sources\[0\]: a datasheet source needs a url/);
  assert.equal(db.drivers.length, 0);
});

test("a displacement equal to Vd is caught", () => {
  const db = loadDatabase(join(import.meta.dirname, "fixtures/bad"));
  assert.ok(db.errors.some((e) => e.includes("vd.json") && e.includes("equals Vd")), db.errors.join("\n"));
});

test("unit mix-ups fail the consistency check", () => {
  const db = loadDatabase(join(import.meta.dirname, "fixtures/bad"));
  assert.ok(
    db.errors.some((e) => e.includes("t12.json") && e.includes("imply Mms")),
    "Vas entered in ft³ should be flagged",
  );
});

test("dual voice coil fields are checked", async () => {
  const { validateDriver } = await import("../../schema/src/index.ts");
  const base = JSON.parse(
    (await import("node:fs")).readFileSync(join(REPO_ROOT, "drivers/dayton-audio/mx12-22.json"), "utf8"),
  );
  assert.deepEqual(validateDriver(base), []);
  assert.match(validateDriver({ ...base, ts_wiring: undefined }).join("\n"), /ts_wiring: must be one of series, parallel/);
  assert.match(validateDriver({ ...base, voice_coils: 3 }).join("\n"), /voice_coils: must be 1 or 2/);
  const { voice_coils: _, ...single } = base;
  assert.match(validateDriver(single).join("\n"), /ts_wiring: only for dual voice coil drivers/);
});

test("L2 and R2 go together", async () => {
  const { validateDriver } = await import("../../schema/src/index.ts");
  const base = JSON.parse(
    (await import("node:fs")).readFileSync(join(REPO_ROOT, "drivers/dayton-audio/rss315hf-4.json"), "utf8"),
  );
  assert.deepEqual(validateDriver({ ...base, ts: { ...base.ts, l2_mh: 0.88, r2_ohm: 4.8 } }), []);
  assert.match(validateDriver({ ...base, ts: { ...base.ts, l2_mh: 0.88 } }).join("\n"), /l2_mh and r2_ohm go together/);
});

test("mechanical fields are checked against each other", async () => {
  const { validateDriver, validatePassiveRadiator } = await import("../../schema/src/index.ts");
  const fs = await import("node:fs");
  const base = JSON.parse(fs.readFileSync(join(REPO_ROOT, "docs/examples/drivers/example-audio/ex10-4.json"), "utf8"));
  const withPhys = (p: Record<string, unknown>) => validateDriver({ ...base, physical: { ...base.physical, ...p } }).join("\n");
  assert.deepEqual(validateDriver(base), []);
  assert.match(withPhys({ frame_w_mm: 260 }), /frame_w_mm and frame_h_mm go together/);
  assert.match(withPhys({ frame_w_mm: 260, frame_h_mm: 260 }), /frame_od_mm .* not both/);
  assert.match(withPhys({ cutout_w_mm: 100 }), /cutout_w_mm and cutout_h_mm go together/);
  assert.match(withPhys({ cutout_mm: 270 }), /cutout_mm: 270 mm must be smaller than the frame \(260 mm across\)/);
  assert.match(withPhys({ bolt_circle_mm: 230 }), /cutout_mm: 232 mm must be smaller than the bolt circle/);
  assert.match(withPhys({ magnet_od_mm: 280 }), /magnet_od_mm: 280 mm can't be larger than the frame/);
  assert.match(withPhys({ magnet_h_mm: 140 }), /magnet_h_mm: 140 mm must be smaller than the mounting depth/);
  assert.match(withPhys({ depth_overall_mm: 120 }), /depth_mm: 135 mm can't be larger than the overall depth/);
  assert.match(withPhys({ bolt_holes: 7.5 }), /bolt_holes: must be a whole number/);
  assert.match(withPhys({ vented_pole: "yes" }), /vented_pole: must be true or false/);
  assert.match(withPhys({ materials: { cone: "wood" } }), /materials\.cone: must be one of paper/);
  assert.match(withPhys({ materials: { dust_cap: "paper" } }), /unknown field "dust_cap"/);
  assert.equal(withPhys({ flange_mm: 4 }), "");
  assert.match(withPhys({ weight_kg: 4200 }), /weight_kg: 4200 is outside the plausible range/);
  assert.match(withPhys({ frame_mm: 260 }), /unknown field "frame_mm"/);
  // A square tweeter faceplate: bolts in the corners sit outside the plate's width but inside its diagonal.
  const { physical: _p, ...noPhys } = base;
  assert.deepEqual(validateDriver({ ...noPhys, physical: { frame_w_mm: 104, frame_h_mm: 104, cutout_mm: 75, bolt_circle_mm: 120, dome_mm: 25 } }), []);
  // Passive radiators take the same fields.
  const pr = JSON.parse(fs.readFileSync(join(REPO_ROOT, "docs/examples/passive-radiators/example-audio/ex10-pr.json"), "utf8"));
  assert.deepEqual(validatePassiveRadiator({ ...pr, physical: { cutout_mm: 232, frame_od_mm: 260, flange_mm: 8 } }), []);
  assert.match(validatePassiveRadiator({ ...pr, physical: { cutout_mm: 270, frame_od_mm: 260 } }).join("\n"), /must be smaller than the frame/);
});

test("names and notes are capped and one-line (#1260 B14)", async () => {
  const { validateDriver, validatePassiveRadiator, validateBrand, NAME_MAX, NOTE_MAX } = await import("../../schema/src/index.ts");
  const fs = await import("node:fs");
  const base = JSON.parse(fs.readFileSync(join(REPO_ROOT, "docs/examples/drivers/example-audio/ex10-4.json"), "utf8"));
  const errs = (d: Record<string, unknown>) => validateDriver({ ...base, ...d }).join("\n");
  assert.equal(errs({ model: "M".repeat(NAME_MAX), notes: "n".repeat(NOTE_MAX) }), "");
  assert.match(errs({ brand: "B".repeat(NAME_MAX + 1) }), /brand: at most 80 characters \(has 81\)/);
  assert.match(errs({ model: "M".repeat(NAME_MAX + 1) }), /model: at most 80 characters/);
  assert.match(errs({ notes: "n".repeat(NOTE_MAX + 1) }), /notes: at most 500 characters/);
  assert.match(errs({ plausibility_note: "n".repeat(NOTE_MAX + 1) }), /plausibility_note: at most 500/);
  assert.match(errs({ sources: [{ ...base.sources[0], note: "n".repeat(NOTE_MAX + 1) }] }), /sources\[0\]\.note: at most 500/);
  assert.match(errs({ files: [{ kind: "frd", url: "https://example.com/a.frd", note: "n".repeat(NOTE_MAX + 1) }] }), /files\[0\]\.note: at most 500/);
  // Control characters anywhere: a line break in a model name, a tab in a note, an escape in a URL.
  assert.match(errs({ model: "EX10\n4" }), /model: must not contain line breaks/);
  assert.match(errs({ notes: "a\tb" }), /notes: must not contain line breaks/);
  assert.match(errs({ sources: [{ ...base.sources[0], url: "https://example.com/\u001b" }] }), /sources\[0\]\.url: must not contain/);
  const pr = JSON.parse(fs.readFileSync(join(REPO_ROOT, "docs/examples/passive-radiators/example-audio/ex10-pr.json"), "utf8"));
  assert.match(validatePassiveRadiator({ ...pr, model: "P".repeat(NAME_MAX + 1) }).join("\n"), /model: at most 80/);
  assert.match(validateBrand({ name: "N".repeat(NAME_MAX + 1) }).join("\n"), /name: at most 80/);
});
