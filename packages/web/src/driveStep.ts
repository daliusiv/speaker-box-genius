/** The drive bar's power slider: positions are log10 of the watts, and the project keeps the power in steps of 0.1 W. */

/** The slider's own step: the browser keeps its position on this grid. */
export const POWER_STEP = 0.01;

/** The power (W) a slider position stands for. */
export const powerAt = (position: number) => Math.round(10 ** position * 10) / 10;

/**
 * Where an arrow key takes the power slider from `from`, when the browser moved it to `to`: at
 * least one 0.1 W step. Below about 2 W the browser's own step rounds back to the same power,
 * which left the slider stuck (#1681). The same grid step as `from` is no move: React reports the
 * browser's rounding of a position it just set as another change.
 */
export function powerKeyStep(to: number, from: number): number {
  if (Math.round(to / POWER_STEP) === Math.round(from / POWER_STEP)) return from;
  const here = powerAt(from);
  const there = powerAt(to);
  const next = there !== here ? there : here + Math.sign(to - from) * 0.1;
  return Math.log10(Math.max(1, Math.round(next * 10) / 10));
}
