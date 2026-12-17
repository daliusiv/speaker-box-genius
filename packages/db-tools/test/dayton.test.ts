import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  firstNumber,
  parseCategory,
  parsePager,
  parseCm2,
  parseInches,
  titleInches,
  parseLitres,
  parseMm,
  parseProduct,
  dropImplausible,
  fixPhysical,
  keepExisting,
  driverType,
  reconcile,
  slugOf,
} from "../src/dayton.ts";
import { tweeterForm } from "../src/dayton.ts";
import { validateDriver, type Driver } from "../../schema/src/index.ts";

const fx = (f: string) => readFileSync(join(import.meta.dirname, "fixtures/dayton", f), "utf8");
const URL = "https://www.daytonaudio.com/product/121/rss315hf-4-12-reference-hf-subwoofer-4-ohm";

test("unit parsing", () => {
  assert.equal(firstNumber("1,317.4 cm³"), 1317.4);
  assert.equal(parseInches('12"'), 12);
  assert.equal(parseInches('6-1/2"'), 6.5);
  assert.equal(parseInches('5-1/4"'), 5.25);
  assert.equal(parseInches('3/4"'), 0.75);
  // Decimals weren't read before: "6.5\"" came out as 6.
  assert.equal(parseInches('6.5"'), 6.5);
  assert.equal(parseInches('3.50"'), 3.5);
  assert.equal(parseMm("282 mm"), 282);
  assert.equal(parseMm('11.1"'), 281.9);
  assert.equal(parseLitres("84.1 liters"), 84.1);
  assert.equal(parseLitres("2.97 ft³"), 84.1);
  assert.equal(parseCm2("514.7 cm²"), 514.7);
  assert.equal(parseCm2("35630 mm²"), 356.3);
  assert.equal(slugOf("RSS315HF-4"), "rss315hf-4");
  assert.equal(slugOf("ODEUM 18F"), "odeum-18f");
});

test("category page: product links", () => {
  const links = parseCategory(fx("category-121.html"));
  assert.equal(links.length, 20);
  assert.ok(new Set(links).has("https://www.daytonaudio.com/product/1792/mx12-22-12-max-x-high-excursion-dvc-subwoofer-2-ohms-per-coil"));
});

test("product page: RSS315HF-4, with its wrong Bl dropped", () => {
  const p = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03");
  assert.equal(p.kind, "driver");
  const d = p.driver!;
  assert.deepEqual(validateDriver(d), []);
  assert.equal(d.model, "RSS315HF-4");
  assert.equal(d.type, "subwoofer");
  assert.equal(d.nominal_ohms, 4);
  assert.equal(d.size_in, 12);
  assert.deepEqual(
    { fs: d.ts.fs, qms: d.ts.qms, qes: d.ts.qes, vas: d.ts.vas_l, re: d.ts.re, sd: d.ts.sd_cm2, mms: d.ts.mms_g, xmax: d.ts.xmax_mm, pe: d.ts.pe_w, le: d.ts.le_mh },
    { fs: 24.2, qms: 2.83, qes: 0.45, vas: 84.1, re: 3.1, sd: 514.7, mms: 188, xmax: 14.3, pe: 400, le: 0.96 },
  );
  // The product page says "1 Tm" (the spec sheet says 13.99): dropped, with a note.
  assert.equal(d.ts.bl, undefined);
  assert.match(d.notes ?? "", /Bl 1 T·m disagrees/);
  // "Overall Depth" is the front-most point to the back, not the mounting depth (the page has none).
  assert.deepEqual(d.physical, {
    cutout_mm: 282,
    depth_overall_mm: 146,
    frame_od_mm: 314,
    vc_mm: 64,
    weight_kg: 11.34, // "Weight 25 lbs." (not the 150 oz "Magnet Weight")
    bolt_holes: 8,
    materials: { cone: "aluminium", surround: "rubber", frame: "stamped" },
  });
  assert.equal(d.sources[0]!.url, URL);
  assert.match(d.sources[1]!.url!, /295-464-dayton-audio-rss315hf-4-specifications/);
  assert.equal(d.voice_coils, undefined);
});

const row = (k: string, v: string) => `<tr><td>${k}</td><td>${v}</td></tr>`;
const page = (title: string, rows: [string, string][], extra = "") =>
  `<h1>${title}</h1>${extra}<table>${rows.map(([k, v]) => row(k, v)).join("")}</table>`;
const MX12: [string, string][] = [
  ["Model Number", "MX12-22"],
  ["Speaker Type", "Subwoofer"],
  ["Nominal Diameter", '12"'],
  ["Impedance", "4 ohms (2 ohms per coil)"],
  ["DC Resistance (Re)", "3.95 ohms"],
  ["Resonant Frequency (Fs)", "28.8 Hz"],
  ["Mechanical Q (Qms)", "3.25"],
  ["Electromagnetic Q (Qes)", "0.39"],
  ["Total Q (Qts)", "0.35"],
  ["Diaphragm Mass Inc. Airload (Mms)", "252g"],
  ["BL Product (BL)", "21.5 Tm"],
  ["Surface Area Of Cone (Sd)", "514.7 cm²"],
  ["Compliance Equivalent Volume (Vas)", "1.61 ft³"],
  ["Maximum Linear Excursion (Xmax)", "15.5 mm"],
];

test("dual voice coil: stated wiring wins, nominal is for that wiring", () => {
  const p = parseProduct(
    page("MX12-22 12&quot; Max-X DVC Subwoofer 2 Ohms Per Coil", MX12, "<p>Note: All specifications measured with the voice coils wired in series for a 4 ohm load.</p>"),
    URL,
    "2026-11-03",
  );
  assert.equal(p.kind, "driver");
  assert.equal(p.driver!.voice_coils, 2);
  assert.equal(p.driver!.ts_wiring, "series");
  assert.equal(p.driver!.nominal_ohms, 4);
  assert.equal(p.driver!.ts.vas_l, 45.6);
  assert.equal(p.driver!.notes, undefined);
});

test("dual voice coil: wiring inferred from Re when not stated", () => {
  const rows = MX12.map(([k, v]): [string, string] => (k === "Impedance" ? [k, "8+8 ohms"] : [k, v]));
  const p = parseProduct(page("SD315A-88 12&quot; DVC Subwoofer", rows), URL, "2026-11-03");
  assert.equal(p.driver!.ts_wiring, "parallel"); // Re 3.95 with 8 Ω coils
  assert.equal(p.driver!.nominal_ohms, 4);
  assert.match(p.driver!.notes!, /inferred from Re/);
});

test("drivers missing parameters are skipped", () => {
  assert.equal(parseProduct(page("x", [["Model Number", "ND25FA-4"], ["Speaker Type", "Tweeter"]]), URL, "d").kind, "skip");
  const p = parseProduct(page("x", MX12.filter(([k]) => !k.includes("Qms"))), URL, "d");
  assert.equal(p.kind, "skip");
  assert.match(p.reason!, /missing qms/);
});

test("reconcile: wrong Vas is recalculated from Cms when Mms and Cms agree", () => {
  // RSS315HF-4 values with Vas typed as 48 L instead of 84.1 L.
  const ts = { fs: 24.2, qms: 2.83, qes: 0.45, vas_l: 48, re: 3.1, sd_cm2: 514.7, mms_g: 188 };
  const notes: string[] = [];
  assert.equal(reconcile(ts, 0.23, notes), true);
  assert.ok(Math.abs(ts.vas_l - 84) < 3, String(ts.vas_l));
  assert.match(notes[0]!, /Vas recalculated/);
});

test("reconcile: drops a lone bad Mms; nothing to compare means no change", () => {
  const ts = { fs: 24.2, qms: 2.83, qes: 0.45, vas_l: 84.1, re: 3.1, sd_cm2: 51.47 }; // Sd typed 10× small, no Mms/Bl
  assert.equal(reconcile(ts, undefined, []), true); // nothing to compare against: passes as published
  const ts2 = { fs: 24.2, qms: 2.83, qes: 0.45, vas_l: 84.1, re: 3.1, sd_cm2: 514.7, mms_g: 50 };
  const notes: string[] = [];
  assert.equal(reconcile(ts2, undefined, notes), true);
  assert.equal(ts2.mms_g, undefined);
});

test("model number: title and address win over a wrong details-table entry", () => {
  const rows = MX12.map(([k, v]): [string, string] => (k === "Model Number" ? [k, "E180HE-44"] : [k, v]));
  const p = parseProduct(page("E150HE-44 5-1/2&quot; DVC Subwoofer", rows), "https://www.daytonaudio.com/product/1911/e150he-44-5-1-2-dvc", "d");
  assert.equal(p.model, "E150HE-44");
  assert.match(p.driver!.notes!, /Model Number field says E180HE-44/);
  // A multi-word model whose first title word differs is left alone.
  const q = parseProduct(page("PRO Neo-8 woofer", MX12.map(([k, v]): [string, string] => (k === "Model Number" ? [k, "PRO Neo-8"] : [k, v]))), "https://www.daytonaudio.com/product/1/pro-neo-8-woofer", "d");
  assert.equal(q.model, "PRO Neo-8");
});

test("dual voice coil from Dayton's -88 suffix and a single impedance figure", () => {
  const rows = MX12.map(([k, v]): [string, string] => (k === "Impedance" ? [k, "4 ohms"] : k === "Model Number" ? [k, "SD270A-88"] : [k, v]));
  const p = parseProduct(page("SD270A-88 10&quot; DVC Subwoofer 4 Ohm", rows), URL, "d");
  assert.equal(p.kind, "driver");
  assert.equal(p.driver!.ts_wiring, "parallel");
  assert.equal(p.driver!.nominal_ohms, 4);
  assert.match(p.driver!.notes!, /inferred from the 4 Ω impedance with 8 Ω coils/);
});

test("implausible optional values are dropped or read as inches", () => {
  const ts = { fs: 50, qms: 3, qes: 0.5, vas_l: 10, re: 6, sd_cm2: 50, le_mh: -0.55, qts: 79 };
  const physical = { cutout_mm: 3.77, depth_mm: 1389.4 };
  const notes: string[] = [];
  dropImplausible(ts, physical, notes);
  assert.equal(ts.le_mh, undefined);
  assert.equal(ts.qts, undefined);
  assert.deepEqual(physical, { cutout_mm: 95.8 });
  assert.equal(notes.length, 4);
});

test("Mounting Depth and Overall Depth are different fields", () => {
  const rows: [string, string][] = [...MX12, ["Mounting Depth", '5.5"'], ["Overall Depth", '6.5"'], ["Overall Outside Diameter", '12.4"'], ["Baffle Cutout Diameter", "282 mm"]];
  const p = parseProduct(page("MX12-22 12&quot; Max-X DVC Subwoofer", rows), URL, "2026-11-03");
  assert.equal(p.kind, "driver");
  assert.equal(p.driver!.physical?.depth_mm, 139.7);
  assert.equal(p.driver!.physical?.depth_overall_mm, 165.1);
  assert.equal(p.driver!.physical?.frame_od_mm, 315);
  assert.deepEqual(validateDriver(p.driver!), []);
});

test("new size values that contradict each other are dropped with a note", () => {
  // A cutout wider than the frame, a magnet taller than the driver is deep, a mounting depth beyond the overall depth.
  const physical: NonNullable<Parameters<typeof fixPhysical>[0]> = {
    cutout_mm: 282, frame_od_mm: 270, magnet_h_mm: 200, depth_mm: 100, depth_overall_mm: 90, weight_kg: 0.0001, bolt_holes: 2.5, flange_mm: 7,
  };
  const notes: string[] = [];
  fixPhysical(physical, notes, 12);
  // The established cutout and depth stay; the newer values they clash with go.
  assert.deepEqual(physical, { cutout_mm: 282, depth_mm: 100, flange_mm: 7 });
  assert.match(notes.join(" "), /magnet height 200 mm contradicts/);
  assert.match(notes.join(" "), /frame diameter 270 mm contradicts/);
  assert.match(notes.join(" "), /overall depth 90 mm contradicts/);
  assert.match(notes.join(" "), /weight 0.0001 is implausible/);
  assert.match(notes.join(" "), /bolt holes 2.5 is implausible/);
  assert.deepEqual(validateDriver({ brand: "x", model: "x", type: "woofer", nominal_ohms: 4, ts: { fs: 40, qms: 3, qes: 0.4, vas_l: 50, re: 3.2, sd_cm2: 500 }, physical, sources: [{ kind: "community" }], status: "community" }), []);
  // Unit-less inches in the new fields, and a pair that needs both halves.
  const p2 = { frame_od_mm: 12.4, vc_mm: 2.5, cutout_w_mm: 100 };
  const n2: string[] = [];
  fixPhysical(p2, n2);
  assert.deepEqual(p2, { frame_od_mm: 315, vc_mm: 63.5 });
  assert.match(n2.join(" "), /frame diameter 12.4 has no unit; read as inches/);
});

test("category paging follows the category's own address", () => {
  const html = '<a href="/category/123/full-range-drivers?pagenum=1">1</a><a href="/category/123/full-range-drivers?pagenum=3">3</a>';
  assert.deepEqual(parsePager(html, 123), { path: "/category/123/full-range-drivers", last: 3 });
  assert.equal(parsePager("<p>no pages</p>", 123), undefined);
});

test("Vas of 0 is calculated from Cms; a -55 model without DVC in its title stays single-coil", () => {
  const rows = MX12.map(([k, v]): [string, string] =>
    k === "Compliance Equivalent Volume (Vas)" ? [k, "0 liters"] : k === "Model Number" ? [k, "RC180-55"] : k === "Impedance" ? [k, "4 ohms"] : [k, v],
  );
  rows.push(["Mechanical Compliance of Suspension (Cms)", "0.12 mm/N"]);
  const p = parseProduct(page("RC180-55 2 x 7&quot; Res-Core Neodymium Woofer 4 Ohm", rows), URL, "d");
  assert.equal(p.kind, "driver");
  assert.ok(Math.abs(p.driver!.ts.vas_l - 45.6) < 1.5, String(p.driver!.ts.vas_l));
  assert.equal(p.driver!.voice_coils, undefined);
  assert.equal(p.driver!.nominal_ohms, 4);
});

test("a cutout that can't fit the driver is dropped", () => {
  const physical = { cutout_mm: 200, depth_mm: 179 };
  const notes: string[] = [];
  fixPhysical(physical, notes, 12);
  assert.deepEqual(physical, { depth_mm: 179 });
  assert.match(notes[0]!, /can't fit a 12" driver/);
  const ok = { cutout_mm: 285 };
  fixPhysical(ok, [], 12);
  assert.equal(ok.cutout_mm, 285);
  const small = { cutout_mm: 85 }; // a 3" full-range driver's frame is wider than 3"
  fixPhysical(small, [], 3);
  assert.equal(small.cutout_mm, 85);
});

test("re-import keeps displacement, submissions and verified status, drops dealer sources", () => {
  const fresh = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!;
  keepExisting(fresh, {
    status: "verified",
    plausibility_note: "Checked.",
    physical: { displacement_l: 2.4 },
    sources: [
      { kind: "datasheet" as const, url: "https://www.soundimports.eu/x", note: "SoundImports" },
      { kind: "datasheet" as const, url: "https://www.daytonaudio.com/x.pdf", note: "Submitted in issue #1 by @someone." },
      { kind: "measured" as const, method: "DATS v3", by: "github:alice" },
    ],
  });
  assert.equal(fresh.plausibility_note, "Checked.");
  assert.equal(fresh.status, "verified");
  assert.equal(fresh.physical?.displacement_l, 2.4);
  assert.equal(fresh.sources.length, 4); // two from the importer + the submission + the measurement
  assert.ok(!fresh.sources.some((x) => x.url?.includes("soundimports")));
});

test("re-import keeps the traced datasheet curves", () => {
  const fresh = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!;
  const traced = { url: "https://example.com/x.pdf", page: 1, retrieved: "2026-12-06", frd: "g-535.822.mhc", ref: "1W/1m", sensitivity_db: 91 };
  keepExisting(fresh, { traced } as Parameters<typeof keepExisting>[1]);
  assert.deepEqual(fresh.traced, traced);
});

test("re-import keeps the data-files link and puts the traced curves after the plausibility note", () => {
  const fresh = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!;
  delete fresh.files;
  const files = [{ kind: "zip" as const, url: "https://example.com/x_data.zip", note: "Dayton Audio data files (FRD and ZMA)." }];
  const traced = { url: "https://example.com/x.pdf", page: 1, retrieved: "2026-12-06", frd: "g-535.822.mhc", ref: "1W/1m", sensitivity_db: 91 };
  keepExisting(fresh, { files, plausibility_note: "Checked.", traced } as Parameters<typeof keepExisting>[1]);
  assert.deepEqual(fresh.files, files);
  const keys = Object.keys(fresh);
  assert.ok(keys.indexOf("plausibility_note") < keys.indexOf("traced"));
  assert.equal(keys.at(-1), "traced");
});

test("re-import gives the keys back in the file's order (#1596)", () => {
  // The file has the data-files link before its sources and a note after the traced curves; a run
  // whose page drops the link must not move either of them.
  const fresh = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!;
  const files = [{ kind: "zip" as const, url: "https://example.com/x_data.zip", note: "Dayton Audio data files (FRD and ZMA)." }];
  const traced = { url: "https://example.com/x.pdf", page: 1, retrieved: "2026-12-06", frd: "g-535.822.mhc", ref: "1W/1m", sensitivity_db: 91 };
  const { files: _f, sources, ...rest } = fresh;
  const old = { ...rest, files, sources, traced, plausibility_note: "Checked." };
  delete fresh.files;
  keepExisting(fresh, JSON.parse(JSON.stringify(old)));
  assert.deepEqual(Object.keys(fresh), Object.keys(old));
});

test("a full- or extended-range title wins over a Woofer type field (#1254 T-018)", () => {
  assert.equal(driverType("Woofer", 'CE28N-4 1" Neo Extended Range Speaker Driver 2W 4 Ohm'), "full-range");
  assert.equal(driverType("Woofer", 'CE140-30S-8 1" x 5" Extended Range Speaker Driver 8 Ohm'), "full-range");
  assert.equal(driverType("Woofer", 'CFC120-4 4-1/2" Carbon Fiber Extended Range Woofer 4 Ohm'), "woofer");
  assert.equal(driverType("Subwoofer", 'E150HE-44 5-1/2" DVC Extended Range Subwoofer'), "subwoofer");
  assert.equal(driverType("Woofer", 'DC160-8 6-1/2" Classic Woofer 8 Ohm'), "woofer");
});

test("re-import keeps a descriptive coaxial note, not old change notes", () => {
  const fresh = parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!;
  delete fresh.notes;
  keepExisting(fresh, { notes: "Coaxial driver; values are for the woofer section. Vas recalculated from Cms." });
  assert.equal(fresh.notes, "Coaxial driver; values are for the woofer section.");
  keepExisting(fresh, { notes: "Coaxial driver; values are for the woofer section." });
  assert.equal(fresh.notes, "Coaxial driver; values are for the woofer section.");
});

test("midranges are imported as midrange; woofer/midrange stays a woofer", () => {
  const mid = parseProduct(page("x", MX12.map(([k, v]): [string, string] => (k === "Speaker Type" ? [k, "Midrange"] : [k, v]))), URL, "d");
  assert.equal(mid.kind, "driver");
  assert.equal(mid.driver!.type, "midrange");
  const wm = parseProduct(page("x", MX12.map(([k, v]): [string, string] => (k === "Speaker Type" ? [k, "Woofer/Midrange"] : [k, v]))), URL, "d");
  assert.equal(wm.driver!.type, "woofer");
});

test("the product title's size wins over the Nominal Diameter field", () => {
  assert.equal(titleInches('DS135-8 5" Designer Series Woofer Speaker 8 Ohm', "DS135-8"), 5);
  assert.equal(titleInches('DC160-8 6-1/2" Classic Woofer 8 Ohm', "DC160-8"), 6.5);
  assert.equal(titleInches('SIG150-4 5.25" Signature Series Woofer', "SIG150-4"), 5.25);
  // Racetrack drivers have no single size.
  assert.equal(titleInches('HARB252-8 1" x 5" Dual Motor High Aspect Ratio BMT', "HARB252-8"), undefined);
  assert.equal(titleInches("Some driver without a size", "X1"), undefined);
});

// A made-up 1" dome laid out the way Dayton's tweeter pages are: Mms and Cms, no Vas.
const TW: [string, string][] = [
  ["Model Number", "XT25-4"],
  ["Speaker Type", "Tweeter"],
  ["Impedance", "4 ohms"],
  ["DC Resistance (Re)", "3.2 ohms"],
  ["Resonant Frequency (Fs)", "750 Hz"],
  ["Mechanical Q (Qms)", "2.1"],
  ["Electromagnetic Q (Qes)", "1.2"],
  ["Total Q (Qts)", "0.76"],
  ["Diaphragm Mass Inc. Airload (Mms)", "0.3 g"],
  ["Compliance (Cms)", "0.15 mm/N"],
  ["Surface Area of Cone (Sd)", "6.6 cm²"],
  ["Compliance Equivalent Volume (Vas)", "--"],
  ["Power Handling (RMS)", "30 watts"],
];

test("tweeter: type, form, data-files zip link, Vas from Mms", () => {
  const html = page('XT25-4 1&quot; Soft Dome Tweeter with Waveguide 4 Ohm', TW, '<a href="/images/resources/3D-Scans/XT25-4_3D_Files.zip">3D File</a><a href="/images/resources/275-000-dayton-audio-xt25-4-data-files.zip">Data Files</a><a href="/images/resources/275-000-xt25-4-spec-sheet.pdf">Spec</a>');
  const p = parseProduct(html, URL, "2026-11-25");
  assert.equal(p.kind, "driver", p.reason ?? "");
  const d = p.driver!;
  assert.deepEqual(validateDriver(d), []);
  assert.equal(d.type, "tweeter");
  assert.equal(d.size_in, 1);
  assert.deepEqual([d.form, d.waveguide], ["dome", true]);
  assert.deepEqual(d.files, [{ kind: "zip", url: "https://www.daytonaudio.com/images/resources/275-000-dayton-audio-xt25-4-data-files.zip", note: "Dayton Audio data files (FRD and ZMA)." }]);
  assert.match(d.sources[1]!.url!, /spec-sheet\.pdf$/);
  assert.ok(d.ts.vas_l > 0.005 && d.ts.vas_l < 0.02, `${d.ts.vas_l}`);
  assert.match(d.notes!, /Vas .* calculated from the published Cms and Sd/);
  assert.deepEqual(tweeterForm("AMT Mini-8 Hi-Res Air Motion Transformer Tweeter 8 Ohm"), { form: "amt" });
  assert.deepEqual(tweeterForm("PT2C-8 Planar Tweeter"), { form: "ribbon" });
  assert.deepEqual(tweeterForm("DC28F-8 1-1/8\" Silk Dome Tweeter 8 Ohm"), { form: "dome" });
});

test("tweeter without Mms, Cms or Vas: files only when the page links its data files, else skipped", () => {
  const rows = TW.filter(([k]) => !/Mms|Cms/.test(k));
  const zip = '<a href="/images/resources/data-files/XT25-4_data.zip">Data Files</a>';
  const p = parseProduct(page("XT25-4 1&quot; Silk Dome Tweeter 4 Ohm", rows, zip), URL, "2026-11-25");
  assert.equal(p.kind, "driver", p.reason ?? "");
  assert.deepEqual(validateDriver(p.driver!), []);
  assert.equal(p.driver!.ts.vas_l, undefined);
  assert.match(p.driver!.notes!, /files only/);
  const q = parseProduct(page("XT25-4 1&quot; Silk Dome Tweeter 4 Ohm", rows), URL, "2026-11-25");
  assert.equal(q.kind, "skip");
  assert.match(q.reason!, /missing vas/);
});

/** A Dayton tweeter entry as the product page alone gives it, and as fit-tweeters.ts left it. */
const FILES_ONLY = "No Mms, Cms or Vas on the product page: listed as files only (the maker's FRD/ZMA), not simulated.";
const pageOnly = () => ({
  ...parseProduct(fx("rss315hf-4.html"), URL, "2026-11-03").driver!,
  ts: { fs: 1470, qms: 3.24, qes: 2.63, re: 3.2, sd_cm2: 7.5, qts: 1.45, le_mh: 0.48, pe_w: 20 } as Driver["ts"],
  notes: `The page's Nominal Diameter says 1. ${FILES_ONLY}`,
});
const FIT = "Le, L2 and R2 fitted to Dayton Audio's impedance file (.zma); Mms from the on-axis response file's sensitivity (90.9 dB, 2.83 V / 1 m, 3.7–8 kHz) with Re, Fs, Qes and Sd, and Bl from Qes. Fs, Qms, Qes and Re are Dayton's.";
const fitted = () => ({ ts: { ...pageOnly().ts, le_mh: 0.0118, l2_mh: 0.019, r2_ohm: 1.39, mms_g: 0.353, bl: 1.99 }, notes: FIT });

test("re-import keeps the values fitted to a tweeter's data files", () => {
  const fresh = pageOnly();
  assert.equal(keepExisting(fresh, fitted()), undefined);
  assert.deepEqual(fresh.ts, fitted().ts);
  assert.equal(fresh.notes, `The page's Nominal Diameter says 1. ${FIT}`);
  // The next run starts from that file and changes nothing.
  const again = pageOnly();
  keepExisting(again, JSON.parse(JSON.stringify(fresh)));
  assert.deepEqual([again.ts, again.notes], [fresh.ts, fresh.notes]);
  // An entry that carries the fit already doesn't get its note twice.
  const own = { ...pageOnly(), ...fitted() };
  assert.equal(keepExisting(own, fitted()), undefined);
  assert.deepEqual([own.ts, own.notes], [fitted().ts, FIT]);
});

test("a fit is dropped, and reported, when the page changes what it rests on or states the mass", () => {
  for (const [over, why] of [[{ fs: 1300 }, /changed fs/], [{ mms_g: 0.3 }, /now states mms_g/]] as const) {
    const fresh = pageOnly();
    Object.assign(fresh.ts, over);
    const ts = { ...fresh.ts };
    assert.match(keepExisting(fresh, fitted()) ?? "", why);
    assert.deepEqual(fresh.ts, ts);
  }
});

test("the 14 Dayton tweeters fitted from their data files still carry the fit", () => {
  const read = (m: string) => JSON.parse(readFileSync(join(import.meta.dirname, "../../../drivers/dayton-audio", `${m}.json`), "utf8"));
  for (const m of ["dc28f-8", "dc28ft-8", "nd25fa-4", "nd25ta-4", "nd28f-6", "rst28a-4", "rst28f-4", "td25f-4"]) assert.ok(read(m).ts.mms_g > 0, m);
  for (const m of ["cf18n-4", "cf18n-4mp", "dc28fs-8", "nd16fa-6", "nd20fa-6", "nd25fn-4"]) assert.ok(read(m).ts.l2_mh > 0, m);
});
