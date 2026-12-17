import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { validateDriver, type Driver } from "../../schema/src/index.ts";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { completeTweeterTs, loadDatabase, REPO_ROOT } from "../src/load.ts";
import { buildIndex } from "../src/bundleData.ts";
import { driverFlags } from "../src/plausibility.ts";

const base = () => ({
  brand: "Example Audio",
  model: "T1",
  type: "tweeter",
  nominal_ohms: 4,
  size_in: 1,
  ts: { fs: 750, re: 3, sd_cm2: 6.6, mms_g: 0.3, bl: 2.6, qts: 0.4 } as Record<string, number>,
  sources: [{ kind: "datasheet", url: "https://example.com/t1.pdf" }],
  status: "community",
});

test("a tweeter may leave out Qms, Qes and Vas when they follow from Mms, Bl and Qts", () => {
  assert.deepEqual(validateDriver(base()), []);
  const d = base() as unknown as Driver;
  assert.deepEqual(completeTweeterTs(d), []);
  assert.deepEqual(d.ts_derived, ["qms", "qes", "vas_l"]);
  // Qes = 2π·Fs·Mms·Re / Bl²; Vas = ρc²·Sd²·Cms with Cms = 1 / ((2π·Fs)²·Mms).
  const qes = (2 * Math.PI * 750 * 0.3e-3 * 3) / 2.6 ** 2;
  assert.ok(Math.abs(d.ts.qes / qes - 1) < 1e-3, `${d.ts.qes}`);
  assert.ok(Math.abs(d.ts.qms / ((0.4 * qes) / (qes - 0.4)) - 1) < 1e-3, `${d.ts.qms}`);
  const cms = 1 / ((2 * Math.PI * 750) ** 2 * 0.3e-3);
  const vas = 1.204 * 343.2 ** 2 * 6.6e-4 ** 2 * cms * 1000;
  assert.ok(Math.abs(d.ts.vas_l / vas - 1) < 1e-3, `${d.ts.vas_l} vs ${vas}`);
});

test("a tweeter with everything given is left alone", () => {
  const d = { ...base(), ts: { fs: 750, re: 3, sd_cm2: 6.6, qms: 1.1, qes: 0.6, vas_l: 0.01 } } as unknown as Driver;
  assert.deepEqual(validateDriver(d), []);
  assert.deepEqual(completeTweeterTs(d), []);
  assert.equal(d.ts_derived, undefined);
});

test("a tweeter that gives too little is told what's missing", () => {
  const d = base();
  d.ts = { fs: 750, re: 3, sd_cm2: 6.6 };
  const errs = validateDriver(d);
  assert.ok(errs.some((e) => e.startsWith("ts.vas_l: required (or give mms_g")), errs.join("\n"));
  assert.ok(errs.some((e) => e.startsWith("ts.qes: required")), errs.join("\n"));
  assert.ok(errs.some((e) => e.startsWith("ts.qms: required")), errs.join("\n"));
  assert.ok(errs.every((e) => !e.startsWith("ts.") || e.endsWith("to list it as files only")), errs.join("\n"));
  // Other drivers still need the full set, and can't use the tweeter-only Cms.
  const w = { ...base(), type: "woofer", ts: { fs: 40, re: 3, sd_cm2: 200, qms: 3, qes: 0.4, vas_l: 30, cms_mm_per_n: 0.5 } };
  assert.ok(validateDriver(w).some((e) => e.includes('unknown field "cms_mm_per_n"')));
  assert.ok(validateDriver({ ...w, ts: { fs: 40, re: 3, sd_cm2: 200, qms: 3, qes: 0.4 } }).includes("ts.vas_l: required"));
});

test("response file links, form and waveguide are checked", () => {
  const ok = { ...base(), form: "ring-radiator", waveguide: true, files: [{ kind: "frd", url: "https://x.com/a.frd", measured_on: "test-box", box_w_cm: 20, box_h_cm: 30, y_cm: 8 }, { kind: "zma", url: "https://x.com/a.zma" }] };
  assert.deepEqual(validateDriver(ok), []);
  const errs = (files: unknown[], extra: object = {}) => validateDriver({ ...base(), ...extra, files });
  assert.deepEqual(errs([{ kind: "frd", url: "https://x.com/a.frd" }, { kind: "zip", url: "https://x.com/a.zip", measured_on: "half-space" }]), []);
  assert.ok(errs([{ kind: "frd", url: "https://x.com/a.frd", measured_on: "wall" }]).some((e) => e.startsWith("files[0].measured_on: must be one of")));
  assert.ok(errs([{ kind: "frd", url: "https://x.com/a.frd", measured_on: "test-box" }]).some((e) => e.includes("needs box_w_cm and box_h_cm")));
  assert.ok(errs([{ kind: "frd", url: "https://x.com/a.frd", measured_on: "half-space", box_w_cm: 20 }]).some((e) => e.includes("only for")));
  assert.ok(errs([{ kind: "zma", url: "https://x.com/a.zma", measured_on: "half-space" }]).includes("files[0].measured_on: only for frd and zip files"));
  assert.ok(errs([{ kind: "wav", url: "ftp://x" }]).length >= 2);
  assert.ok(errs([], { form: "plasma" }).some((e) => e.startsWith("form: must be one of")));
  assert.ok(errs([], { waveguide: "yes" }).includes("waveguide: must be true or false"));
});

test("a 1-inch dome with its surround in Sd isn't flagged; a woofer that size would be", () => {
  const d = { ...base(), ts: { fs: 750, re: 3, sd_cm2: 8, qms: 1, qes: 0.6, vas_l: 0.01 } } as unknown as Driver;
  assert.deepEqual(driverFlags(d), []);
  assert.deepEqual(driverFlags({ ...d, type: "midrange" }).map((f) => f.code), ["size-sd"]);
});

test("the example tweeter loads with its values worked out", () => {
  const db = loadDatabase(join(REPO_ROOT, "docs/examples"));
  const t = db.drivers.find((d) => d.id === "example-audio/ext25-4")!.data;
  assert.deepEqual(t.ts_derived, ["qms", "qes", "vas_l"]);
  assert.ok(t.ts.vas_l > 0.005 && t.ts.vas_l < 0.02);
});

test("files only: a tweeter with no Mms, Cms or Vas but the maker's response file loads, listed apart from simulatable drivers", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbg-tw-"));
  mkdirSync(join(dir, "drivers/example-audio"), { recursive: true });
  mkdirSync(join(dir, "passive-radiators"), { recursive: true });
  writeFileSync(join(dir, "drivers/example-audio/_brand.json"), JSON.stringify({ name: "Example Audio" }));
  const t = { ...base(), ts: { fs: 750, re: 3, sd_cm2: 6.6, qms: 2, qes: 1.2 }, files: [{ kind: "zip", url: "https://x.com/t1.zip" }] };
  assert.deepEqual(validateDriver(t), []);
  writeFileSync(join(dir, "drivers/example-audio/t1.json"), JSON.stringify(t));
  // Without the file link it's an error.
  writeFileSync(join(dir, "drivers/example-audio/t2.json"), JSON.stringify({ ...t, model: "T2", files: undefined }));
  const db = loadDatabase(dir);
  assert.equal(db.errors.length, 1, db.errors.join("\n"));
  assert.match(db.errors[0]!, /t2\.json: ts\.vas_l: required/);
  const e = db.drivers.find((x) => x.id === "example-audio/t1")!;
  assert.equal(e.data.files_only, true);
  const index = buildIndex(db, "x");
  assert.equal(index.drivers.some((r) => r.id === "example-audio/t1"), false);
  assert.deepEqual(index.filesOnly.map((r) => r.id), ["example-audio/t1"]);
});
