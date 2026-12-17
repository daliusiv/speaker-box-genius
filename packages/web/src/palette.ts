/**
 * Every colour the charts draw with, in one place. UI colours (surfaces, text, the teal accent)
 * are CSS tokens in styles.css; these are the traces and limit lines, which stay the same
 * whatever the theme does.
 */
import type { DesignKind } from "./state.ts";

/**
 * Each box type has its own colour, whatever else is in the project: sealed blue, ported
 * orange, passive radiators green, bandpass purple, transmission lines pink. A second (third…)
 * design of the same type takes the next shade of its colour.
 */
export const KIND_COLORS: Record<DesignKind, readonly string[]> = {
  sealed: ["#5aa2ec", "#9dc8f5", "#8489e6", "#c4dbf3"],
  vented: ["#ea9444", "#f3ba84", "#c06c2e", "#f5dcc2"],
  pr: ["#62c593", "#a0debf", "#9fc457", "#c6ebd8"],
  bandpass: ["#aa80e2", "#cdb3f0", "#cd7dd0", "#e1d3f4"],
  line: ["#e284b0", "#eeafcc", "#c45e90", "#f3d0e0"],
  ib: ["#42b0a3", "#8ad2c9", "#2f877e", "#c4e8e3"],
  ob: ["#dba945", "#ebca88", "#b08329", "#f3e4c2"],
};

/** What a guide calls each of KIND_COLORS, shade by shade (site/liveNumbers.ts writes these into captions). */
export const KIND_COLOR_NAMES: Record<DesignKind, readonly string[]> = {
  sealed: ["blue", "light blue", "indigo", "pale blue"],
  vented: ["orange", "light orange", "dark orange", "pale orange"],
  pr: ["green", "light green", "lime", "pale green"],
  bandpass: ["purple", "light purple", "magenta", "pale purple"],
  line: ["pink", "light pink", "dark pink", "pale pink"],
  ib: ["teal", "light teal", "dark teal", "pale teal"],
  ob: ["amber", "light amber", "dark amber", "pale amber"],
};

/** Measured curves: apart from the design palette, drawn dashed. */
export const MEASURED_COLORS = ["#6fb1d1", "#cfb35a", "#cf7fa6", "#a9bf72"];

/** Limit lines and the max-SPL ribbon: dashed and labelled, so the colour is the second cue. */
export const LIMIT = {
  xmax: "#e0695e",
  prXmax: "#aa80e2",
  port: "#cf953a",
  thermal: "#748297",
  amp: "#5b97a8",
  air: "#5a9c92",
  deepBass: "#e2b25a",
  /** Max SPL on a program: the target SPL line (amber, apart from the deep-bass yellow). */
  target: "#cfa95c",
} as const;

/** Past a limit: the part of a curve over its line. */
export const OVER_RED = LIMIT.xmax;

/** Neutral reference lines (0°, a duct's own impedance) and measured-reference curves. */
export const GUIDE = "#929ba8";
export const GUIDE_DIM = "#737c8a";

/** EQ handles: white, so an EQ point never looks like one of the boxes' curves. */
export const EQ_HANDLE = "#e8ebf2";

/** Line style of the comparison driver's curves. */
export const COMPARE_DASH = "7 4";

/**
 * Opacity of a chart curve (LogChart). Faded by a focus or a hover, a compared driver's curves
 * stay readable (0.6) while other curves, dashed or thin ones included, recede (0.28); thin parts
 * are 0.75 when nothing fades them.
 */
export function curveOpacity(c: { faint: boolean; dash?: string | undefined; thin?: boolean | undefined }): number | undefined {
  if (c.faint) return c.dash === COMPARE_DASH ? 0.6 : 0.28;
  return c.thin ? 0.75 : undefined;
}
