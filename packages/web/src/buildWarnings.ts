import { boxCutOf } from "./preview3d.ts";
import type { AppState } from "./state.ts";

/**
 * What the build still has to settle (#777): the cut list's warnings for the box the volume
 * calculator builds (a port that doesn't fit, cutouts that overlap…), for the forum image and
 * posts. Empty for other shapes.
 */
export function openBuildWarnings(state: AppState): string[] {
  if (state.volume.shape !== "box") return [];
  try {
    return boxCutOf(state)?.warnings ?? [];
  } catch {
    return [];
  }
}
