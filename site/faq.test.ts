import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { faqNumbers, fillFaq } from "./faq.ts";
import { TAGLINE } from "./landing.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("faq: every placeholder is known, filled from the data, and an unknown one throws", () => {
  const n = faqNumbers({ drivers: 2164, prs: 62, brands: Array(31).fill({ name: "", slug: "", count: 1 }), validation: { winisdValues: 1076, winisdCases: 15, winisdProjects: 51, winisdRunValues: 962, hornresp: 84, hornrespLines: 33, spice: 444 } });
  assert.deepEqual(n, { drivers: "2,150", brands: "31", prs: "62", winisdProjects: "51", winisdRunValues: "1,000", hornrespLines: "33" });
  const page = fillFaq(read("faq.md"), n);
  assert.doesNotMatch(page, /\{\{|\[v2\]/);
  assert.match(page, /About 2,150 drivers from 31 brands, plus 62 passive radiators\./);
  assert.throws(() => fillFaq("{{faq:nope}}", n), /faq:nope/);
});

test("the app's meta description is the tagline", () => {
  assert.match(read("../packages/web/app/index.html"), new RegExp(`<meta name="description" content="${TAGLINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" />`));
});

test("About credits every brand that gave permission (a licence line in its _brand.json)", () => {
  const about = read("about.md");
  const credits = /\*\*Driver data\*\* from the manufacturers who gave permission \(([^)]*)\)/.exec(about)![1]!;
  for (const dir of readdirSync(new URL("../drivers/", import.meta.url), { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    let brand: { name: string; licence?: string };
    try {
      brand = JSON.parse(read(`../drivers/${dir.name}/_brand.json`));
    } catch {
      continue;
    }
    if (brand.licence && /permission/.test(brand.licence)) assert.ok(credits.includes(brand.name), `${brand.name} missing from About's credits`);
  }
});
