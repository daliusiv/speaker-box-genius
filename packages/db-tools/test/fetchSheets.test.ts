import { test } from "node:test";
import assert from "node:assert/strict";
import { pickDatasheet, printPage } from "../src/fetch-sheets.ts";

test("pickDatasheet: the PDF named for the model, a spec sheet next, never a drawing or manual", () => {
  const base = "https://maker.example/files/";
  assert.equal(pickDatasheet([`${base}catalog-2024.pdf`, `${base}10MB777_datasheet.pdf`, `${base}10MB777_drawing.pdf`], "10MB777"), `${base}10MB777_datasheet.pdf`);
  assert.equal(pickDatasheet([`${base}manual.pdf`, `${base}Spec-sheet.pdf`], "W18"), `${base}Spec-sheet.pdf`);
  assert.equal(pickDatasheet([`${base}H1488-04.pdf`], "H1488-04 L16RNX"), `${base}H1488-04.pdf`);
  assert.equal(pickDatasheet([`${base}a.pdf`, `${base}b.pdf`], "X1"), null);
  assert.equal(pickDatasheet([`${base}CL190-6-351-drawing.pdf`, `${base}CL190-6-351.pdf`], "CL190-6-351"), `${base}CL190-6-351.pdf`);
});

test("pickDatasheet: a single PDF that is a warranty isn't the datasheet; printPage maps B&C's product page to its printable datasheet", () => {
  assert.equal(pickDatasheet(["https://accuton.com/files/warranty.pdf"], "AS168"), null);
  assert.equal(pickDatasheet(["https://accuton.com/files/warranty.pdf", "https://accuton.com/files/as168-8-286.pdf"], "AS168-8-286"), "https://accuton.com/files/as168-8-286.pdf");
  assert.equal(printPage("https://www.bcspeakers.com/en/products/lf-driver/10/8/10BG76"), "https://www.bcspeakers.com/en/print/lf-driver/10/8/10BG76");
  assert.equal(printPage("https://www.seas.no/x"), "https://www.seas.no/x");
});

test("mirrorPdf: Peerless's own datasheets at the shop that hosts them, model suffixes dropped; other brands have none", async () => {
  const { mirrorPdf } = await import("../src/fetch-sheets.ts");
  assert.equal(mirrorPdf("peerless", "TC5FC07-04 (4 Ω)"), "https://doc.soundimports.nl/pdf/brands/Peerless%20by%20Tymphany/TC5FC07-04/TC5FC07-04.pdf");
  assert.equal(mirrorPdf("seas", "H1411-08"), null);
});

test("shop sheets: sitemap locs, product pages matched by brand and whole model, the labelled data sheet picked", async () => {
  const { sitemapLocs, matchProduct, shopDatasheet } = await import("../src/shop-sheets.ts");
  assert.deepEqual(sitemapLocs("<urlset><url><loc> https://www.soundimports.eu/a.html </loc></url><url><loc>https://x/b?p=1&amp;q=2</loc></url></urlset>"), ["https://www.soundimports.eu/a.html", "https://x/b?p=1&q=2"]);
  const urls = [
    "https://www.soundimports.eu/monacor-sph-170c.html",
    "https://www.soundimports.eu/monacor-sph-170.html",
    "https://www.soundimports.eu/peerless-by-tymphany-sds-p830657-pair.html",
    "https://www.soundimports.eu/peerless-by-tymphany-sds-p-830657.html",
    "https://www.soundimports.eu/en/monacor-sp-310cx.html",
  ];
  assert.equal(matchProduct(urls, "monacor", "SPH-170"), "https://www.soundimports.eu/monacor-sph-170.html");
  assert.equal(matchProduct(urls, "monacor", "SPH-170C"), "https://www.soundimports.eu/monacor-sph-170c.html");
  assert.equal(matchProduct(urls, "peerless", "SDS-P830657"), "https://www.soundimports.eu/peerless-by-tymphany-sds-p-830657.html");
  assert.equal(matchProduct(urls, "monacor", "SP-310CX (8 Ω)"), "https://www.soundimports.eu/en/monacor-sp-310cx.html");
  assert.equal(matchProduct(urls, "accuton", "C25-6-158"), null);
  assert.equal(matchProduct(urls, "monacor", "SPH-17"), null);
  assert.equal(matchProduct(urls, "seas", "SPH-170"), null);
  const html = `<a href="https://doc.soundimports.nl/pdf/brands/Monacor/SPH-170C/pdf_monacor_SPH-170C_2.pdf">Dimsensions</a>
    <a href="https://doc.soundimports.nl/pdf/brands/Monacor/SPH-170C/pdf_monacor_SPH-170C_1.pdf"><span>Data sheet</span></a>
    <a href="https://elsewhere.example/SPH-170C.pdf">Data sheet</a>`;
  assert.equal(shopDatasheet(html, "https://www.soundimports.eu/monacor-sph-170c.html", "SPH-170C"), "https://doc.soundimports.nl/pdf/brands/Monacor/SPH-170C/pdf_monacor_SPH-170C_1.pdf");
  assert.equal(shopDatasheet(`<a href="https://doc.soundimports.nl/x/manual.pdf">Manual</a>`, "https://www.soundimports.eu/", "X1"), null);
});

test("chartImages: every chart of 18 Sound's graph gallery, in page order, and not the product photos", async () => {
  const { chartImages } = await import("../src/fetch-sheets.ts");
  const html =
    '<div class="productImg"><div class="slides"><img alt="10mb777" class="cent" src="/system/a/10MB777.png" /></div></div>' +
    '<div class="newGraphGalleryWrapper"><div class="graphGallery"><div class="productGraphs swiper-container"><div class="swiper-pagination graph-swiper-pagination"></div><div class="swiper-wrapper">' +
    '<div class="swiper-slide"><label></label><img alt="" src="/system/a/10MB600_Z.JPG" /></div><div class="swiper-slide"><label></label><img alt="" src="/system/a/10MB600_FR.JPG" /></div>' +
    '</div></div></div></div><div class="productWrapper"><div class="swiper-slide"><img src="/system/a/related.jpg" /></div></div>';
  assert.deepEqual(chartImages("18-sound", html, "https://www.eighteensound.it/en/products/lf-driver/10-0/8/10mb777"), [
    "https://www.eighteensound.it/system/a/10MB600_Z.JPG",
    "https://www.eighteensound.it/system/a/10MB600_FR.JPG",
  ]);
  assert.deepEqual(chartImages("18-sound", "<div>no gallery</div>", "https://www.eighteensound.it/x"), []);
  assert.deepEqual(chartImages("seas", html, "https://www.seas.no/x"), []);
});

test("Digi-Key sheets: the search address, the model's own PDF on Digi-Key's or Tymphany's host, never a brochure or another site", async () => {
  const { digikeySearch, digikeyDatasheet, isDigikeyHost, DIGIKEY_BRANDS } = await import("../src/digikey-sheets.ts");
  assert.equal(digikeySearch("TC5FC07-04 (4 Ω)"), "https://www.digikey.com/en/products/result?keywords=TC5FC07-04");
  const base = "https://www.digikey.com/en/products/detail/x/1";
  const dk = "https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus";
  assert.equal(digikeyDatasheet(`<a href="${dk}/6535/Peerless_HDS-P830870.pdf">Datasheet</a>`, base, "HDS-P830870"), `${dk}/6535/Peerless_HDS-P830870.pdf`);
  assert.equal(digikeyDatasheet(`<a href="${dk}/1189/TC10FG00-04_Rev2_2015-1-20.pdf">x</a>`, base, "TC10FG00-04"), `${dk}/1189/TC10FG00-04_Rev2_2015-1-20.pdf`);
  const s3 = "https://tymphany-driver-files.s3.us-west-1.amazonaws.com/files/driver/pdfs/STW-350F188PR01-04.Rev1.MP1%20-%20Product%20Sheet.pdf";
  assert.equal(digikeyDatasheet(`<a href="${s3}">x</a>`, base, "STW-350F188PR01-04"), s3);
  // A range brochure, another model's sheet, a compilation site and plain http are never taken.
  assert.equal(digikeyDatasheet(`<a href="${dk}/2089/GBS_Series_Br.pdf">x</a>`, base, "GBS-200F35CP02-04"), null);
  assert.equal(digikeyDatasheet(`<a href="${dk}/6535/Peerless_HDS-P830933.pdf">x</a>`, base, "HDS-P830870"), null);
  assert.equal(digikeyDatasheet(`<a href="https://loudspeakerdatabase.com/Peerless/TC9FD00-04/Peerless_TC9FD00-04.pdf">x</a>`, base, "TC9FD00-04"), null);
  assert.equal(digikeyDatasheet(`<a href="http://mm.digikey.com/a/TC9FD00-04.pdf">x</a>`, base, "TC9FD00-04"), null);
  assert.ok(isDigikeyHost("www.digikey.com") && isDigikeyHost("mm.digikey.com") && !isDigikeyHost("digikey.com.evil.example"));
  assert.ok(DIGIKEY_BRANDS.has("peerless"));
});

test("the run ends by naming every datasheet it couldn't save, and why (#1209)", async () => {
  const { notSavedReport } = await import("../src/fetch-sheets.ts");
  const index = [
    { id: "a/one", status: "ok" },
    { id: "a/two", status: "no PDF on the page" },
    { id: "b/three", status: "HTTP 404 text/html; Digi-Key HTTP 403" },
  ];
  assert.equal(
    notSavedReport(index, 1, 3, "sheets"),
    ["Datasheets: 1 of 3 saved to sheets", "Not saved (2):", "- a/two: no PDF on the page", "- b/three: HTTP 404 text/html; Digi-Key HTTP 403"].join("\n"),
  );
  assert.equal(notSavedReport([{ id: "a/one", status: "ok" }], 1, 1, "sheets"), "Datasheets: 1 of 1 saved to sheets");
});
