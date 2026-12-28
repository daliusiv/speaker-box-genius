import type { WaySource } from "./speaker.ts";

/** What a way's source had before Measured was picked: put back on leaving Measured. */
export interface KeptSource {
  /** The database's traced curves, which Measured starts without. */
  frd: string | null;
  zma: string | null;
  /** The response `measuredOn` belongs to, whether traced or the maker's own file. */
  of: string | null;
  measuredOn: WaySource["measuredOn"];
}

/**
 * Another kind of response data picked for a way. Measured starts empty (#1253 item 3, T-058): the
 * datasheet's curves stay with Datasheet and Simulated, and come back on switching back to them,
 * with what they were measured on (#1660). A response loaded under Measured keeps its own.
 * `isDb`: a file that is one of the database's traced curves.
 */
export function switchSource(s: WaySource, kind: WaySource["kind"], kept: KeptSource | null, isDb: (id: string | null) => boolean): { source: WaySource; kept: KeptSource | null } {
  if (kind === "measured" && s.kind !== "measured") {
    const frd = isDb(s.frd) ? s.frd : null;
    const zma = isDb(s.zma) ? s.zma : null;
    return {
      source: { ...s, kind, measuredOn: "speaker", frd: frd ? null : s.frd, zma: zma ? null : s.zma },
      kept: { frd, zma, of: s.frd, measuredOn: s.measuredOn },
    };
  }
  if (kind !== "measured" && s.kind === "measured" && kept) {
    const frd = s.frd ?? kept.frd;
    // Only where Measured's own "This speaker" still stands: another one was picked by hand.
    // With no file either side too (#1831): a maker's file loaded next starts on the datasheet's baffle.
    const back = frd === kept.of && s.measuredOn === "speaker";
    return { source: { ...s, kind, frd, zma: s.zma ?? kept.zma, ...(back ? { measuredOn: kept.measuredOn } : {}) }, kept };
  }
  return { source: { ...s, kind }, kept };
}
