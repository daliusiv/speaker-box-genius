import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildDriver, columns, parseAttachments, parseDatasheet, parseProducts, unchanged, valueAfter, type Sheet } from "../src/bishopsound.ts";
import type { Driver } from "../../schema/src/index.ts";

// bishopsound.com as read on 26 Nov 2026 (trimmed): /products.json, the attachments script on a
// product page, and datasheets as `pdftotext -layout` gives them.
const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures/bishopsound", name), "utf8");
const repo = (path: string) => JSON.parse(readFileSync(join(import.meta.dirname, "../../..", path), "utf8")) as Driver;
const sheet = (name: string) => {
  const s = parseDatasheet(fixture(name));
  assert.ok(!("skip" in s), "datasheet read");
  return s as Sheet;
};

test("products.json: only the BSP, BDP and BWP drivers", () => {
  const ps = parseProducts(fixture("products.json"));
  assert.deepEqual(ps.map((p) => p.model).sort(), ["BSP12", "BWP15/4/V2", "BWP18/4"]);
  assert.equal(ps.find((p) => p.model === "BSP12")!.url, "https://www.bishopsound.com/products/bsp12-bass-mid-range-driver");
});

test("attachments: product id → its datasheet, the full technical data sheet first", () => {
  const a = parseAttachments(fixture("product.html"));
  assert.match(a.get(15259287912835)!, /\/BSP12_[^/]*\.pdf\?v=/);
  assert.match(a.get(15496663007619)!, /\/BWP15-4\.pdf\?v=/); // BWP15/4/V2
  assert.equal(parseAttachments("<html>no attachments</html>").size, 0);
});

test("datasheet: three columns read by their first labels", () => {
  const s = sheet("bsp12.txt");
  assert.equal(s.title, "BSP12");
  assert.equal(s.size_in, 12);
  assert.deepEqual(
    [s.nominal_ohms, s.fs, s.qes, s.qms, s.qts, s.vas_l, s.re, s.mms_g, s.bl, s.le_mh, s.sd_cm2, s.xmax_mm, s.pe_w],
    [8, 53.3, 0.887, 16.866, 0.843, 66.33, 5.932, 53.76, 10.971, 1.778, 530.9, 4.5, 300],
  );
  // "Baffle Cutout Diameter" and its "(mm)" sit on the lines around the value.
  assert.equal(s.cutout_mm, 278);
  assert.equal(s.depth_mm, 143);
});

test("datasheet: a MOUNTING heading set further right still finds the mounting column", () => {
  const s = sheet("bsp8.txt");
  assert.equal(s.cutout_mm, 176);
  assert.equal(s.depth_mm, 110);
  assert.equal(s.pe_w, 250);
});

test("the older layout (T/S on the right) is read too, and its Qts mismatch skips it", () => {
  const s = sheet("bwp18-8-old.txt");
  assert.deepEqual([s.fs, s.re, s.qes, s.qms, s.qts, s.nominal_ohms], [35, 5.1, 0.26, 5.2, 0.31, 8]);
  const p = { id: 1, model: "BWP18/8", url: "https://www.bishopsound.com/products/bwp18-8-sub-bass-driver" };
  const r = buildDriver(p, s, "2026-11-26");
  assert.ok("skip" in r);
  assert.match(r.skip, /Qts 0\.31 disagrees/);
  assert.equal(columns("no headings here"), undefined);
});

test("labels: a number after the label, footnote marks and thousands separators allowed", () => {
  assert.equal(valueAfter("Xmax (4) 12 mm", "Xmax"), 12);
  assert.equal(valueAfter("Range 75Hz - 2,500Hz", "Range"), 75);
  assert.equal(valueAfter("Power 1,500 W", "Power"), 1500);
  assert.equal(valueAfter("Fs n/a", "Fs"), undefined);
});

test("the current entries come back unchanged (no new date, no PR)", () => {
  for (const [file, txt, model, url] of [
    ["bsp12", "bsp12.txt", "BSP12", "https://www.bishopsound.com/products/bsp12-bass-mid-range-driver"],
    ["bsp8", "bsp8.txt", "BSP8", "https://www.bishopsound.com/products/bsp8-bass-mid-range-driver"],
    ["bwp18-4", "bwp18-4.txt", "BWP18/4", "https://www.bishopsound.com/products/bwp18-4-sub-bass-driver"],
  ] as const) {
    const old = repo(`drivers/bishopsound/${file}.json`);
    const r = buildDriver({ id: 1, model, url }, sheet(txt), "2026-12-12");
    assert.ok(!("skip" in r));
    // The files on disk predate the mechanical fields (the next import adds them): compare without them.
    const { cutout_mm, depth_mm } = r.driver.physical ?? {};
    const bare = { ...r.driver, physical: { ...(cutout_mm !== undefined ? { cutout_mm } : {}), ...(depth_mm !== undefined ? { depth_mm } : {}) } };
    assert.ok(unchanged(bare, { ...old, physical: { cutout_mm: old.physical?.cutout_mm, depth_mm: old.physical?.depth_mm } }), `${model} unchanged`);
  }
});

test("datasheet: frame, bolt circle, flange, weight, voice coil and basket", () => {
  const p = (model: string) => ({ id: 1, model, url: "https://www.bishopsound.com/products/x" });
  const s8 = sheet("bsp8.txt");
  assert.deepEqual([s8.frame_od_mm, s8.bolt_circle_mm, s8.flange_mm, s8.weight_kg, s8.vc_mm, s8.frame_material], [210, 200, 0.5, 3, 50, "Steel"]);
  const r = buildDriver(p("BSP8"), s8, "2026-12-12");
  assert.ok(!("skip" in r));
  assert.deepEqual(r.driver.physical, { cutout_mm: 176, depth_mm: 110, frame_od_mm: 210, bolt_circle_mm: 200, flange_mm: 0.5, weight_kg: 3, vc_mm: 50, materials: { frame: "stamped" } });
  // The older layout: "Overall Diameter 460 mm (18.11. in)", a slot "8X7 mm" where the cutout should be.
  const old = sheet("bwp18-8-old.txt");
  assert.deepEqual([old.frame_od_mm, old.bolt_circle_mm, old.flange_mm, old.weight_kg, old.vc_mm], [460, 440, 1.5, 19, 125]);
  const fixed = buildDriver(p("BWP18/4"), { ...sheet("bwp18-4.txt"), cutout_mm: old.cutout_mm }, "2026-12-12");
  assert.ok(!("skip" in fixed), "skip" in fixed ? fixed.skip : "");
  assert.equal(fixed.driver.physical?.cutout_mm, undefined, "the slot isn't a cutout");
  assert.equal(fixed.driver.physical?.frame_od_mm, 460);
  assert.match(fixed.driver.notes!, /cutout/);
});

test("a Bl that disagrees with Fs, Mms, Re and Qes is left out, with a note", () => {
  const r = buildDriver({ id: 1, model: "BWP18/4", url: "https://www.bishopsound.com/products/bwp18-4-sub-bass-driver" }, sheet("bwp18-4.txt"), "2026-11-26");
  assert.ok(!("skip" in r));
  assert.equal(r.driver.ts.bl, undefined);
  assert.match(r.driver.notes!, /Published Bl 10\.915 T·m disagrees/);
});

test("a changed value is a change", () => {
  const s = { ...sheet("bsp12.txt"), pe_w: 400 };
  const r = buildDriver({ id: 1, model: "BSP12", url: "https://www.bishopsound.com/products/bsp12-bass-mid-range-driver" }, s, "2026-12-12");
  assert.ok(!("skip" in r));
  assert.equal(unchanged(r.driver, repo("drivers/bishopsound/bsp12.json")), false);
});

test("an Sd too big for the size is skipped (BDP10's sheet gives a 15-inch cone)", () => {
  const s = { ...sheet("bsp12.txt"), sd_cm2: 907.9 };
  const r = buildDriver({ id: 1, model: "BDP10", url: "https://www.bishopsound.com/products/bdp10-bass-mid-range-drive" }, s, "2026-11-26");
  assert.ok("skip" in r);
  assert.match(r.skip, /doesn't fit a 254 mm driver/);
});
