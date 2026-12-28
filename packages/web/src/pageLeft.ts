/**
 * What runs as the page is left: hidden (a phone may never say more), or closed. A listener on the window runs in
 * the order it was added, so make this before anything that sends its queue on pagehide (PostHog): what is hooked
 * in later still runs first.
 */
export function pageLeft(win: EventTarget, doc: EventTarget & { visibilityState: string }): (fn: () => void) => void {
  const fns: (() => void)[] = [];
  const run = () => fns.forEach((fn) => fn());
  win.addEventListener("pagehide", run);
  doc.addEventListener("visibilitychange", () => doc.visibilityState === "hidden" && run());
  return (fn) => void fns.push(fn);
}
