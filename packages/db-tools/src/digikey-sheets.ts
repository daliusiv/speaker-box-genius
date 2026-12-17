/**
 * A maker's own datasheet where Digi-Key hosts it (decisions.md, 9 Dec; Dalius in chat): the PDF
 * linked from Digi-Key's product page for the model, on mm.digikey.com or the maker's own file host
 * (Tymphany). Same terms as the Soundimports copies (shop-sheets.ts): only the PDF link is read from
 * the page, the PDF must be the maker's unaltered sheet (the proposer checks the maker's mark), and
 * it's a fallback after the maker's page and Soundimports. A link to loudspeakerdatabase.com is never
 * taken. One request every 5 s on Digi-Key's hosts.
 */

/** Brands Digi-Key is known to carry datasheets for (any brand may be added, decision of 9 Dec). */
export const DIGIKEY_BRANDS: ReadonlySet<string> = new Set(["peerless"]);
export const DIGIKEY_DELAY_MS = 5000;
export const isDigikeyHost = (host: string) => /(^|\.)digikey\.com$/.test(host);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const bare = (model: string) => model.replace(/\s*\(.*\)\s*$/, "").trim();

/** Digi-Key's search for a model: a single match answers with the product page itself. */
export function digikeySearch(model: string): string {
  return `https://www.digikey.com/en/products/result?keywords=${encodeURIComponent(bare(model))}`;
}

/** Hosts a Digi-Key datasheet link may point at. */
const HOSTS = [/^mm\.digikey\.com$/, /^tymphany-driver-files\.s3[.-][a-z0-9-]*\.?amazonaws\.com$/];

/**
 * The datasheet for the model among a Digi-Key page's links: a PDF on an allowed host whose file name
 * carries the whole model (so a range brochure or another model's sheet is never taken).
 */
export function digikeyDatasheet(html: string, base: string, model: string): string | null {
  const m = norm(bare(model));
  if (m.length < 4) return null;
  for (const a of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    let u: URL;
    try {
      u = new URL(a[1]!.replace(/&amp;/g, "&"), base);
    } catch {
      continue;
    }
    if (u.protocol !== "https:" || !HOSTS.some((h) => h.test(u.host))) continue;
    const file = decodeURIComponent(u.pathname.split("/").pop() ?? "");
    if (!/\.pdf$/i.test(file)) continue;
    if (norm(file).includes(m)) return u.href;
  }
  return null;
}
