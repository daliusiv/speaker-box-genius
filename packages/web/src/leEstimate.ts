/**
 * An Le (mH) for a driver whose datasheet text left it out (#1301 item 8: a paste set 0 mH, so the
 * model had no coil inductance). The median Le of the database's drivers of about the same cone
 * area (Sd) and Re: 1,970 drivers with all three, 8 Dec 2026. A cell with fewer than 10 drivers
 * takes its size's median over every Re. About a factor of 2 either way for one driver; better
 * than none.
 */
const SD_EDGES = [15, 35, 70, 140, 250, 400, 700];
const RE_EDGES = [3, 4.5, 7];
/** Rows: Sd under 15, 15–35 … 700 cm² and up; columns: Re under 3, 3–4.5, 4.5–7, 7 Ω and up. */
const MEDIAN_LE: number[][] = [
  [0.04, 0.04, 0.05, 0.04],
  [0.16, 0.15, 0.14, 0.5],
  [0.3, 0.26, 0.34, 0.4],
  [0.39, 0.3, 0.43, 0.45],
  [0.6, 0.55, 0.58, 0.7],
  [0.86, 0.96, 0.85, 0.83],
  [0.9, 1.1, 1, 1.08],
  [1.23, 1.36, 1.48, 1.45],
];

const bin = (v: number, edges: readonly number[]) => edges.filter((e) => v >= e).length;

/** Null without an Sd (nothing to go by). Without an Re, a typical 4.5–7 Ω coil's column. */
export function estimatedLe(sd_cm2: number | undefined, re: number | undefined): number | null {
  if (!(sd_cm2! > 0)) return null;
  return MEDIAN_LE[bin(sd_cm2!, SD_EDGES)]![re! > 0 ? bin(re!, RE_EDGES) : 2]!;
}
