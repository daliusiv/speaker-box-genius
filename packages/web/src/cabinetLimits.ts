/** Limits on the cabinet's size fields (Build › Box). */
import type { AppState } from "./state.ts";
import { dimensionsFor, linkedDesign, volumeFor } from "./sim.ts";
import { wayCount } from "./speaker.ts";

/** The largest outside size a field takes (cm); links and files are clamped to it too (state.ts). */
export { MAX_SIZE_CM } from "./state.ts";

/** The thickest wall that still leaves 1 cm of inside across the box's smallest outside size (mm). */
export function maxWall_mm(v: AppState["volume"]): number {
  const sizes = v.shape === "box" || v.shape === "frustum" ? [v.width_cm, v.height_cm, v.depth_cm] : v.shape === "cylinder" ? [v.diameter_cm] : v.shape === "sphere" ? [v.diameter_cm] : [v.width_cm, v.height_cm, v.depth_cm, v.topDepth_cm];
  const least = Math.min(...sizes.filter((x) => x > 0));
  return Number.isFinite(least) ? Math.max(0, Math.floor((least * 10 - 10) / 2)) : 100;
}

/**
 * The cabinet in another shape. A car wedge's top must be shallower than its bottom: a top depth
 * left over from before (or a box made slimmer since) gave a wedge that "can't be built as entered",
 * so it takes two thirds of the depth then.
 */
export function withShape(v: AppState["volume"], shape: AppState["volume"]["shape"]): AppState["volume"] {
  if (shape === "wedge" && !(v.topDepth_cm < v.depth_cm)) return { ...v, shape, topDepth_cm: Math.round(((v.depth_cm * 2) / 3) * 10) / 10 };
  return { ...v, shape };
}

/**
 * The cabinet in another shape, keeping the box's net volume (#1251): the outside is resized to
 * hold it (the new shape scaled as a whole). It used to keep the outside size, so the box's volume
 * silently followed the shape. The outside as it was when no size holds the volume.
 */
export function reshape(s: AppState, shape: AppState["volume"]["shape"]): AppState["volume"] {
  const next = withShape(s.volume, shape);
  if (shape === s.volume.shape) return next;
  const d = linkedDesign(s);
  const keep = volumeFor(s, d).net_l;
  // Scaled by the new shape's own volume, as the calculator works it out: not the one-cabinet
  // solver's, which works out a side of its own while the size is being scaled (#1604: a speaker
  // that had been a multi-way kept the solver's setting, and a 125.7 L tube became a 223 × 337 cm box).
  return dimensionsFor({ ...solverOff(s), volume: next }, d, keep, "keep", false) ?? next;
}

/** The project with the one-cabinet solver's free side left out (so no space is solved). */
function solverOff(s: AppState): AppState {
  const cab = s.speaker?.cabinet;
  if (!cab?.solve) return s;
  const { solve: _solve, ...rest } = cab;
  return { ...s, speaker: { ...s.speaker, cabinet: rest } };
}

/**
 * A speaker of two or more ways is built as a Box (#1493): its diffraction and its one cabinet are
 * worked out for a box only. Any other shape becomes a box holding the same net volume.
 */
export function boxForMultiWay(s: AppState): AppState {
  if (s.volume.shape === "box" || wayCount(s) < 2) return s;
  return { ...s, volume: reshape(s, "box") };
}
