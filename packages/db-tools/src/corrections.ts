/**
 * Values a maker's page or file states plainly wrong, with what the maker's own datasheet gives
 * (#1099, 8 Dec 2026). The importers read the page again on every run, so a fix made only in the
 * driver's file would be undone by the next import: `keepExisting` applies these after each one.
 *
 * Only for a value that can't be right as published (it contradicts the driver's other published
 * values or its size) where the same maker's datasheet states one that fits. A page and a
 * datasheet that merely disagree are not listed here: both are the maker's, and the page stays.
 * Remove an entry once the maker's page is right again (the import then agrees with it anyway).
 */
import type { Driver } from "../../schema/src/index.ts";

export interface Correction {
  /** The values as the maker's datasheet states them. */
  ts: Partial<Driver["ts"]>;
  /** What was wrong where, and where the right value is from; added to the entry's notes. */
  notes: string;
  /** Import notes the wrong value caused ("Published Mms … disagrees with Fs …"), which no longer hold. */
  drops?: RegExp;
}

/** By `<brand>/<model>` as the entry has them. */
export const CORRECTIONS: Record<string, Correction> = {
  "Sica/10 D 1.5 CS": {
    ts: { fs: 68, mms_g: 22.6, bl: 6.26 },
    drops: /^Published (Mms|Bl)\b.*\bFs\b/,
    notes: "Fs: sica.it lists 682 Hz; Sica's datasheet for this model states 68 Hz, which fits its published Mms, Vas, Sd, Bl and Qes.",
  },
  "Dayton Audio/CE28N-4": {
    ts: { le_mh: 0.06 },
    notes: "Le: the product page gives 6 mH; Dayton Audio's spec sheet states 0.06 mH at 10 kHz (a 1-inch driver).",
  },
  "18 Sound/8M400F": {
    ts: { le_mh: 0.7 },
    notes: "Le: 18 Sound's parameter file gives 0.07 mH; its datasheet states 0.7 mH.",
  },
};

/** Applies the correction for this entry, if it has one. True when it changed something. */
export function applyCorrection(d: Pick<Driver, "brand" | "model" | "ts"> & { notes?: string }): boolean {
  const c = CORRECTIONS[`${d.brand}/${d.model}`];
  if (!c) return false;
  let changed = false;
  for (const [k, v] of Object.entries(c.ts) as [keyof Driver["ts"], number][]) {
    if (d.ts[k] !== v) ((d.ts as unknown as Record<string, number>)[k] = v), (changed = true);
  }
  const kept = (d.notes ?? "").split(/(?<=\.)\s+(?=[A-Z])/).filter((s) => s && !c.drops?.test(s) && !c.notes.includes(s));
  const notes = [...kept, c.notes].join(" ");
  if (d.notes !== notes) (d.notes = notes), (changed = true);
  return changed;
}
