// Scroll helpers for Checks (Checks.tsx), in a .ts file so the unit tests can load them.

/**
 * Scrolls Checks to the row it was opened on, its opened fixes included (they render a moment
 * after the row is picked). A row taller than the list starts at the list's top.
 */
export function showRow(el: HTMLElement | null) {
  if (!el) return;
  const list = el.closest<HTMLElement>(".ui-sheet-body") ?? el.closest<HTMLElement>(".ck-body");
  el.scrollIntoView({ block: list && el.offsetHeight > list.clientHeight ? "start" : "nearest" });
}

/**
 * Shows the row Checks was opened on, and keeps it shown while what's above it settles: on a phone
 * the sheet opens after this runs, and the fix card above can grow as its high-pass search finishes.
 * Stops after 2 s or once the user scrolls the list.
 */
export function keepShown(el: HTMLElement | null): () => void {
  if (!el) return () => {};
  let frame = requestAnimationFrame(() => showRow(el));
  const body = el.closest<HTMLElement>(".ck-body");
  const list = el.closest<HTMLElement>(".ui-sheet-body") ?? body;
  const again = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => showRow(el));
  };
  const seen = typeof ResizeObserver === "function" && body ? new ResizeObserver(again) : null;
  // What's above the row (the fix card) and the list itself: their sizes, not the scrolling box's.
  if (seen && body) for (const c of Array.from(body.children)) seen.observe(c);
  const stop = () => {
    cancelAnimationFrame(frame);
    seen?.disconnect();
    clearTimeout(timer);
    for (const e of ["wheel", "touchstart", "pointerdown", "keydown"]) list?.removeEventListener(e, stop);
  };
  const timer = setTimeout(stop, 2000);
  for (const e of ["wheel", "touchstart", "pointerdown", "keydown"]) list?.addEventListener(e, stop, { passive: true });
  return stop;
}
