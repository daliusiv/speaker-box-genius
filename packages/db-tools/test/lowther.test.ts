import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decimals, guesses, misses, modelName, nameOfPdf, parseHeading, parseSheet, rowOf, rowsOf, sitemapLocs, sizeOf, TARGET } from "../src/lowther.ts";
import { toCsv } from "../src/site-sheet.ts";

// Lowther's PM6C Concert T/S sheet as pdftotext reads it (first three versions), and an EX3
// sheet in -layout form with a thousands separator and a cut-off last block.
const PM6C = readFileSync(new URL("./fixtures/lowther/pm6c-concert.txt", import.meta.url), "utf8");
const EX3 = readFileSync(new URL("./fixtures/lowther/ex3-layout.txt", import.meta.url), "utf8");
const PM6C_PDF = "https://www.lowtherloudspeakers.com/images/drive-units/concert-collection/technical/PM6C%20Concert.pdf";
const PM6C_PAGE = "https://www.lowtherloudspeakers.com/collection/concert/pm6c";

test("heading: model, impedance and voice-coil wire", () => {
  assert.deepEqual(parseHeading("PM6C 15 Ohm Aluminium"), { base: "PM6C", ohms: 15, coil: "Aluminium" });
  assert.deepEqual(parseHeading("  DX3 8 ohm SILVER "), { base: "DX3", ohms: 8, coil: "Silver" });
  assert.equal(parseHeading("Lowther Loudspeakers"), undefined);
});

test("decimals: thousands separators, whole numbers left out", () => {
  assert.deepEqual(decimals("PM6C 8 Ohm 7.400 1,061.000 0.5 12"), [7.4, 1061, 0.5]);
});

test("sheet: every version with its fourteen values", () => {
  const { versions, skipped } = parseSheet(PM6C);
  assert.deepEqual(skipped, []);
  assert.deepEqual(versions.map((v) => `${v.base} ${v.ohms} ${v.coil}`), ["PM6C 8 Aluminium", "PM6C 8 Silver", "PM6C 15 Aluminium"]);
  const v = versions[1]!.values;
  assert.equal(v.re, 6);
  assert.equal(v.fs, 50.246);
  assert.equal(v.vas, 49.279);
  assert.equal(v.mms, 12.75);
  assert.equal(v.bl, 8);
  assert.equal(v.qts, 0.324);
  assert.equal(v.le, 102.065);
  assert.equal(v.spl, 94.443);
});

test("sheet in -layout form: thousands separator; a cut-off block is reported, not guessed", () => {
  const { versions, skipped } = parseSheet(EX3);
  assert.equal(versions.length, 2);
  assert.equal(versions[1]!.values.cms, 1061);
  assert.equal(versions[1]!.values.spl, 96.205);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0]!, /EX3 8 Ohm Silver: 3 of 14 values|no .* heading/);
});

test("names: the PDF's own name, its collection, then wire and impedance", () => {
  assert.equal(nameOfPdf(PM6C_PDF), "PM6C Concert");
  assert.equal(nameOfPdf("https://cdn.prod.website-files.com/60642ec35aaa96134a87538a/65d778e53cd3c607ecd01fae_EX3.pdf"), "EX3");
  assert.equal(modelName("PM6C", PM6C_PDF, PM6C_PAGE), "PM6C Concert");
  assert.equal(modelName("PM6A", "https://x/PM6A.pdf", "https://www.lowtherloudspeakers.com/collection/sinfonia/pm6a"), "PM6A Sinfonia");
  assert.equal(modelName("EX3", "https://x/0000_Something.pdf", undefined), "EX3");
});

test("row: database units, linked to the product page", () => {
  const v = parseSheet(PM6C).versions[2]!;
  const r = rowOf(v, PM6C_PDF, PM6C_PAGE);
  assert.equal(r.model, "PM6C Concert Aluminium (15 Ω)");
  assert.equal(r.url, PM6C_PAGE);
  assert.equal(r.kind, "full range");
  assert.equal(r.size_in, 8);
  assert.equal(r.impedance, 15);
  assert.equal(r.sd_cm2, 210);
  assert.ok(Math.abs((r.cms_mm_per_n as number) - 0.73981) < 1e-9);
  assert.ok(Math.abs((r.le_mh as number) - 0.129929) < 1e-9);
  assert.equal(r.mms_g, 12.75);
  // Vas agrees with Sd and Cms (ρc² Sd² Cms) within 1 %.
  const vas = 1.184 * 346.1 ** 2 * (210e-4) ** 2 * 0.73981e-3 * 1000;
  assert.ok(Math.abs(vas / (r.vas_l as number) - 1) < 0.01);
  assert.equal(sizeOf(105.5), 5);
  assert.match(toCsv([r]), /^Model,URL,Type,/);
});

test("rows: one per version, the site's own sheet first; a sheet without links falls back to the PDF", () => {
  const pages = [
    { url: "https://cdn.prod.website-files.com/a/65d778e53cd3c607ecd01fae_PM6C%20Concert.pdf", path: "old", pdf: true },
    { url: PM6C_PDF, path: "new", pdf: true, from: PM6C_PAGE },
    { url: "https://www.lowtherloudspeakers.com/images/press.pdf", path: "press", pdf: true },
    { url: PM6C_PAGE, path: "page", pdf: false },
  ];
  const texts: Record<string, string> = { old: PM6C.replace("7.400 47.115", "7.400 99.999"), new: PM6C, press: "Press kit" };
  const { rows, skipped } = rowsOf(pages, (p) => texts[p]!);
  assert.deepEqual(skipped, []);
  assert.equal(rows.length, 3);
  assert.equal(rows[0]!.fs, 47.115); // from the site's own sheet
  assert.equal(rows[0]!.url, PM6C_PAGE);
});

test("rows: a sheet reached from the collection page links the model's own page when the site has one", () => {
  // The crawl's order: the collection page gives the sheet's address before PM6C's page is read.
  const collection = "https://www.lowtherloudspeakers.com/collection/concert";
  const sheet = { url: PM6C_PDF, path: "sheet", pdf: true, from: collection };
  const start = { url: collection, path: "start", pdf: false };
  const urls = (pages: Parameters<typeof rowsOf>[0]) => [...new Set(rowsOf(pages, () => PM6C).rows.map((r) => r.url))];
  assert.deepEqual(urls([start, sheet, { url: PM6C_PAGE, path: "page", pdf: false, from: collection }]), [PM6C_PAGE]);
  // No page for the model (a 404 isn't among the pages read): the collection page, as the note says.
  assert.deepEqual(urls([start, sheet]), [collection]);
});

// The collection pages' model cards have no href (live site, Dec 2026): only the picture names the model.
const SINFONIA_CARDS = `<div class="card"><img src="https://www.lowtherloudspeakers.com/images/drive-units/sinfonia-collection/gallery/PM6A-Sinfonia-transparent.webp">
<a class="btn">LEARN MORE</a></div>
<div class="card"><img src="/images/drive-units/sinfonia-collection/gallery/DX3-Sinfonia-transparent.webp"></div>
<img src="/images/drive-units/sinfonia-collection/gallery/Lowther-5-Inch-transparent.webp">
<img src="/images/drive-units/grand-opera-collection/gallery/GO1-transparent.webp">`;

test("guesses: each card's picture gives its page and T/S sheet; other pictures are left out", () => {
  assert.deepEqual(guesses(SINFONIA_CARDS), [
    "https://www.lowtherloudspeakers.com/collection/sinfonia/pm6a",
    "https://www.lowtherloudspeakers.com/images/drive-units/sinfonia-collection/technical/PM6A%20Sinfonia.pdf",
    "https://www.lowtherloudspeakers.com/collection/sinfonia/dx3",
    "https://www.lowtherloudspeakers.com/images/drive-units/sinfonia-collection/technical/DX3%20Sinfonia.pdf",
  ]);
  // The guesses for PM6C are the page and sheet the site really has.
  const pm6c = guesses('<img src="/images/drive-units/concert-collection/gallery/PM6C-Concert-transparent.webp">');
  assert.deepEqual(pm6c, [PM6C_PAGE, PM6C_PDF]);
  const follow = new RegExp(TARGET.follow, "i");
  const pdf = new RegExp(TARGET.pdf!, "i");
  assert.ok(follow.test(pm6c[0]!) && pdf.test(pm6c[1]!));
});

test("sitemap: its <loc>s are tried; only product pages match the follow pattern", () => {
  const xml = `<urlset><url><loc>https://www.lowtherloudspeakers.com/collection/concert/pm6c</loc></url>
<url><loc> https://www.lowtherloudspeakers.com/ja/collection/concert/pm6c </loc></url><url><loc>https://www.lowtherloudspeakers.com/blog/x</loc></url></urlset>`;
  const locs = sitemapLocs(xml);
  assert.equal(locs.length, 3);
  assert.deepEqual(locs.filter((l) => new RegExp(TARGET.follow, "i").test(l)), [PM6C_PAGE]);
  assert.deepEqual(sitemapLocs(SINFONIA_CARDS), []);
  assert.ok(TARGET.start.includes("https://www.lowtherloudspeakers.com/sitemap.xml"));
  assert.ok(TARGET.expand!(xml, "").includes(PM6C_PAGE));
});

test("misses: addresses that didn't answer are listed for the report", () => {
  assert.deepEqual(
    misses([
      { url: PM6C_PDF, status: 200 },
      { url: "https://www.lowtherloudspeakers.com/collection/sinfonia/pm6a", status: 404 },
      { url: "https://x/robots", status: "robots" },
    ]),
    ["https://www.lowtherloudspeakers.com/collection/sinfonia/pm6a: HTTP 404", "https://x/robots: robots"],
  );
});
