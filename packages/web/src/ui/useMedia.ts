import { useCallback, useSyncExternalStore } from "react";

/**
 * One `matchMedia` object and one `change` listener per distinct query for the whole app, however
 * many components follow it (about 85 dropdowns follow the phone width): added with the first
 * subscriber, removed with the last.
 */
const queries = new Map<string, { m: MediaQueryList; subs: Set<() => void>; change: () => void }>();

const hasMedia = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

/** Follow a media query: `onChange` runs when it starts or stops matching. Returns the unsubscribe. */
export function subscribeMedia(query: string, onChange: () => void): () => void {
  if (!hasMedia()) return () => {};
  let q = queries.get(query);
  if (!q) {
    const subs = new Set<() => void>();
    const m = window.matchMedia(query);
    const change = () => subs.forEach((f) => f());
    m.addEventListener("change", change);
    q = { m, subs, change };
    queries.set(query, q);
  }
  q.subs.add(onChange);
  return () => {
    const now = queries.get(query);
    if (!now) return;
    now.subs.delete(onChange);
    if (now.subs.size === 0) {
      now.m.removeEventListener("change", now.change);
      queries.delete(query);
    }
  };
}

/** Whether a media query matches now (false where there is no `matchMedia`). */
export function readMedia(query: string): boolean {
  if (!hasMedia()) return false;
  return (queries.get(query)?.m ?? window.matchMedia(query)).matches;
}

/** Whether a media query matches, followed as the window changes (rotation, resizing). */
export function useMedia(query: string): boolean {
  const subscribe = useCallback((onChange: () => void) => subscribeMedia(query, onChange), [query]);
  const read = useCallback(() => readMedia(query), [query]);
  // The same read serves a server render (false: no window), so a part rendered to static markup doesn't throw.
  return useSyncExternalStore(subscribe, read, read);
}

/** The phone layout's width (the app's one breakpoint: windows narrower than 768 px). */
export const NARROW = "(max-width: 767.98px)";
