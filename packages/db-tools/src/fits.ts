/**
 * Values fitted to a maker's own data files (fit-tweeters.ts: the coil from the .zma, the moving
 * mass from the .frd) that its product page doesn't state. An importer reads only the page, so
 * without this each run puts the page's values back and drops the fit (28 Nov 2026: 14 Dayton tweeters).
 */
import type { Driver } from "../../schema/src/index.ts";

/** The note fit-tweeters.ts writes: it marks a fitted entry, and runs to the end of the notes. */
export const FIT_NOTE = /Le, L2 and R2 fitted to .+ impedance file \(\.zma\)[^]*$/;
/** The import note a fit answers. */
const FILES_ONLY_NOTE = /\s*No Mms, Cms or Vas on the product page: listed as files only \(the maker's FRD\/ZMA\), not simulated\./;
/** What the fit took from the page: it holds only while these are the same. */
const INPUTS = ["fs", "qms", "qes", "re", "sd_cm2"] as const;
const FITTED = ["le_mh", "l2_mh", "r2_ohm", "mms_g", "bl"] as const;

/**
 * Carries `old`'s fit over to the freshly imported entry. Returns why not when the page has changed
 * what the fit rests on, or now states the mass itself: the page's values stay and it needs a new fit.
 */
export function keepFit(fresh: Pick<Driver, "ts" | "notes">, old: { ts?: Partial<Driver["ts"]>; notes?: string }): string | undefined {
  const note = old.notes?.match(FIT_NOTE)?.[0];
  // No fit to keep, or the fresh entry carries it already.
  if (!note || !old.ts || fresh.notes?.includes(note)) return;
  const changed: string[] = INPUTS.filter((k) => fresh.ts[k] !== old.ts![k]);
  const stated = (["mms_g", "cms_mm_per_n", "vas_l"] as const).filter((k) => fresh.ts[k] !== undefined);
  if (changed.length || stated.length) {
    const why = [changed.length && `changed ${changed.join(", ")}`, stated.length && `now states ${stated.join(", ")}`].filter(Boolean).join(" and ");
    return `The page ${why}, so the values fitted to the data files are dropped: run fit-tweeters.ts again.`;
  }
  const ts = fresh.ts as unknown as Record<string, unknown>;
  for (const k of FITTED) if (old.ts[k] !== undefined) ts[k] = old.ts[k];
  fresh.notes = [fresh.notes?.replace(FILES_ONLY_NOTE, "").trim(), note].filter(Boolean).join(" ");
}
