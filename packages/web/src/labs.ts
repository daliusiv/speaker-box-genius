/**
 * Features still being built, off for everyone until they're ready. A lab is switched on in
 * this browser with `?labs=<name>` (and off with `?labs=-<name>`); it stays on until switched off.
 */
const KEY = "sbg.labs";

/** No labs at the moment (multi-way speakers left the lab with V1). */
export type Lab = never;

function read(): Set<string> {
  try {
    return new Set((localStorage.getItem(KEY) ?? "").split(",").filter(Boolean));
  } catch {
    return new Set();
  }
}

/** Apply `?labs=` from the address (once, at start); returns the labs that are on. */
export function labsFromUrl(search: string): Set<string> {
  const on = read();
  const asked = new URLSearchParams(search).get("labs");
  if (asked === null) return on;
  for (const x of asked.split(",")) {
    if (x.startsWith("-")) on.delete(x.slice(1));
    else if (x) on.add(x);
  }
  try {
    localStorage.setItem(KEY, [...on].join(","));
  } catch {
    // not remembered: on for this visit only
  }
  return on;
}

