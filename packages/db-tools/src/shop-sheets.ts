/**
 * A maker's own datasheet where a shop hosts it (decisions.md, 6 Dec): Soundimports links each
 * product page's datasheet on doc.soundimports.nl. Only the PDF link is read from their pages; their
 * T/S, specs and measurements are never used. The fetcher reads the sitemap once, matches product
 * pages to our drivers by brand and model, and fetches at most one page every 2 s (robots.txt's
 * Crawl-delay). Only for brands whose maker doesn't host the datasheet, and only as a fallback.
 */
import { pickDatasheet } from "./sheet-pick.ts";

export const SHOP_SITEMAP = "https://www.soundimports.eu/en/sitemap.xml";
export const SHOP_DELAY_MS = 2000;

/** Our brand id → how the shop's product slugs start. */
// Accuton and Markaudio host their own datasheets, so the shop's copies are never used for them.
// 8 Dec 2026 (Dalius, #1099): any brand whose maker doesn't host the sheet may use the shop's copy; a
// brand is listed here once its maker's own pages are known to give no datasheet for some models.
export const SHOP_BRANDS: Record<string, readonly string[]> = {
  monacor: ["monacor"],
  peerless: ["peerless-by-tymphany", "peerless", "tymphany"],
  jensen: ["jensen"],
  supravox: ["supravox"],
  "scan-speak": ["scan-speak", "scanspeak"],
  grs: ["grs"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The `<loc>` URLs of a sitemap or sitemap index. */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));
}

/**
 * The shop's product page for a model: its slug is the brand followed by the model, and the model
 * ends at a dash (so SPH-170 never matches SPH-170C). Dashes inside the model don't matter
 * (Alpair 11MS = alpair-11-ms).
 */
export function matchProduct(urls: readonly string[], brand: string, model: string): string | null {
  const prefixes = SHOP_BRANDS[brand];
  if (!prefixes) return null;
  const m = norm(model.replace(/\s*\(.*\)\s*$/, ""));
  if (m.length < 3) return null;
  const hits: string[] = [];
  for (const u of urls) {
    let seg: string;
    try {
      const p = new URL(u).pathname;
      if (!/\.html$/.test(p)) continue;
      seg = p.split("/").pop()!.replace(/\.html$/, "").toLowerCase();
    } catch {
      continue;
    }
    for (const pre of prefixes) {
      if (!seg.startsWith(pre + "-")) continue;
      const toks = seg.slice(pre.length + 1).split("-");
      let joined = "";
      for (const t of toks) {
        joined += t;
        if (joined === m) {
          hits.push(u);
          break;
        }
        if (!m.startsWith(joined)) break;
      }
      break;
    }
  }
  // The shortest slug: the plain product, not a pair or a kit.
  return hits.sort((a, b) => a.length - b.length)[0] ?? null;
}

/**
 * The datasheet among a shop page's doc.soundimports.nl links: the one labelled as the data sheet,
 * else the one pickDatasheet would choose (dimension drawings are set aside).
 */
export function shopDatasheet(html: string, base: string, model: string): string | null {
  const found: { url: string; text: string }[] = [];
  for (const a of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: string;
    try {
      url = new URL(a[1]!.replace(/&amp;/g, "&"), base).href;
    } catch {
      continue;
    }
    if (new URL(url).host !== "doc.soundimports.nl" || !/\.pdf($|[?#])/i.test(url)) continue;
    found.push({ url, text: a[2]!.replace(/<[^>]+>/g, " ").trim() });
  }
  const labelled = found.find((f) => /data\s*sheet|datasheet|datenblatt|datablad|specifications?/i.test(f.text) && !/dimen|drawing|tekening|zeichnung/i.test(f.text));
  if (labelled) return labelled.url;
  const rest = found.filter((f) => !/dimen|drawing|tekening|zeichnung|manual/i.test(f.text)).map((f) => f.url);
  return pickDatasheet(rest, model);
}
