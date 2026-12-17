import { useCallback, useRef, useState } from "react";
import { localStore, type Store } from "../browserStore.ts";

/** Where a fold's open / closed state is kept: this browser only, never in a project or a share link. */
export const foldKey = (id: string) => `sbg.fold.${id}`;

/** The fold's remembered state, or `fallback` when this browser has none (or no storage). */
export function readFold(id: string, fallback: boolean, store: Store | null = localStore()): boolean {
  try {
    const v = store?.getItem(foldKey(id));
    return v === "1" ? true : v === "0" ? false : fallback;
  } catch {
    return fallback;
  }
}

/** Keep the fold's state; storage that is full or refused is ignored. */
export function writeFold(id: string, open: boolean, store: Store | null = localStore()): void {
  try {
    store?.setItem(foldKey(id), open ? "1" : "0");
  } catch {
    // Nothing to keep it in: the fold just opens as its default next time.
  }
}

/**
 * A fold row that remembers whether it was left open, per browser: spread the result on a `Section`
 * (`open`, `onToggle`). `id` names the fold ("way.crossover"); `defaultOpen` is how it starts in a
 * browser that hasn't folded it yet.
 */
export function useFoldMemory(id: string, defaultOpen = false) {
  const [open, setOpen] = useState(() => readFold(id, defaultOpen));
  // What the row shows now, read in the handler (not in a state updater, which may run later).
  const shown = useRef(open);
  const onToggle = useCallback(
    (o: boolean) => {
      // <details> also fires toggle when React sets `open`: keep only real changes.
      if (o !== shown.current) writeFold(id, o);
      shown.current = o;
      setOpen(o);
    },
    [id],
  );
  return { open, onToggle };
}
