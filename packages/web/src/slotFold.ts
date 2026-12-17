/** The slot fold the cut list makes (#776), for the calculator's box. Own module: chamber.ts and sim.ts both need it. */
import { foldFor, type SlotFold } from "@sbg/engine";
import { boxVolumeOf } from "./speaker.ts";
import type { AppState, DesignState } from "./state.ts";

/** The design the volume calculator's box is built for. */
const linked = (s: AppState) => s.designs.find((d) => d.id === s.volume.link);

/**
 * A ported design's slot folded along the walls of the calculator's box (a plain box, one slot
 * longer than the box is deep: the cut list's rule), or null. Board thickness: the box's walls,
 * as the cut list cuts them.
 */
export function slotFoldOf(s: AppState, d: DesignState | undefined): SlotFold | null {
  if (d?.kind !== "vented" || d.shape !== "slot") return null;
  const v = boxVolumeOf(s);
  if (v.shape !== "box" || !(v.wall_mm > 0)) return null;
  const t = v.wall_mm;
  const inside = { width: v.width_cm * 10 - 2 * t, height: v.height_cm * 10 - 2 * t, depth: v.depth_cm * 10 - 2 * t };
  return foldFor(inside, { width: d.slotWidth_cm * 10, height: d.slotHeight_cm * 10 }, d.count, d.length_cm * 10, t);
}

/** The fold of the slot in the box Build is built for (the linked design's), or null. */
export const linkedSlotFold = (s: AppState): SlotFold | null => slotFoldOf(s, linked(s));
