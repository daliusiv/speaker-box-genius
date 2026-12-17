/**
 * Datasheets for traced curves (#1085, #1099): for each driver that has no `traced` curves yet,
 * download its datasheet PDF from the maker's own site, following the entry's datasheet link (a
 * PDF, or a product page that links one). One request a second per site; robots.txt honoured.
 *
 *   node … fetch-sheets.ts --out <dir> [--brands a,b] [--types a,b] [--all] [--max N]
 *
 * A page that links its datasheet under a label and not as a .pdf address (RCF's "SPECSHEET", Purifi's
 * "… - Data Sheet") is followed by that label; a maker that shows its chart as a picture on the
 * product page and has no PDF (Celestion) has that picture saved instead (<brand>__<id>.jpg / .png).
 * A maker whose page shows larger charts than its PDF holds (18 Sound) has every chart picture saved
 * (<brand>__<id>.jpg, <brand>__<id>.2.jpg, …) and the PDF beside them only for its text
 * (<brand>__<id>.text.pdf).
 *
 * Writes <dir>/<brand>__<id>.pdf and <dir>/index.json ([{ id, page, pdf, status }]): what
 * `pnpm db:traces --sheets <dir>` and `pnpm db:traces-propose` read. --all: drivers that have curves too
 * (a retrace). Every driver type is read, subwoofers and car audio included (8 Dec 2026, #1099);
 * --types narrows a run to some. For brands whose maker doesn't host
 * its datasheets, a shop-hosted copy of the maker's sheet is the fallback (shop-sheets.ts), then the copy
 * Digi-Key links (digikey-sheets.ts).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Driver } from "../../schema/src/index.ts";
import { get, links } from "./fetch-pages.ts";
import { loadDatabase, REPO_ROOT } from "./load.ts";
import { disallowed } from "./seas.ts";
import { pickDatasheet } from "./sheet-pick.ts";
import { DIGIKEY_BRANDS, DIGIKEY_DELAY_MS, digikeyDatasheet, digikeySearch, isDigikeyHost } from "./digikey-sheets.ts";
import { matchProduct, SHOP_BRANDS, SHOP_DELAY_MS, SHOP_SITEMAP, shopDatasheet, sitemapLocs } from "./shop-sheets.ts";

const UA = "SpeakerBoxGenius-datasheets/1.0 (+https://speakerboxgenius.com; reads published datasheets, credited and linked)";

export { pickDatasheet };

const isPdfUrl = (u: string) => /\.pdf($|[?#])/i.test(u);

/**
 * The page to read for a product link. B&C's product pages offer their datasheet only through a
 * script; the same path under /print/ is the printable datasheet.
 */
export function printPage(url: string): string {
  return url.replace(/^(https?:\/\/(?:www\.)?bcspeakers\.com\/[a-z]{2})\/products\//, "$1/print/");
}

/**
 * Where a maker's own datasheet is hosted by a shop because the maker doesn't host it (decisions.md,
 * 6 Dec): only for these brands, only as a fallback, and the proposer checks the PDF is the maker's
 * (its `maker` mark in traces/brands.json) before anything is traced.
 */
const MIRRORS: Record<string, (model: string) => string> = {
  peerless: (m) => `https://doc.soundimports.nl/pdf/brands/Peerless%20by%20Tymphany/${encodeURIComponent(m)}/${encodeURIComponent(m)}.pdf`,
};

/** The shop-hosted copy of a maker's datasheet for this model, if the brand has one. */
export function mirrorPdf(brand: string, model: string): string | null {
  const f = MIRRORS[brand];
  return f ? f(model.replace(/\s*\(.*\)\s*$/, "").trim()) : null;
}

/**
 * Links a product page labels as its datasheet without a .pdf address (a download handler, a
 * document id): the anchors whose text says spec sheet or data sheet. The caller keeps one only
 * when what comes back is a PDF.
 */
export function labelledSheets(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const text = m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    // "… - Data Sheet (v1.00).pdf" is one; "Product Catalog & Data Sheets" is a list of them.
    if (!/\b(spec\s*sheet|data\s*sheet|datasheet)\b/i.test(text) || /catalog|brochure|\b(data\s*sheets|datasheets|spec\s*sheets)\b/i.test(text)) continue;
    try {
      const u = new URL(m[1]!.replace(/&amp;/g, "&"), base).href;
      if (!isPdfUrl(u) && !out.includes(u)) out.push(u);
    } catch {
      /* not a URL */
    }
  }
  return out;
}

/**
 * Makers that publish a driver's response and impedance chart as a picture on its product page and
 * no datasheet PDF: how to find that picture in the page. Celestion puts each chart in a "Graph"
 * block under a heading ("8Ω Frequency Response"); a page for several impedances has one each.
 */
const CHART_IMAGES: Record<string, (html: string) => { label: string; src: string }[]> = {
  celestion: (html) =>
    [...html.matchAll(/class="[^"]*\bGraph\d*\b[^"]*"[^>]*>\s*<h2[^>]*>([^<]*)<\/h2>\s*<img[^>]*?src="([^"]+)"/gi)].map((m) => ({ label: m[1]!, src: m[2]! })),
  // 18 Sound: a gallery of slides, one chart each (impedance, response), after the product photos' own gallery.
  "18-sound": (html) => {
    const at = html.search(/class="[^"]*\bgraphGallery\b/);
    if (at < 0) return [];
    const end = html.indexOf('class="productWrapper"', at);
    return [...html.slice(at, end < 0 ? undefined : end).matchAll(/class="[^"]*\bswiper-slide\b[^"]*"[^>]*>\s*(?:<label[^>]*>([^<]*)<\/label>)?\s*<img[^>]*?src="([^"]+)"/gi)].map((m) => ({ label: m[1] ?? "", src: m[2]! }));
  },
};

/**
 * Makers whose product page shows each chart larger than the datasheet PDF holds it (18 Sound's PDF
 * is remade on every download with thumbnail charts whose labels can't be read): every chart picture
 * on the page is saved and traced, and the PDF is kept beside them only for its text.
 */
const PICTURES_FIRST = new Set(["18-sound"]);

/** Every chart picture on a product page, in page order, for a maker that shows them (CHART_IMAGES). */
export function chartImages(brand: string, html: string, base: string): string[] {
  const out: string[] = [];
  for (const f of CHART_IMAGES[brand]?.(html) ?? []) {
    try {
      const u = new URL(f.src.replace(/&amp;/g, "&"), base).href;
      if (!out.includes(u)) out.push(u);
    } catch {
      /* not a URL */
    }
  }
  return out;
}

/**
 * The chart picture on a product page, for a maker that shows one (CHART_IMAGES); null otherwise.
 * `ohms`: the entry's nominal impedance, to pick its chart on a page that shows several.
 */
export function chartImage(brand: string, html: string, base: string, ohms?: number): string | null {
  const found = CHART_IMAGES[brand]?.(html) ?? [];
  if (!found.length) return null;
  const own = ohms ? found.find((f) => new RegExp(`(^|\\D)${ohms}\\s*(Ω|&#937;|&Omega;|ohm)`, "i").test(f.label)) : undefined;
  // Several charts and none labelled for this impedance: not this driver's.
  const pick = own ?? (found.length === 1 || !ohms || !found.some((f) => /\d\s*(Ω|&#937;|&Omega;|ohm)/i.test(f.label)) ? found[0] : undefined);
  if (!pick) return null;
  try {
    return new URL(pick.src.replace(/&amp;/g, "&"), base).href;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  const out = arg("--out") ?? "sheets";
  const brands = arg("--brands")?.split(",");
  const types = arg("--types")?.split(",");
  const max = Number(arg("--max") ?? 100000);
  const all = args.includes("--all");
  mkdirSync(out, { recursive: true });
  const db = loadDatabase(REPO_ROOT);
  const todo = db.drivers.filter(({ id, data }) => {
    if (types && !types.includes(data.type)) return false;
    if (brands && !brands.includes(id.split("/")[0]!)) return false;
    return all || !(data as Driver).traced;
  });
  const robots = new Map<string, string[]>();
  const lastHit = new Map<string, number>();
  const polite = async (url: string) => {
    const u = new URL(url);
    if (!robots.has(u.host)) {
      try {
        const r = await get(`${u.protocol}//${u.host}/robots.txt`, 0, UA);
        robots.set(u.host, r.status === 200 ? disallowed(r.body.toString("utf8")) : []);
      } catch {
        robots.set(u.host, []);
      }
    }
    if (robots.get(u.host)!.some((rule) => u.pathname.startsWith(rule))) return false;
    const gap = /soundimports\.(eu|nl)$/.test(u.host) ? SHOP_DELAY_MS : isDigikeyHost(u.host) || /amazonaws\.com$/.test(u.host) ? DIGIKEY_DELAY_MS : 1000;
    const wait = (lastHit.get(u.host) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit.set(u.host, Date.now());
    return true;
  };
  const index: { id: string; page?: string; pdf?: string; status: string; pdfs?: string[] }[] = [];
  let saved = 0;
  /** Downloads one PDF; true when saved. */
  const fetchPdf = async (id: string, pdf: string, page?: string): Promise<boolean> => {
    const [brand, short] = id.split("/") as [string, string];
    if (!(await polite(pdf))) return false;
    const r = await get(pdf, 0, UA);
    if (r.status !== 200 || !(r.type.includes("pdf") || r.body.subarray(0, 4).toString() === "%PDF")) return false;
    writeFileSync(join(out, `${brand}__${short}.pdf`), r.body);
    index.push({ id, ...(page ? { page } : {}), pdf: r.url, status: "ok" });
    saved++;
    return true;
  };
  /** Downloads one chart picture as <out>/<stem>.jpg or .png; its final address when saved. */
  const savePicture = async (img: string, stem: string): Promise<string | null> => {
    if (!(await polite(img))) return null;
    const ir = await get(img, 0, UA);
    const png = ir.body.subarray(0, 4).toString("latin1") === "\x89PNG", jpg = ir.body[0] === 0xff && ir.body[1] === 0xd8;
    if (ir.status !== 200 || !(png || jpg)) return null;
    writeFileSync(join(out, `${stem}.${png ? "png" : "jpg"}`), ir.body);
    return ir.url;
  };
  /** The shop's product pages, read from its sitemap once (index → child sitemaps). */
  let shopPages: string[] | undefined;
  const shopUrls = async (): Promise<string[]> => {
    if (shopPages) return shopPages;
    shopPages = [];
    const queue = [SHOP_SITEMAP];
    for (let i = 0; i < queue.length && i < 50; i++) {
      try {
        if (!(await polite(queue[i]!))) continue;
        const r = await get(queue[i]!, 0, UA);
        if (r.status !== 200) continue;
        const xml = r.body.toString("utf8");
        const locs = sitemapLocs(xml);
        if (/<sitemapindex/i.test(xml)) queue.push(...locs);
        else shopPages.push(...locs);
      } catch {
        /* a sitemap that fails is skipped */
      }
    }
    console.log(`Shop sitemap: ${shopPages.length} pages`);
    return shopPages;
  };
  /** The maker's datasheet as the shop links it from the matching product page: "ok" when saved, else why not. */
  const fromShop = async (id: string, model: string): Promise<string> => {
    const page = matchProduct(await shopUrls(), id.split("/")[0]!, model);
    if (!page) return "not at the shop";
    if (!(await polite(page))) return `shop page ${page} blocked by robots`;
    const r = await get(page, 0, UA);
    if (r.status !== 200) return `shop page HTTP ${r.status}`;
    const pdf = shopDatasheet(r.body.toString("utf8"), r.url, model);
    if (!pdf) return `no datasheet on ${page}`;
    return (await fetchPdf(id, pdf, page)) ? "ok" : `shop copy ${pdf} not found`;
  };
  /** The maker's datasheet as Digi-Key links it from the model's product page: "ok" when saved, else why not. */
  const fromDigikey = async (id: string, model: string): Promise<string> => {
    const page = digikeySearch(model);
    if (!(await polite(page))) return "Digi-Key blocked by robots";
    const r = await get(page, 0, UA);
    if (r.status !== 200) return `Digi-Key HTTP ${r.status}`;
    const pdf = digikeyDatasheet(r.body.toString("utf8"), r.url, model);
    if (!pdf) return "no datasheet at Digi-Key";
    return (await fetchPdf(id, pdf, r.url)) ? "ok" : `Digi-Key copy ${pdf} not found`;
  };
  for (const { id, data } of todo.slice(0, max)) {
    const mirror = mirrorPdf(id.split("/")[0]!, data.model);
    const before = index.length;
    await (async () => {
      // A source that is the datasheet PDF itself (SEAS lists one beside its product page) goes first.
      const url = data.sources.find((s) => s.url && isPdfUrl(s.url))?.url ?? data.sources.find((s) => s.kind === "datasheet" && s.url)?.url ?? data.sources.find((s) => s.url)?.url;
      const [brand, short] = id.split("/") as [string, string];
      if (!url) {
        index.push({ id, status: "no datasheet link" });
        return;
      }
      try {
        let pdf = isPdfUrl(url) ? url : null;
        if (!pdf) {
          if (!(await polite(url))) {
            index.push({ id, page: url, status: "robots" });
            return;
          }
          const r = await get(printPage(url), 0, UA);
          if (r.type.includes("pdf") || r.body.subarray(0, 4).toString() === "%PDF") {
            writeFileSync(join(out, `${brand}__${short}.pdf`), r.body);
            index.push({ id, pdf: r.url, status: "ok" });
            saved++;
            return;
          }
          const html = r.body.toString("utf8");
          const pdfs = links(html, r.url).filter(isPdfUrl);
          pdf = pickDatasheet(pdfs, data.model);
          if (PICTURES_FIRST.has(brand)) {
            let n = 0;
            for (const img of chartImages(brand, html, r.url).slice(0, 4)) {
              if (await savePicture(img, `${brand}__${short}${n ? `.${n + 1}` : ""}`)) n++;
            }
            if (n) {
              // The datasheet only for what it says (the stated sensitivity): its charts aren't read.
              if (pdf && (await polite(pdf))) {
                const pr = await get(pdf, 0, UA);
                if (pr.status === 200 && (pr.type.includes("pdf") || pr.body.subarray(0, 4).toString() === "%PDF")) writeFileSync(join(out, `${brand}__${short}.text.pdf`), pr.body);
              }
              index.push({ id, page: url, pdf: url, status: "ok" });
              saved++;
              return;
            }
          }
          if (!pdf) {
            // The datasheet under a label, at an address that doesn't say .pdf: kept when a PDF comes back.
            for (const u of labelledSheets(html, r.url).slice(0, 2)) {
              if (await fetchPdf(id, u, url)) return;
            }
            // No datasheet, but the maker's chart as a picture on the page.
            const img = chartImage(brand, html, r.url, data.nominal_ohms);
            const at = img ? await savePicture(img, `${brand}__${short}`) : null;
            if (at) {
              index.push({ id, page: url, pdf: at, status: "ok" });
              saved++;
              return;
            }
            index.push({ id, page: url, status: pdfs.length ? `no clear datasheet among ${pdfs.length} PDFs` : "no PDF on the page", ...(pdfs.length ? { pdfs } : {}) });
            return;
          }
        }
        if (!(await polite(pdf))) {
          index.push({ id, page: url, pdf, status: "robots" });
          return;
        }
        const r = await get(pdf, 0, UA);
        if (r.status !== 200 || !(r.type.includes("pdf") || r.body.subarray(0, 4).toString() === "%PDF")) {
          index.push({ id, page: url, pdf, status: `HTTP ${r.status} ${r.type}` });
          return;
        }
        writeFileSync(join(out, `${brand}__${short}.pdf`), r.body);
        index.push({ id, ...(url !== pdf ? { page: url } : {}), pdf: r.url, status: "ok" });
        saved++;
      } catch (e) {
        index.push({ id, page: url, status: String(e).slice(0, 120) });
      }
    })();
    // The maker's page gave no datasheet: try the shop-hosted copy of the maker's own sheet.
    const last = index[index.length - 1];
    if (mirror && index.length > before && last && last.status !== "ok") {
      try {
        if (await fetchPdf(id, mirror)) index.splice(index.length - 2, 1);
        else last.status += `; copy at ${mirror} not found`;
      } catch (e) {
        last.status += `; copy: ${String(e).slice(0, 60)}`;
      }
    }
    // Still nothing: the shop's product page for the model, if it links the maker's sheet.
    const now = index[index.length - 1];
    if (SHOP_BRANDS[id.split("/")[0]!] && index.length > before && now && now.id === id && now.status !== "ok") {
      try {
        const got = await fromShop(id, data.model);
        if (got === "ok") index.splice(index.length - 2, 1);
        else now.status += `; ${got}`;
      } catch (e) {
        now.status += `; shop: ${String(e).slice(0, 60)}`;
      }
    }
    // Still nothing: the copy Digi-Key links from the model's product page.
    const dk = index[index.length - 1];
    if (DIGIKEY_BRANDS.has(id.split("/")[0]!) && index.length > before && dk && dk.id === id && dk.status !== "ok") {
      try {
        const got = await fromDigikey(id, data.model);
        if (got === "ok") index.splice(index.length - 2, 1);
        else dk.status += `; ${got}`;
      } catch (e) {
        dk.status += `; Digi-Key: ${String(e).slice(0, 60)}`;
      }
    }
    writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  }
  writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 1));
  const report = notSavedReport(index, saved, Math.min(todo.length, max), out);
  console.log(report);
  // On a workflow run, also on the run's summary page, where the whole list is kept (#1209).
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Datasheets\n\n${report}\n`);
}

/** The run's last lines: how many were saved, then every driver whose datasheet wasn't, and why. */
export function notSavedReport(index: { id: string; status: string }[], saved: number, tried: number, out: string): string {
  const missed = index.filter((e) => e.status !== "ok");
  const lines = [`Datasheets: ${saved} of ${tried} saved to ${out}`];
  if (missed.length) lines.push(`Not saved (${missed.length}):`, ...missed.map((e) => `- ${e.id}: ${e.status}`));
  return lines.join("\n");
}

if (process.argv[1] && /fetch-sheets\.ts$/.test(process.argv[1])) await main();
