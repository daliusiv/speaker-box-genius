import { localStore, sessionStore, type Store } from "./browserStore.ts";
import { foldKey } from "./ui/foldMemory.ts";

/**
 * What System › Settings › General ⋯ › Reset settings clears from this browser: the choices the
 * app remembers between visits (charts picked, views, the panel tab, export options, labs, the
 * assistant's goal, hidden notes, folds, usage stats). Projects, drafts and first-visit notes stay.
 * Every key the app keeps is listed here or in KEPT_KEYS (prefs.test.ts checks the source).
 */
export const PREF_KEYS = [
  "sbg.air",
  "sbg.assistant",
  "sbg.chart",
  "sbg.chartSlots",
  "sbg.chartsPerRow",
  "sbg.journey-hidden",
  "sbg.labs",
  "sbg.max",
  "sbg.panel",
  "sbg.parts",
  "sbg.power",
  "sbg.spl",
  "sbg.systemSlots",
  "sbg.usageStats",
  "sbg.xview",
  "sbg.z",
  "speaker-box-genius.export",
] as const;

/** Keys that start with these are preferences too (a fold's open / closed state: `foldKey`). */
export const PREF_PREFIXES = [foldKey("")] as const;

/** This tab's own preferences (sessionStorage): the designs folded in the list. */
export const SESSION_PREF_KEYS = ["sbg.foldedDesigns"] as const;

/** Kept by a reset: the user's work, this browser's history with the app, and the app's own housekeeping. */
export const KEPT_KEYS = [
  "speaker-box-genius.projects",
  "sbg.drafts",
  "sbg.draft-id",
  "sbg.saved-as",
  "sbg.visited",
  "sbg.tips-dismissed",
  "sbg.journey-shared",
  "sbg.internal",
  "sbg.tab",
  "sbg-chunk-reload",
  "sbg-files",
  "sbg-offline-list",
] as const;

type Clearable = Store & Pick<Storage, "removeItem" | "key" | "length">;

/** Clear the preferences above; storage that is missing or refused is skipped. */
export function clearPrefs(local: Clearable | null = localStore() as Clearable | null, session: Clearable | null = sessionStore() as Clearable | null): void {
  try {
    if (local) {
      const prefixed: string[] = [];
      for (let i = 0; i < local.length; i++) {
        const k = local.key(i);
        if (k && PREF_PREFIXES.some((p) => k.startsWith(p))) prefixed.push(k);
      }
      for (const k of [...PREF_KEYS, ...prefixed]) local.removeItem(k);
    }
  } catch {
    // Nothing more to clear here.
  }
  try {
    for (const k of SESSION_PREF_KEYS) session?.removeItem(k);
  } catch {
    // Nothing more to clear here.
  }
}
