import { test } from "node:test";
import assert from "node:assert/strict";
import { completeTweeterTs } from "../src/load.ts";
import { kindOf, pageProduct, parseName, parseProduct, perCoil, productUrls, readProducts, readSpecs, specItems, type StoreProduct } from "../src/sb.ts";
import { validateDriver, validatePassiveRadiator } from "../../schema/src/index.ts";

// Specs as sbacoustics.com's tables give them since Dec 2026: "label: value", or "label: woofer | tweeter" for a coaxial.
const script = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
const page = (items: string[], pdf = "/uploads/productdatasheet/7 inch x.pdf") => {
  const rows = items.map((x, i) => {
    const [label, value] = x.split(": ") as [string, string];
    const cells = value.split(" | ").map((v, c) => `["$","td","${c}",{"ref":"$undefined","className":"[&:has([role=checkbox])]:pr-0","children":${JSON.stringify(v)}}]`);
    return `["$","tr","${i}",{"ref":"$undefined","children":[["$","td",null,{"ref":"$undefined","className":"pl-2","children":[${JSON.stringify(label)},""]}],[${cells.join(",")}]]}]\n`;
  });
  const data = `4f:["$","$L14",null,{"href":"${pdf}","target":"_blank"}]\n${rows.join("")}`;
  // The site cuts its data into chunks anywhere, in the middle of a row too.
  return `<nav><a href="/new-products">New Products</a></nav>${script(data.slice(0, 700))}${script(data.slice(700))}`;
};
const product = (name: string, cats: string[], slug = "x"): StoreProduct => ({
  name,
  permalink: `https://sbacoustics.com/products/${slug}`,
  categories: cats.map((c) => ({ slug: c })),
});

const MW19TX = [
  "Nominal Impedance: 4 Ω", "Re: 3.4 Ω", "Le: 0.14 mH", "Sd: 158 cm²",
  "Voice Coil Diameter: 39 mm", "Voice Coil Height: 19.6 mm", "Air Gap Height: 6 mm", "Linear Coil Travel (p-p): 13.6 mm",
  "Flux Density: 1.1 T", "Magnet Weight: 0.15 kg", "Net Weight: 1.46 kg", "Fs: 32 Hz",
  "Sensitivity: 93 dB", "Qms: 5.43", "Qes: 0.28", "Qts: 0.27",
  "Mms: 16.2 g", "Bl: 6.3 Tm", "Vas: 53.2 liters", "Cms: 1.52 mm/N",
  "Rms: 0.6 kg/s", "Rated Power Handling: 70 W",
];

test("names, units and categories", () => {
  assert.deepEqual(parseName("7½″ SATORI MW19TX-4 / TeXtreme"), { model: "MW19TX-4", size_in: 7.5 });
  assert.deepEqual(parseName("4&#8243; SB12NRX25-4 / Norex"), { model: "SB12NRX25-4", size_in: 4 });
  assert.deepEqual(parseName("5&#215;8″ SB15SFCR39-4 / Paper"), { model: "SB15SFCR39-4" });
  assert.deepEqual(parseName("6″ SB17BAC35-8-COAX/ aluminum"), { model: "SB17BAC35-8-COAX", size_in: 6 });
  assert.deepEqual(parseName("SATORI 7½&quot; MW19TX-4 / TeXtreme"), { model: "MW19TX-4", size_in: 7.5 });
  assert.deepEqual(parseName("SATORI TW29RN-B / Fabric"), { model: "TW29RN-B" });
  assert.deepEqual(parseName("5x8&quot; SB15SFCR39-4 / Paper"), { model: "SB15SFCR39-4" });
  assert.deepEqual(perCoil("2 x 2.4 Ω"), { coils: 2, value: 2.4 });
  assert.deepEqual(perCoil("3.4 Ω"), { coils: 1, value: 3.4 });
  assert.deepEqual(kindOf(product("x", ["hard-midwoofers", "kits", "midwoofers", "satori-midwoofers"])), { kind: "midbass" });
  assert.deepEqual(kindOf(product("x", ["oem", "shallow-subwoofers-oem"])), { kind: "subwoofer" });
  assert.deepEqual(kindOf(product("x", ["passive-radiators", "soft-passive-radiators"])), { kind: "passive-radiator" });
  assert.deepEqual(kindOf(product("x", ["satori-tweeters", "tweeters"])), { kind: "tweeter" });
  assert.deepEqual(kindOf(product("x", ["ring-radiators", "tweeters"])), { kind: "tweeter" });
  assert.deepEqual(kindOf(product("x", ["coaxials", "tweeters"])), { kind: "midbass" });
  assert.ok("skip" in kindOf(product("Ara", ["kits-kits", "open-source-kits"])));
});

test("MW19TX-4: every value, Xmax from the coil travel, from the page's data", () => {
  assert.equal(readSpecs(specItems(page(MW19TX))).fs, "32 Hz");
  const r = parseProduct(product("7½″ SATORI MW19TX-4 / TeXtreme", ["midwoofers", "satori-midwoofers"], "mw19tx"), page(MW19TX), "2026-11-04");
  assert.equal(r.kind, "driver", r.reason ?? "");
  const d = r.driver!;
  assert.deepEqual(validateDriver(d), []);
  assert.equal(d.model, "MW19TX-4");
  assert.equal(d.type, "midbass");
  assert.equal(d.nominal_ohms, 4);
  assert.equal(d.size_in, 7.5);
  assert.deepEqual(d.ts, { fs: 32, qms: 5.43, qes: 0.28, vas_l: 53.2, re: 3.4, sd_cm2: 158, qts: 0.27, le_mh: 0.14, bl: 6.3, mms_g: 16.2, xmax_mm: 6.8, pe_w: 70 });
  assert.equal(d.sources[0]!.url, "https://sbacoustics.com/products/mw19tx");
  assert.match(d.sources[0]!.note!, /permission/);
  assert.equal(d.sources[1]!.url, "https://sbacoustics.com/uploads/productdatasheet/7%20inch%20x.pdf");
  assert.match(d.notes!, /half the published linear coil travel/);
  assert.deepEqual(d.physical, { vc_mm: 39, weight_kg: 1.46 }); // not the 0.15 kg magnet
});

test("dual voice coil sub: per-coil values, parallel Bl", () => {
  const items = [
    "Nominal Impedance: 2 x 3 Ω", "Re: 2 x 2.4 Ω", "Sd: 312 cm²", "Voice Coil Diameter: 75.5 mm",
    "Linear Coil Travel (p-p): 24 mm", "Fs: 19.5 Hz", "Sensitivity: 88/82 dB", "Qms: 5.96",
    "Qes: 0.29", "Qts: 0.28", "Mms: 185 g", "Bl: 9.7/19.4 Tm",
    "Vas: 49.7 ltr.", "Cms: 0.36 mm/N", "Rms: 3.8 kg/s", "Rated Power Handling: 300 W",
  ];
  const r = parseProduct(product("10″ SW26DBAC76-3-DV / Aluminum", ["oem", "shallow-subwoofers-oem"]), page(items), "2026-11-04");
  assert.equal(r.kind, "driver", r.reason ?? "");
  const d = r.driver!;
  assert.deepEqual(validateDriver(d), []);
  assert.equal(d.voice_coils, 2);
  assert.equal(d.ts_wiring, "parallel");
  assert.equal(d.ts.re, 1.2);
  assert.equal(d.ts.bl, 9.7);
  assert.equal(d.nominal_ohms, 1.5);
  assert.equal(d.ts.xmax_mm, 12);
  assert.equal(d.type, "subwoofer");
  assert.match(d.notes!, /OEM only/);
});

test("coaxial: the woofer's column only", () => {
  const items = [
    "Nominal Impedance: 8 Ω | 4 Ω", "Re: 5.2 Ω | 3.6 Ω", "Le: 0.13 mH | -", "Sd: 108 cm² | -",
    "Linear Coil Travel (p-p): 6.2 mm | -", "Fs: 35.2 Hz | 1350 Hz", "Qms: 4.1 | -", "Qes: 0.36 | -",
    "Qts: 0.33 | -", "Mms: 10.2 g | -", "Bl: 5.7 Tm | -", "Vas: 33.1 liters | -",
    "Cms: 2.0 mm/N | -", "Rms: 0.55 kg/s | -", "Rated Power Handling: 45 W | 30 W",
  ];
  const r = parseProduct(product("6″ SB17BAC35-8-COAX/ aluminum", ["coaxial-family-product", "coaxials"]), page(items), "2026-11-04");
  assert.equal(r.kind, "driver", r.reason ?? "");
  assert.equal(r.driver!.ts.fs, 35.2);
  assert.equal(r.driver!.ts.re, 5.2);
  assert.equal(r.driver!.nominal_ohms, 8);
  assert.match(r.driver!.notes!, /Coaxial/);
});

test("passive radiator: the page's Xmax is its mechanical limit, so it is kept as Xmech", () => {
  const items = [
    "Sd: 210 cm²", "Fs: 19 Hz", "Cms: 0.5 mm/N", "Mms: 141 g",
    "Xmax: 19 mm", "Rms: 1.1 kg/s", "Qms: 15.3",
    "Vas: 31.2 liters", "Net Weight: 0.89 kg",
  ];
  const r = parseProduct(product("8″ SB23MFCL-00 / Polyprophylene", ["passive-radiators", "soft-passive-radiators"]), page(items), "2026-11-04");
  assert.equal(r.kind, "passive-radiator", r.reason ?? "");
  const pr = r.pr!;
  assert.deepEqual(validatePassiveRadiator(pr), []);
  assert.deepEqual(pr.params, { mms_g: 141, sd_cm2: 210, xmech_mm: 19, fs: 19, qms: 15.3, vas_l: 31.2, cms_mm_per_n: 0.5 });
  assert.equal(pr.size_in, 8);
  assert.deepEqual(pr.physical, { weight_kg: 0.89 });
  assert.equal(pr.notes, undefined);
});

test("missing values: skipped with the reason", () => {
  const r = parseProduct(product("6″ SB16PFC25-4 / Paper", ["midwoofers"]), page(MW19TX.filter((x) => !/Vas|Qes/.test(x))), "2026-11-04");
  assert.equal(r.kind, "skip");
  assert.match(r.reason!, /missing qes, vas/);
});

test("passive radiator: a page with a ± Xmax and no Cms or Rms is read too", () => {
  const items = ["Sd: 506 cm²", "Fs: 14 Hz", "Mms: 294 g", "Xmax: ±17 mm", "Qms: 8.62", "Vas: 160 liters"];
  const r = parseProduct(product("12″ SB34NRX-00 / Norex", ["passive-radiators"]), page(items), "2026-11-04");
  assert.equal(r.kind, "passive-radiator", r.reason ?? "");
  assert.equal(r.pr!.params.xmax_mm, undefined);
  assert.equal(r.pr!.params.xmech_mm, 17);
});

// SB26ADC-C000-4 as sbacoustics.com lists it (25 Nov 2026): Mms and Bl, no Vas.
const SB26ADC = [
  "Nominal Impedance: 4 Ω", "Re: 3.2 Ω", "Le: 0.04 mH", "Sd: 6.2 cm²",
  "Voice Coil Diameter: 25.4 mm", "Voice Coil Height: 1.3 mm", "Air Gap Height: 2.5 mm", "Linear Coil Travel (p-p): 1.2 mm",
  "Mms: 0.38 g", "Fs: 680 Hz", "Sensitivity: 90 dB", "Qms: 2.7",
  "Qes: 1.88", "Qts: 1.11", "Bl: 1.6 Tm", "Rated Power Handling: 120 W",
  "Flux Density: 1.15 T", "Magnet Weight: 0.22 kg", "Net Weight: 0.5 kg",
];

test("tweeter: published values only, Vas worked out by the database, form from the category", () => {
  const p = product("SB26ADC-C000-4 / Aluminum", ["dome-tweeters", "hard", "tweeters"], "sb26adc");
  const r = parseProduct(p, page(SB26ADC), "2026-11-25");
  assert.equal(r.kind, "driver", r.reason ?? "");
  const d = r.driver!;
  assert.deepEqual(validateDriver(d), []);
  assert.equal(d.type, "tweeter");
  assert.equal(d.form, "dome");
  assert.equal(d.size_in, undefined);
  assert.deepEqual(d.ts, { fs: 680, qms: 2.7, qes: 1.88, re: 3.2, sd_cm2: 6.2, qts: 1.11, le_mh: 0.04, bl: 1.6, mms_g: 0.38, xmax_mm: 0.6, pe_w: 120 });
  assert.deepEqual(completeTweeterTs(d), []);
  assert.deepEqual(d.ts_derived, ["vas_l"]);
  assert.ok(d.ts.vas_l > 0.005 && d.ts.vas_l < 0.02, `${d.ts.vas_l}`);
  const ring = parseProduct(product("SB29RDAC-C000-4 / Fabric", ["ring-radiators"], "rd"), page(SB26ADC), "2026-11-25").driver!;
  assert.equal(ring.form, "ring-radiator");
  const wg = parseProduct(product("SATORI TW29TXNWG-4 /", ["satori-tweeters", "tweeters"], "wg"), page(SB26ADC), "2026-11-25").driver!;
  assert.deepEqual([wg.form, wg.waveguide], ["dome", true]);
});

test("tweeter with no Mms, Cms or Vas: skipped with the reason", () => {
  const items = SB26ADC.filter((x) => !/^(Mms|Bl):/.test(x));
  const r = parseProduct(product("SB26ADC-C000-4 / Aluminum", ["tweeters"]), page(items), "2026-11-25");
  assert.equal(r.kind, "skip");
  assert.match(r.reason!, /^tweeter: can't work out vas_l/);
});

test("the list of products and each one's name and categories (the site since Dec 2026)", () => {
  const loc = (u: string) => `<url>\n  <loc>https://sbacoustics.com${u}</loc>\n</url>`;
  const map = ["/about", "/drivers/midwoofers", "/products/mw19tx-4", "/sbaudience/products/bianco-10", "/products/mw19tx-4"].map(loc).join("");
  assert.deepEqual(productUrls(map), ["https://sbacoustics.com/products/mw19tx-4"]);
  const html = '<a href="/new-products">New</a><h1 class="x">SATORI 7½&quot; MW19TX-4 / TeXtreme</h1><a href="/drivers/satori">Satori</a><a href="/drivers/midwoofers/satori-midwoofers">x</a>';
  const p = pageProduct(html, "https://sbacoustics.com/products/mw19tx-4");
  assert.equal(p.name, 'SATORI 7½" MW19TX-4 / TeXtreme');
  assert.deepEqual(p.categories.map((c) => c.slug), ["satori", "midwoofers", "satori-midwoofers"]);
  assert.deepEqual(kindOf(p), { kind: "midbass" });
});

test("a page that breaks the parser, or can't be fetched, is listed and the rest are read", async () => {
  const good = `<h1>SATORI 7½" MW19TX-4 / TeXtreme</h1><a href="/drivers/midwoofers">Midwoofers</a>${page(MW19TX)}`;
  const kit = '<h1>Ara kit</h1><a href="/drivers/kits">Kits</a>';
  const broken = good.replace("self.__next_f.push([1,", 'self.__next_f.push([1,"\\x"])</script><script>self.__next_f.push([1,');
  const pages: Record<string, string> = { broken, kit, good };
  const r = await readProducts(["gone", "broken", "kit", "good"], async (u) => pages[u] ?? Promise.reject(new Error(`404 ${u}`)), "2026-12-24", 0);
  assert.equal(r.skipped.length, 2);
  assert.equal(r.skipped[0], "gone — 404 gone");
  assert.match(r.skipped[1]!, /^broken — .*JSON/);
  assert.deepEqual(r.notImported, ["Ara kit"]);
  assert.deepEqual(r.products.map((x) => [x.parsed.kind, x.parsed.model]), [["driver", "MW19TX-4"]]);
});
