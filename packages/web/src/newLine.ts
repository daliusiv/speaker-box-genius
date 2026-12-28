import { lineWidthFor } from "./lineopt.ts";
import { lineFoldOf, lineVolume } from "./sim.ts";
import { newDesign, type AppState, type DesignKind, type DesignState, type LineDesign } from "./state.ts";

const r1 = (v: number) => Math.round(v * 10) / 10;

/** The line with every area `k` times as big: its length and taper stay. */
function grown(d: LineDesign, k: number): LineDesign {
  const out = { ...d, closedArea_cm2: Math.ceil(d.closedArea_cm2 * k), sections: d.sections.map((x) => ({ ...x, endArea_cm2: Math.ceil(x.endArea_cm2 * k) })) };
  return { ...out, vb_l: r1(lineVolume(out)) };
}

/** Under this depth (mm) foldLine says "very shallow behind the driver: the magnet may not fit". */
const MIN_RUN_MM = 40;

/**
 * A new line that holds the project's drivers (#1696, Dalius 16 Dec), as boxes do since #1282. The
 * starting line stays as it is for drivers that fit it:
 * - drivers that would take more than half its air: every area grows alike, its length and taper
 *   kept, until half the air is left (two 21″ drivers displace more than the whole starting line);
 * - a driver whose cutout is wider than the line: the fold is as wide as the line presets make it,
 *   and every area grows alike until the run behind the driver is as deep as the fold's own check
 *   asks (#1830): the same area in a wider fold is a shallower one.
 */
function holdDrivers(d: LineDesign, s: AppState): LineDesign {
  const air = lineVolume(d);
  const taken = Math.max(0, s.volume.driverDisp_l) * s.drivers * (s.isobaric ? 2 : 1);
  let out = d;
  if (air > 0 && taken > air / 2) out = grown(d, (2 * taken) / air);
  // The driver's own cutout when it is wider than the estimate, about 1.12 × the cone's diameter (#1964).
  const sd = s.ts.sd_cm2;
  const cutout_cm = Math.max(sd && sd > 0 ? 1.12 * 2 * Math.sqrt(sd / Math.PI) : 0, s.volume.driverCutout_mm / 10);
  if (!(cutout_cm > d.fold.width_cm)) return out;
  out = { ...out, fold: { ...d.fold, width_cm: lineWidthFor(sd ?? 0, s.volume.driverCutout_mm) } };
  const depth = lineFoldOf(out, s.volume.wall_mm).runs[0]?.depth ?? 0;
  return depth > 0 && depth < MIN_RUN_MM ? grown(out, MIN_RUN_MM / depth) : out;
}

/** A box added to the project: newDesign's starting values, a line sized to hold the project's drivers. */
export function newDesignFor(s: AppState, kind: DesignKind): DesignState {
  const d = newDesign(kind, s.designs);
  return d.kind === "line" ? holdDrivers(d, s) : d;
}
