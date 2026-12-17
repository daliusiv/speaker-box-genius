import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { cellValue, convertRows, fieldOf, findLayout, kindOf, unitOf, withOwnTerms, type Options } from "../src/import-sheet.ts";
import { parseCsv, readSheet } from "../src/sheet.ts";
import { validateDriver } from "../../schema/src/index.ts";

const FIX = join(import.meta.dirname, "fixtures");
const opts = (over: Partial<Options> = {}): Options => ({
  brand: { name: "Example Audio" },
  brandSlug: "example-audio",
  date: "2026-11-05",
  note: "Example Audio T/S data supplied by Example Audio, used with permission.",
  kind: "driver",
  decimalComma: false,
  ...over,
});

test("CSV: delimiter, quotes and decimal commas are detected", () => {
  const s = parseCsv('a;"b; c";d\n1,5;"say ""hi""";3\n');
  assert.deepEqual(s.rows, [["a", "b; c", "d"], ["1,5", 'say "hi"', "3"]]);
  assert.equal(s.decimalComma, true);
  assert.equal(parseCsv("a,b\n1.5,2\n").decimalComma, false);
  assert.equal(parseCsv("a\tb\n1,5\t2,25\n").decimalComma, true);
});

test("headers: common manufacturer names map to fields, units come from brackets", () => {
  assert.equal(fieldOf("Fs (Hz)"), "fs");
  assert.equal(fieldOf("Resonance frequency"), "fs");
  assert.equal(fieldOf("BxL"), "bl");
  assert.equal(fieldOf("Force factor"), "bl");
  assert.equal(fieldOf("Vas [ft³]"), "vas");
  assert.equal(fieldOf("Effective piston area"), "sd");
  assert.equal(fieldOf("Xmax (one way)"), "xmax");
  assert.equal(fieldOf("Xmech"), "xmech");
  assert.equal(fieldOf("AES power"), "pe");
  assert.equal(fieldOf("Program power"), null);
  assert.equal(fieldOf("Vd"), null);
  assert.equal(fieldOf("Part No."), "model");
  assert.equal(fieldOf("Baffle cutout diameter"), "cutout");
  // "displacement" contains "spl": it must not be taken for an SPL column and ignored.
  assert.equal(fieldOf("Displacement (L)"), "displacement");
  assert.equal(fieldOf("SPL (1W/1m)"), null);
  assert.equal(fieldOf("Colour"), undefined);
  assert.equal(unitOf("Vas (ft³)"), "ft³");
  assert.equal(unitOf("Sd cm2"), "cm2");
});

test("cells: units in the cell or the column are converted", () => {
  assert.equal(cellValue("2.12", "vas", 28.3168, false), 60.031616);
  assert.equal(cellValue("84 L", "vas", undefined, false), 84);
  assert.equal(cellValue("2.97 ft³", "vas", undefined, false), 84.100896);
  assert.equal(cellValue("0,43", "qes", undefined, true), 0.43);
  assert.equal(cellValue("1.317,4", "sd", 1, true), 1317.4);
  assert.equal(cellValue("1,317", "sd", 1, false), 1317);
  assert.equal(cellValue("2400", "le", 0.001, false), 2.4);
  assert.equal(cellValue("450", "le", undefined, false), 0.45); // bare µH
  assert.equal(cellValue('6-1/2"', "size", undefined, false), 165.1);
  assert.equal(cellValue("12", "size", undefined, false), 304.8); // bare size is inches
  assert.equal(cellValue("n/a", "xmax", undefined, false), undefined);
  assert.equal(cellValue("", "xmax", undefined, false), undefined);
});

test("semicolon CSV with a title, a units row and mixed product types", () => {
  const sheet = readSheet(join(FIX, "sheet-semicolon.csv"));
  const layout = findLayout(sheet.rows, new Map());
  assert.equal(layout.headerRow, 1); // the blank row is dropped, so the header is the 2nd row
  assert.equal(layout.firstDataRow, 3); // units row skipped
  const r = convertRows(sheet.rows, layout, opts({ decimalComma: sheet.decimalComma }));
  const by = Object.fromEntries(r.map((x) => [x.model, x]));

  const a = by["10EX300"]!;
  assert.equal(a.kind, "driver");
  if (a.kind !== "driver") return;
  assert.deepEqual(validateDriver(a.driver), []);
  assert.equal(a.driver.ts.qes, 0.43);
  assert.equal(a.driver.ts.pe_w, 250); // AES, not program
  assert.equal(a.driver.size_in, 10);
  assert.equal(a.driver.physical?.cutout_mm, 233);
  assert.equal(a.driver.type, "woofer");
  assert.equal(a.driver.sources[0]!.url, "https://example.com/10ex300");
  assert.match(a.driver.sources[0]!.note!, /used with permission/);

  const b = by["15EX800"]!;
  assert.equal(b.kind, "driver");
  if (b.kind === "driver") {
    assert.equal(b.driver.type, "subwoofer");
    assert.equal(b.driver.ts.qes, 0.341); // from Qts and Qms
    assert.match(b.driver.notes!, /Qes 0.341 calculated/);
  }

  assert.equal(by["EX1"]!.kind, "skip"); // compression driver
  assert.equal(by["12EXD"]!.kind, "skip"); // DVC, wiring unknown
  assert.match((by["12EXD"] as { reason: string }).reason, /dual voice coil/);

  const pr = by["10EXPR"]!;
  assert.equal(pr.kind, "passive-radiator");
  if (pr.kind === "passive-radiator") {
    assert.deepEqual(pr.pr.params, { mms_g: 180, sd_cm2: 350, xmax_mm: 15, fs: 20 });
    assert.equal(pr.pr.size_in, 10);
  }
});

test("DVC rows are imported when the wiring is given", () => {
  const sheet = readSheet(join(FIX, "sheet-semicolon.csv"));
  const r = convertRows(sheet.rows, findLayout(sheet.rows, new Map()), opts({ decimalComma: true, dvcWiring: "parallel" }));
  const d = r.find((x) => x.model === "12EXD")!;
  assert.equal(d.kind, "driver");
  if (d.kind !== "driver") return;
  assert.equal(d.driver.voice_coils, 2);
  assert.equal(d.driver.ts_wiring, "parallel");
  assert.equal(d.driver.ts.bl, undefined); // Bl 12 disagrees with the rest, so it's dropped
  assert.match(d.driver.notes!, /Bl 12/);
});

test("xlsx with imperial units, µH and fractional sizes; --type forces the type", () => {
  const sheet = readSheet(join(FIX, "sheet-imperial.xlsx"));
  const layout = findLayout(sheet.rows, new Map());
  const r = convertRows(sheet.rows, layout, opts({ type: "car-audio" }));
  assert.equal(r.length, 2);
  const cx = r[0]!;
  const mid = r[1]!;
  assert.equal(cx.kind, "driver");
  assert.equal(mid.kind, "driver");
  if (cx.kind !== "driver" || mid.kind !== "driver") return;
  assert.deepEqual(validateDriver(cx.driver), []);
  assert.equal(cx.driver.type, "car-audio");
  assert.equal(cx.driver.ts.vas_l, 60.031616);
  assert.equal(cx.driver.ts.sd_cm2, 499.999);
  assert.equal(cx.driver.ts.le_mh, 2.4);
  assert.equal(cx.driver.ts.xmax_mm, 13.97);
  assert.equal(cx.driver.size_in, 12);
  assert.equal(mid.driver.size_in, 6.5);
  assert.equal(mid.driver.ts.le_mh, 0.5);
});

test("xlsx: another worksheet by name, and a clear error for a missing one", () => {
  const notes = readSheet(join(FIX, "sheet-imperial.xlsx"), { sheet: "notes" });
  assert.deepEqual(notes.rows, [["nothing here"]]);
  assert.throws(() => readSheet(join(FIX, "sheet-imperial.xlsx"), { sheet: "Nope" }), /Sheets: Drivers, Notes/);
});

test("--map names an unrecognised column; rows without a link use --url", () => {
  const rows = [
    ["Name", "Resonanz", "Qts", "Qes", "Qms", "Vas", "Re", "Sd"],
    ["W8", "40", "0.4", "0.43", "6", "30", "5.6", "220"],
  ];
  assert.throws(() => findLayout(rows, new Map()), /header row/);
  const maps = new Map([
    ["name", { field: "model" as const }],
    ["resonanz", { field: "fs" as const }],
  ]);
  const r = convertRows(rows, findLayout(rows, maps), opts({ url: "https://example.com/p/{slug}" }));
  assert.equal(r[0]!.kind, "driver");
  if (r[0]!.kind === "driver") assert.equal(r[0]!.driver.sources[0]!.url, "https://example.com/p/w8");
  const noUrl = convertRows(rows, findLayout(rows, maps), opts());
  assert.equal(noUrl[0]!.kind, "skip");
});

test("xlsx: formula strings with xml:space=\"preserve\" are read (B&C's comparison matrix)", async () => {
  const { rowsOfWorksheet } = await import("../src/sheet.ts");
  const xml =
    '<sheetData><row r="1"><c r="A1" t="str"><v>name</v></c><c r="B1" t="str"><v xml:space="preserve"> Fs (Hz)</v></c></row>' +
    '<row r="2"><c r="A2" t="str"><v>10BG76</v></c><c r="B2"><v>48</v></c></row></sheetData>';
  assert.deepEqual(rowsOfWorksheet(xml), [
    ["name", "Fs (Hz)"],
    ["10BG76", "48"],
  ]);
});

test("a missing Fs or Re is calculated from the other values, with a note", () => {
  const rows = [
    ["Model", "URL", "Type", "Size (in)", "Nominal impedance", "Qts", "Qes", "Qms", "Vas (L)", "Cms (mm/N)", "Le (mH)", "BL", "Mms (g)", "Sd (cm2)", "Xmax (mm)"],
    ["CX12", "https://example.com/cx12", "Coax Coaxial", "12", "8", "0.5", "0.54", "6.53", "63.9", "0.16", "0.7", "13.4", "50.3", "530.93", "3.9"],
  ];
  const r = convertRows(rows, findLayout(rows, new Map()), opts());
  assert.equal(r[0]!.kind, "driver");
  if (r[0]!.kind !== "driver") return;
  assert.equal(r[0]!.driver.ts.fs, 56.1);
  assert.equal(r[0]!.driver.ts.re, 5.47);
  assert.match(r[0]!.driver.notes!, /Fs 56.1 Hz calculated/);
  assert.match(r[0]!.driver.notes!, /Re 5.47 Ω calculated/);
});

test("types: hyphenated and prefixed type names are recognised", () => {
  assert.deepEqual(kindOf("LF Mid-Woofer", "driver"), { kind: "lf_woofer", type: "midbass" });
  assert.deepEqual(kindOf("LF Sub-woofer", "driver"), { kind: "lf_woofer", type: "subwoofer" });
  assert.deepEqual(kindOf("LF Woofer", "driver"), { kind: "lf_woofer", type: "woofer" });
  assert.deepEqual(kindOf("LF Midrange", "driver"), { kind: "lf_woofer", type: "midrange" });
  assert.equal(kindOf("HF Compression Driver", "driver").kind, "skip");
});

test("a brand can carry its own terms instead of CC BY-NC-SA", async () => {
  const { validateBrand } = await import("../../schema/src/index.ts");
  assert.deepEqual(validateBrand({ name: "Markaudio", licence: "Not covered by CC BY-NC-SA 4.0." }), []);
  assert.ok(validateBrand({ name: "X", licence: 3 }).length > 0);
});

test("re-importing a brand under its own terms keeps the not-CC line in the note", () => {
  const own = { name: "Beyma", licence: "Not covered by CC BY-NC-SA 4.0." };
  const n = withOwnTerms("From the datasheets.", own);
  assert.match(n, /Not covered by CC BY-NC-SA 4\.0: do not reuse outside Speaker Box Genius without Beyma's permission/);
  assert.equal(withOwnTerms(n, own), n);
  assert.equal(withOwnTerms("From the datasheets.", { name: "SEAS" }), "From the datasheets.");
});

test("mechanical headers: frame, depth split, bolts, weight, voice coil, materials", () => {
  assert.equal(fieldOf("Overall depth (mm)"), "depth_overall");
  assert.equal(fieldOf("Total depth"), "depth_overall");
  assert.equal(fieldOf("Mounting depth"), "depth");
  assert.equal(fieldOf("Depth"), "depth", "a plain depth stays the mounting depth");
  assert.equal(fieldOf("Winding depth"), null);
  assert.equal(fieldOf("Rear cutout diameter"), "cutout_rear");
  assert.equal(fieldOf("Front cutout"), "cutout");
  assert.equal(fieldOf("Overall diameter"), "frame_od");
  assert.equal(fieldOf("Outside diameter (mm)"), "frame_od");
  assert.equal(fieldOf("Nominal diameter"), "size");
  assert.equal(fieldOf("Bolt circle (PCD)"), "bolt_circle");
  assert.equal(fieldOf("Number of bolts"), "bolt_holes");
  assert.equal(fieldOf("Bolt hole diameter"), "bolt_hole");
  assert.equal(fieldOf("Voice coil diameter"), "vc");
  assert.equal(fieldOf("Net weight (kg)"), "weight");
  assert.equal(fieldOf("Weight"), "weight");
  assert.equal(fieldOf("Shipping weight"), null);
  assert.equal(fieldOf("Magnet weight"), null);
  assert.equal(fieldOf("Flange & gasket thickness"), "flange");
  assert.equal(fieldOf("Cone material"), "cone_material");
  assert.equal(fieldOf("Basket material"), "frame_material");
  assert.equal(fieldOf("Vented pole piece"), "vented_pole");
  assert.equal(fieldOf("Magnet height"), "magnet_h");
  assert.equal(fieldOf("Dome diameter"), "dome");
});

test("site-sheet columns: every header is read back as its own field", async () => {
  const { COLUMNS } = await import("../src/site-sheet.ts");
  const names: Record<string, string> = {
    cutout_mm: "cutout", cutout_rear_mm: "cutout_rear", cutout_w_mm: "cutout_w", cutout_h_mm: "cutout_h", depth_mm: "depth", depth_overall_mm: "depth_overall",
    frame_od_mm: "frame_od", frame_w_mm: "frame_w", frame_h_mm: "frame_h", flange_mm: "flange", magnet_od_mm: "magnet_od", magnet_h_mm: "magnet_h",
    bolt_circle_mm: "bolt_circle", bolt_holes: "bolt_holes", bolt_hole_mm: "bolt_hole", dome_mm: "dome", vc_mm: "vc", weight_kg: "weight", vented_pole: "vented_pole",
    cone_material: "cone_material", surround_material: "surround_material", frame_material: "frame_material",
  };
  for (const [key, field] of Object.entries(names)) assert.equal(fieldOf(COLUMNS[key as keyof typeof COLUMNS]), field, key);
});

test("cells: weights in kg, lb, oz and g; lengths in inches", () => {
  assert.equal(cellValue("25 lbs.", "weight", undefined, false), 11.33980925);
  assert.equal(cellValue("8.65Kg", "weight", undefined, false), 8.65);
  assert.equal(cellValue("700 g", "weight", 0.001, false), 0.7);
  assert.equal(cellValue("12.4 in", "frame_od", undefined, false), 314.96);
});

const MECH_HEADER = [
  "Model", "Type", "Fs", "Qts", "Qes", "Qms", "Vas (l)", "Re", "Sd (cm2)", "Nominal diameter (in)", "Cutout (mm)", "Depth (mm)", "Overall depth (mm)",
  "Frame diameter (mm)", "Bolt holes", "Bolt circle (mm)", "Weight (lb)", "Voice coil diameter (mm)", "Magnet height (mm)", "Cone material", "Surround material", "Frame material", "Vented pole", "Shipping weight (kg)",
];
const mechRow = (over: Record<string, string> = {}) => {
  const base: Record<string, string> = {
    Model: "W12", Type: "woofer", Fs: "40", Qts: "0.4", Qes: "0.43", Qms: "6", "Vas (l)": "60", Re: "5.6", "Sd (cm2)": "500", "Nominal diameter (in)": "12",
    "Cutout (mm)": "285", "Depth (mm)": "130", "Overall depth (mm)": "140", "Frame diameter (mm)": "315", "Bolt holes": "8", "Bolt circle (mm)": "297", "Weight (lb)": "10.8",
    "Voice coil diameter (mm)": "75", "Magnet height (mm)": "30", "Cone material": "Glass loaded cellulose", "Surround material": "Triple roll, cloth sealed", "Frame material": "Cast aluminium",
    "Vented pole": "yes", "Shipping weight (kg)": "7",
  };
  return MECH_HEADER.map((h) => ({ ...base, ...over })[h] ?? "");
};

test("mechanical columns land in physical; a plain Depth stays the mounting depth", () => {
  const rows = [MECH_HEADER, mechRow()];
  const layout = findLayout(rows, new Map());
  assert.ok(!layout.unknown.includes("Weight (lb)"));
  const r = convertRows(rows, layout, opts({ url: "https://example.com/p/{slug}" }))[0]!;
  assert.equal(r.kind, "driver");
  if (r.kind !== "driver") return;
  assert.deepEqual(validateDriver(r.driver), []);
  assert.deepEqual(r.driver.physical, {
    cutout_mm: 285,
    depth_mm: 130,
    depth_overall_mm: 140,
    frame_od_mm: 315,
    bolt_circle_mm: 297,
    bolt_holes: 8,
    vc_mm: 75,
    weight_kg: 4.899, // 10.8 lb, not the shipping weight
    magnet_h_mm: 30,
    vented_pole: true,
    materials: { cone: "composite", surround: "cloth", frame: "cast" },
  });
});

test("a mechanical value that contradicts the others is left out, with a note", () => {
  // Frame narrower than the cutout; mounting depth beyond the overall depth.
  const rows = [MECH_HEADER, mechRow({ "Frame diameter (mm)": "250", "Overall depth (mm)": "120", "Magnet height (mm)": "200" })];
  const r = convertRows(rows, findLayout(rows, new Map()), opts({ url: "https://example.com/p/{slug}" }))[0]!;
  assert.equal(r.kind, "driver");
  if (r.kind !== "driver") return;
  assert.deepEqual(validateDriver(r.driver), []);
  const ph = r.driver.physical!;
  assert.equal(ph.cutout_mm, 285);
  assert.equal(ph.depth_mm, 130);
  assert.equal(ph.frame_od_mm, undefined);
  assert.equal(ph.depth_overall_mm, undefined);
  assert.equal(ph.magnet_h_mm, undefined);
  assert.match(r.driver.notes!, /frame diameter 250 mm contradicts/);
  assert.match(r.driver.notes!, /overall depth 120 mm contradicts/);
  assert.match(r.driver.notes!, /magnet height 200 mm contradicts/);
});

test("passive radiators take the mechanical columns too", () => {
  const header = ["Model", "Fs", "Mms (g)", "Sd (cm2)", "Xmax (mm)", "Cutout (mm)", "Overall depth (mm)", "Weight (kg)"];
  const rows = [header, ["PR12", "20", "300", "520", "12", "285", "70", "2.1"]];
  const r = convertRows(rows, findLayout(rows, new Map([["pr12", { field: "model" as const }]]), 0), opts({ kind: "passive-radiator", url: "https://example.com/p/{slug}" }))[0]!;
  assert.equal(r.kind, "passive-radiator", r.kind === "skip" ? r.reason : "");
  if (r.kind !== "passive-radiator") return;
  assert.deepEqual(r.pr.physical, { cutout_mm: 285, depth_overall_mm: 70, weight_kg: 2.1 });
});

test("a website row (Celestion's) goes through the sheet importer with its depth as overall depth", async () => {
  const { readFileSync } = await import("node:fs");
  const { parsePage } = await import("../src/celestion.ts");
  const { toCsv } = await import("../src/site-sheet.ts");
  const row = parsePage(readFileSync(join(import.meta.dirname, "fixtures/celestion/tsq1230.html"), "utf8"), "https://celestion.com/product/tsq1230/");
  assert.ok(!("skip" in row));
  const sheet = parseCsv(toCsv([row as import("../src/site-sheet.ts").SheetRow]));
  const r = convertRows(sheet.rows, findLayout(sheet.rows, new Map()), opts())[0]!;
  assert.equal(r.kind, "driver", r.kind === "skip" ? r.reason : "");
  if (r.kind !== "driver") return;
  assert.deepEqual(validateDriver(r.driver), []);
  assert.deepEqual(r.driver.physical, {
    cutout_mm: 285,
    depth_overall_mm: 140.1,
    frame_od_mm: 315,
    flange_mm: 10.3,
    bolt_circle_mm: 297,
    bolt_holes: 8,
    vc_mm: 75,
    weight_kg: 4.9,
    materials: { cone: "composite", surround: "cloth", frame: "cast" },
  });
});

test("the report says when a re-import drops values fitted to the maker's data files (#1655)", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const root = join(import.meta.dirname, "../../..");
  const dir = mkdtempSync(join(tmpdir(), "sbg-sheet-"));
  try {
    // DC28F-8 carries a fit (drivers/dayton-audio/dc28f-8.json); this sheet states the moving mass itself.
    writeFileSync(join(dir, "d.csv"), "Model,Fs (Hz),Qts,Qms,Qes,Re (ohm),Sd (cm2),Vas (L),Mms (g),BL (Tm),Impedance (ohm)\nDC28F-8,834,0.503,0.81,1.33,5.4,6.6,0.0072,0.314,2.59,8\n");
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "packages/db-tools/src/import-sheet.ts", "--brand", "Dayton Audio", "--file", join(dir, "d.csv"), "--url", "https://example.com/{slug}", "--dry-run", "--report", join(dir, "r.md")],
      { cwd: root, encoding: "utf8" },
    );
    const adjusted = readFileSync(join(dir, "r.md"), "utf8").split("### Adjusted")[1]!.split("###")[0]!;
    assert.match(adjusted, /DC28F-8 .*so the values fitted to the data files are dropped: run fit-tweeters\.ts again\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
