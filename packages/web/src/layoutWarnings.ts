/**
 * Which of the cut list's warnings and notes are about the layout (#996): a part that doesn't fit,
 * no room for it, a divider, the closed end, a port longer than the box. Those show in Build ›
 * Views, beside the drawings; the rest (saw angles, wall thickness) stay at the foot of
 * the cut list. Checks' "Show in Build" lands on the same place (a phone's Views or Cut list tab).
 */
const LAYOUT = /\bfit\b|\bfits\b|no room|room for|divider|closed end|longer than|runs off|shallow|first run|neighbouring runs|at that height|throat|wider than the (baffle|line)|mm across \(|frame .*wider|on the back\b|below the drivers/i;
const CUT_ONLY = /miter|mitre|saw|walls are thicker|slot port wall drawn/i;

export function isLayoutWarning(text: string): boolean {
  return LAYOUT.test(text) && !CUT_ONLY.test(text);
}

/** The phone's Build tab that shows a Checks issue (D17): the cut list's layout warnings and the 3D view's in Views, its other warnings in Cut list, a field's problem in Cabinet. */
export function buildTabOf(issue: { kind: string; detail: string }): "views" | "cut" | "cabinet" {
  if (issue.kind === "box_3d") return "views";
  if (issue.kind === "cut_list") return isLayoutWarning(issue.detail) ? "views" : "cut";
  return "cabinet";
}
