import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { loadDatabase } from "../src/load.ts";
import { buildIndex, sensDb } from "../src/bundleData.ts";
import { variantFamilies } from "../src/variants.ts";
import { doubtsXmax } from "../src/plausibility.ts";

const db = loadDatabase();
const index = buildIndex(db, "test");
const byId = new Map(index.drivers.map((d) => [d.id, d]));

test("index carries the similar-drivers fields: family, qes, cutout, depth, doubtful Xmax", () => {
  const families = variantFamilies(db.drivers);
  for (const e of db.drivers) {
    // Files-only tweeters are listed apart (tweeter.test.ts).
    if (e.data.files_only) continue;
    const r = byId.get(e.id)!;
    assert.equal(r.qes, e.data.ts.qes, e.id);
    assert.equal(r.cutout_mm, e.data.physical?.cutout_mm, e.id);
    assert.equal(r.depth_mm, e.data.physical?.depth_mm ?? e.data.physical?.depth_overall_mm, e.id);
    assert.equal(r.xmax_doubtful, doubtsXmax(e.flags.map((f) => f.code)) ? true : undefined, e.id);
    const fam = families.get(e.id);
    assert.equal(r.family, fam?.[0], e.id);
    // The flag mirrors the flags list the app already reads.
    assert.equal(!!r.xmax_doubtful, !!r.flags?.some((c) => c === "xmax-high" || c === "xmax-low"), e.id);
  }
});

test("versions of one driver share a family key, and other drivers don't", () => {
  const withFamily = index.drivers.filter((d) => d.family);
  assert.ok(withFamily.length > 100, `${withFamily.length} drivers in families`);
  const groups = new Map<string, string[]>();
  for (const d of withFamily) (groups.get(d.family!) ?? groups.set(d.family!, []).get(d.family!)!).push(d.id);
  for (const [key, ids] of groups) {
    assert.ok(ids.length >= 2, key);
    assert.ok(ids.includes(key), `family key ${key} is one of its members`);
    assert.equal(new Set(ids.map((id) => id.split("/")[0])).size, 1, `${key}: one brand`);
  }
});

test("the new fields add less than 15 KB gzipped to index.json", () => {
  const strip = index.drivers.map(({ cutout_mm: _c, depth_mm: _d, family: _f, xmax_doubtful: _x, ...rest }) => rest);
  const before = gzipSync(JSON.stringify({ ...index, drivers: strip })).length;
  const after = gzipSync(JSON.stringify(index)).length;
  assert.ok(after - before < 15_000, `+${after - before} bytes gzipped`);
  console.log(`index.json gz ${before} → ${after} (+${after - before})`);
});

// Sensitivity at 2.83 V / 1 m for the tweeter picker (#1084, #1128 6b).
const tw29r = db.drivers.find((e) => e.id === "sb-acoustics/tw29r")!.data;

test("sens_db: a stated 2.83 V figure is used as it is", () => {
  assert.equal(tw29r.traced?.ref, "2.83V/1m");
  assert.equal(sensDb(tw29r), tw29r.traced!.sensitivity_db);
  assert.equal(byId.get("sb-acoustics/tw29r")!.sens_db, 92);
});

test("sens_db: a stated 1 W figure gains 10·log10(8/Z) at 2.83 V", () => {
  const d = { ...tw29r, nominal_ohms: 4, traced: { ...tw29r.traced!, ref: "1W/1m" as const, sensitivity_db: 90 } };
  assert.equal(sensDb(d), 93);
  assert.equal(sensDb({ ...d, nominal_ohms: 8 }), 90);
});

test("sens_db: worked out from T/S when no figure is stated, near the datasheet's", () => {
  const { traced: _t, ...noFigure } = tw29r;
  // SB TW29R: datasheet 92 dB at 2.83 V; Bl 2, Mms 0.44 g, Re 3 Ω.
  const fromBl = sensDb(noFigure)!;
  assert.ok(Math.abs(fromBl - 92) <= 0.5, `${fromBl}`);
  // Without Bl and Mms: from Fs, Vas and Qes (the same η0).
  const { bl: _b, mms_g: _m, ...ts } = noFigure.ts;
  const fromQes = sensDb({ ...noFigure, ts: ts as typeof noFigure.ts })!;
  assert.ok(Math.abs(fromQes - fromBl) <= 0.5, `${fromQes} vs ${fromBl}`);
});

test("sens_db is in the index for every tweeter (and files-only tweeter with a figure), at one decimal, and for nothing else", () => {
  const tweeters = index.drivers.filter((d) => d.type === "tweeter");
  assert.ok(tweeters.length > 20);
  for (const d of tweeters) assert.ok(d.sens_db !== undefined && d.sens_db === Math.round(d.sens_db * 10) / 10, d.id);
  for (const d of index.drivers) if (d.type !== "tweeter") assert.equal(d.sens_db, undefined, d.id);
  const filesOnly = db.drivers.filter((e) => e.data.files_only);
  for (const r of index.filesOnly) assert.equal(r.sens_db, sensDb(filesOnly.find((e) => e.id === r.id)!.data), r.id);
});

test("sens_db adds under 1 KB gzipped to index.json", () => {
  const before = gzipSync(JSON.stringify({ ...index, drivers: index.drivers.map(({ sens_db: _s, ...r }) => r), filesOnly: index.filesOnly.map(({ sens_db: _s, ...r }) => r) })).length;
  const after = gzipSync(JSON.stringify(index)).length;
  assert.ok(after - before < 1000, `+${after - before} bytes gzipped`);
});

test("a tweeter without a size gets its dome's, from the voice coil, to the nearest ⅛ inch (#1254 T-061)", () => {
  const all = [...index.drivers, ...(index.filesOnly ?? [])];
  const row = (id: string) => all.find((d) => d.id === id)!;
  assert.equal(row("sb-acoustics/sb26adc-c000-4").size_in, 1); // 25.4 mm coil
  assert.equal(row("sb-acoustics/tw29r").size_in, 1.125); // 29 mm, like Dayton's DC28F (29 mm, 1⅛″)
  assert.equal(row("sb-acoustics/sb21sdc-c000-4").size_in, 0.75); // 20.4 mm
  // A size the record gives is kept.
  assert.equal(row("dayton-audio/nd28f-6").size_in, 1.125);
  // Every tweeter with a coil now has a size.
  for (const e of db.drivers) if (e.data.type === "tweeter" && e.data.physical?.vc_mm) assert.ok(row(e.id).size_in! > 0, e.id);
});
