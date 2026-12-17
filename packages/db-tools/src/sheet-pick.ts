const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The datasheet among a product page's links: a PDF named for the model wins, then one that says
 * it's a datasheet or spec sheet, then the only PDF there. Null when it can't tell.
 */
export function pickDatasheet(pdfs: readonly string[], model: string): string | null {
  const m = norm(model);
  const file = (u: string) => norm(decodeURIComponent(u.split(/[?#]/)[0]!.split("/").pop() ?? ""));
  const named = pdfs.filter((u) => m.length >= 4 && file(u).includes(m));
  const sheet = (u: string) => /data.?sheet|spec|technical|datenblatt|scheda|fiche/i.test(u);
  // Drawings, manuals and catalogues are PDFs too, but not the one with the charts.
  const notSheet = (u: string) => /drawing|dimension|cad|manual|catalog|brochure|warranty|declaration|rohs|reach|ce[-_ ]?cert/i.test(u);
  // The only PDF left once drawings, manuals and warranties are set aside (Accuton's pages also link a warranty).
  const rest = pdfs.filter((u) => !notSheet(u));
  const pick = named.find(sheet) ?? named.find((u) => !notSheet(u)) ?? pdfs.find((u) => sheet(u) && !notSheet(u)) ?? (rest.length === 1 ? rest[0]! : null);
  return pick ?? null;
}
