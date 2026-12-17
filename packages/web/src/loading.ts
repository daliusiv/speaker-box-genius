import type { AppState } from "./state.ts";

/**
 * Switching Loading (#1286 item 4, T-014): the count is drivers when Normal and pairs when Isobaric,
 * so the drivers you own stay the same: an even count of drivers becomes half as many pairs, and
 * pairs back to Normal are twice as many drivers (at most 64). An odd count stays as it is.
 */
export function withLoading(s: Pick<AppState, "isobaric" | "drivers">, isobaric: boolean): { isobaric: boolean; drivers: number } {
  if (isobaric === s.isobaric) return { isobaric, drivers: s.drivers };
  if (isobaric) return { isobaric, drivers: s.drivers % 2 === 0 ? s.drivers / 2 : s.drivers };
  return { isobaric, drivers: Math.min(64, s.drivers * 2) };
}
