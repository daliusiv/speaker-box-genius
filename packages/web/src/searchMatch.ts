/** Driver and PR list search: how one typed word matches a row's text. */

/** Lowercase, punctuation stripped (dots kept for sizes like 6.5): "RSS315HF-4" and "rss315hf4" both match. */
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "");

/**
 * Does a search word match this row's text? A plain number ("15", "6.5") matches only a whole
 * number in the text, so "15" finds 15″ drivers and "SS15-22" but not "DA115" or "CFC150";
 * other words match anywhere, ignoring spaces and punctuation.
 */
export function matchToken(text: string) {
  const lower = text.toLowerCase();
  const hay = norm(text);
  return (t: string) => {
    if (/^\d+(\.\d+)?$/.test(t)) return new RegExp(`(^|[^0-9.])${t.replace(".", "\\.")}(?![0-9]|\\.[0-9])`).test(lower);
    return hay.includes(t);
  };
}

/** The word's letters appear in this order in the (normalised) text. */
export function looseToken(hay: string) {
  return (t: string) => {
    let i = 0;
    for (const c of t) {
      i = hay.indexOf(c, i) + 1;
      if (i === 0) return false;
    }
    return true;
  };
}

/**
 * How well a row matches the typed words, for ordering the results (lower is better): a model
 * that starts with each word first, then one that contains it, then text that contains it, then
 * the letters in order, the more spread out the further down ("um15" puts UMII15-22 above rows
 * where those letters only turn up far apart). Infinity: no match.
 */
export function matchRank(model: string, text: string, tokens: readonly string[]): number {
  const m = norm(model);
  const hay = norm(text);
  let rank = 0;
  for (const t of tokens) {
    if (m.startsWith(t)) continue;
    if (m.includes(t)) rank += 1;
    else if (hay.includes(t)) rank += 2;
    else {
      let i = 0;
      let start = -1;
      for (const c of t) {
        const j = hay.indexOf(c, i);
        if (j < 0) return Infinity;
        if (start < 0) start = j;
        i = j + 1;
      }
      rank += 3 + (i - start - t.length) / 10;
    }
  }
  return rank;
}
