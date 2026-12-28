/**
 * Where a chart point's label goes (its baseline, in the drawing's units): below the dot, or above
 * it where the bottom axis would cut the text. `i`: its place among the labels, one line each;
 * `k`: the drawing's scale for 12 px text; `bottom`: the bottom axis; `curveTop`: the highest the
 * curves reach over the label's width, which a label above the dot clears unless that is far up.
 */
export function pointLabelY(dotY: number, i: number, k: number, bottom: number, curveTop = dotY): number {
  const below = dotY + (14 + 13 * i) * k;
  if (below + 3 * k <= bottom) return below;
  const from = curveTop > dotY - 60 * k ? Math.min(dotY, curveTop) : dotY;
  return from - (8 + 13 * i) * k;
}

/** Whether a point's label goes left of its dot: `w` wide from the dot at `x`, it would pass the plot's right edge, which cuts it (#1970). */
export const pointLabelLeft = (x: number, w: number, right: number): boolean => x + w > right;
