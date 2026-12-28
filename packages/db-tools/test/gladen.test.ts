import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dvc, namesByPage, parsePage, rowsOf } from "../src/gladen.ts";
import { importRows } from "../src/site-sheet.ts";

// Product pages as gladen.com serves them (23 Dec 2026, trimmed to the heading and "Technische Daten").
const ZETA10 = readFileSync(new URL("./fixtures/gladen/zeta-10.html", import.meta.url), "utf8");
const GAMMA = readFileSync(new URL("./fixtures/gladen/gamma-200-2-ac.html", import.meta.url), "utf8");

test("subwoofer: one coil's values restated for both coils in series", () => {
  const r = parsePage(ZETA10, "https://www.gladen.com/de/gladen/subwoofer/gladen-zeta/zeta-10/") as Record<string, unknown>;
  assert.ok(!("skip" in r));
  assert.equal(r.model, "ZETA ZS 10");
  assert.equal(r.url, "https://www.gladen.com/de/gladen/subwoofer/gladen-zeta/zeta-10"); // as the entries have it
  assert.equal(r.kind, "subwoofer");
  assert.equal(r.size_in, 10);
  assert.equal(r.coils, 2);
  assert.equal(r.wiring, "series");
  assert.equal(r.impedance, 4); // 2 x 2 Ω
  assert.equal(r.re, 3.8); // 1,9 Ω je Schwingspule × 2
  assert.equal(r.bl, 15.8); // 7,9 T·m × 2
  assert.equal(r.qes, 0.43); // 0,86 / 2
  assert.equal(r.fs, 26.5);
  assert.equal(r.mms_g, 170);
  assert.equal(r.sd_cm2, 312);
  assert.equal(r.vas_l, 29.3);
  assert.equal(r.xmax_mm, 11.5);
  assert.equal(r.cutout_mm, 231);
  assert.equal(r.depth_mm, 147); // "Einbautiefe": the mounting depth
  assert.equal(r.frame_od_mm, 268);
  assert.equal(r.pe_w, 300); // "RMS | max.": 300 | 600 W
  assert.equal(r.vc_mm, 50.8); // 2" (50,8 mm)
  assert.equal(r.cone_material, "Aluminium");
  assert.equal(r.frame_material, "Aluminium-Druckguss, belüftet");
});

const KIT = "https://www.gladen.com/de/gladen/gladen-lautsprecher/gladen-gamma-lautsprecher/gladen-gamma-200-2-ac/";

test("two-way kit: the woofer's values, not the tweeter's", () => {
  const r = parsePage(GAMMA, KIT) as Record<string, unknown>;
  assert.ok(!("skip" in r));
  assert.equal(r.kind, "woofer");
  assert.equal(r.fs, 48.2);
  assert.equal(r.re, 2.56);
  assert.equal(r.bl, 5.07);
  assert.equal(r.sd_cm2, 222);
  assert.equal(r.xmax_mm, 2.4);
  assert.equal(r.impedance, 3);
  assert.equal(r.pe_w, 100); // "100 W RMS / 150 W max", not the tweeter's 60 W
  assert.equal(r.cutout_mm, 178.5); // not the tweeter ring's 44 mm
  assert.equal(r.size_in, 8);
});

test("DVC readings; labels; a page showing another model's values; a page without T/S data", () => {
  // Qes = 2π·Fs·Mms·Re/Bl²: series values stay as published.
  assert.equal(dvc(2, 1.85, 16.62, 0.51, 36, 153.2).note, undefined);
  assert.match(dvc(2, 1.9, 7.9, 0.86, 26.5, 170).note!, /one coil/);
  // GS 08 SLIM gives both coils in series: "3,26 Ω (Spulen in Reihe)".
  const series = parsePage(ZETA10.replace("1,9 Ω je Schwingspule", "3,8 Ω (Spulen in Reihe)"), KIT) as Record<string, unknown>;
  assert.equal(series.re, 3.8);
  // The ENA pages' labels: the symbol in brackets, a line for each power.
  const ena = parsePage(GAMMA.replace("Gleichstromwiderstand Re<", "Gleichstrom-Widerstand (Rdc)<").replace("<dt>Belastbarkeit</dt><dd>100 W RMS / 150 W max</dd>", "<dt>Belastbarkeit max.</dt><dd>150 W</dd><dt>Belastbarkeit RMS</dt><dd>100 W</dd>"), KIT) as Record<string, unknown>;
  assert.equal(ena.re, 2.56);
  assert.equal(ena.pe_w, 100);
  const wrong = GAMMA.replaceAll("GW 200", "GW 165"); // the groups' own headings
  assert.match((parsePage(wrong, KIT) as { skip: string }).skip, /lists the values of/);
  // Not a kit: its article number says whose values these are (review of #1929).
  assert.match((parsePage(ZETA10.replace("GA-ZETA10", "GA-ZETA08"), KIT) as { skip: string }).skip, /ZETA ZS 10: its page lists the values of "GA-ZETA08"/);
  // The values are there but not where they are read: said, as the layout may have changed. A page without any isn't a product's.
  assert.match((parsePage(GAMMA.replace('id="daten"', 'id="x"'), KIT) as { skip: string }).skip, /a layout this importer can't read/);
  assert.match((parsePage("<h1>GAMMA</h1><p>Lautsprecher</p>", KIT) as { skip: string }).skip, /no technical data/);
});

test("a product in the database keeps its name there, found by its page", () => {
  const dir = mkdtempSync(join(tmpdir(), "gladen-"));
  try {
    writeFileSync(join(dir, "zeta-10.json"), JSON.stringify({ model: "ZETA 10", sources: [{ url: "https://www.gladen.com/de/gladen/subwoofer/gladen-zeta/zeta-10" }] }));
    writeFileSync(join(dir, "page.html"), ZETA10);
    const pages = [{ url: "https://www.gladen.com/de/gladen/subwoofer/gladen-zeta/zeta-10/", path: join(dir, "page.html"), pdf: false }];
    assert.deepEqual(rowsOf(pages, namesByPage(dir)).rows.map((r) => r.model), ["ZETA 10"]);
    assert.deepEqual(rowsOf(pages).rows.map((r) => r.model), ["ZETA ZS 10"]);
    // A page whose values can't be read is in the report; a listing page isn't.
    writeFileSync(join(dir, "page.html"), ZETA10.replace('id="daten"', 'id="x"'));
    assert.match(rowsOf(pages).skipped.join(), /can't read/);
    writeFileSync(join(dir, "page.html"), "<h1>ZETA</h1>");
    assert.deepEqual(rowsOf(pages).skipped, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an import that finds no drivers fails, and writes nothing", (t) => {
  const err = t.mock.method(console, "error", () => {});
  const dir = mkdtempSync(join(tmpdir(), "gladen-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "none");
  assert.equal(importRows([], ["--brand", "GLADEN"], { out, slug: "gladen", args: ["--dry-run"], skipped: ["ZETA 10: no T/S parameters on its page"] }), 1);
  assert.match(String(err.mock.calls[0]!.arguments[0]), /no drivers found/);
  assert.equal(err.mock.calls[1]!.arguments[0], "- ZETA 10: no T/S parameters on its page", "there is no report, so the log says why");
  assert.equal(existsSync(out), false, "no folder made");
});
