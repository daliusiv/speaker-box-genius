import type { AppState, BandpassDesign } from "./state.ts";

/**
 * Which driver each 6th order bandpass was sized for, this session (#1991). Such a box can't be told
 * from its sizes alone to be another driver's: they are shares of a volume and multiples of Fs, which
 * a new driver's own search can give too. So Size this bandpass asks here, and sizes it again when
 * the driver or the number of drivers changed since these sizes were first seen. Not saved: after a
 * reload the box counts as sized for the driver it opens with.
 */
export type SizedWith = Map<string, string>;

/** The driver as the sizing sees it: its T/S and how many there are. */
const driverKey = (s: AppState) => JSON.stringify([s.ts, s.drivers, s.isobaric]);
/** A way's box by its sizes: a box edited or sized again is another one. */
const boxKey = (s: AppState, d: BandpassDesign) => JSON.stringify([s.speaker?.viewWay ?? 0, d.id, d.order, d.vb_l, d.frontVb_l, d.rear, d.front]);

/** Note the driver behind boxes not seen before. */
export function noteBoxes(m: SizedWith, s: AppState): void {
  for (const d of s.designs) {
    if (d.kind !== "bandpass" || d.order === "4") continue;
    const k = boxKey(s, d);
    if (!m.has(k)) m.set(k, driverKey(s));
  }
}

/** Whether this box was there before the driver or the number of drivers changed. */
export function forOtherDriver(m: SizedWith, s: AppState, d: BandpassDesign): boolean {
  const was = m.get(boxKey(s, d));
  return was !== undefined && was !== driverKey(s);
}

/** This box was just sized for the driver now. */
export function noteSized(m: SizedWith, s: AppState, d: BandpassDesign): void {
  m.set(boxKey(s, d), driverKey(s));
}
