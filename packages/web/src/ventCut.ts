/**
 * A box's port row and PR groups as the cut list is asked for them (#1065): each one's wall and,
 * on a side, the top or the bottom, its typed centre (mm, the wall's own outside frame, as the
 * cut list takes it). Front and back rows are laid out by Build (preview3d, chamber.ts), which
 * reads the typed centre itself (`frontRowAt`).
 */
import type { AskedWall, RowAt } from "@sbg/engine";
import type { DesignState, VentPlace } from "./state.ts";

const placeOf = (d: DesignState, g: number): VentPlace | undefined => {
  if (d.kind === "pr") return g > 0 ? (d.extra[g - 1]?.vent ?? d.vent) : d.vent;
  if (d.kind === "vented") return d.vent;
  return undefined;
};

/** The cut list's `on` for a box's port row (g 0) or PR group g. A slot goes on the front or the back only (D12). */
export function cutWallOf(d: DesignState | null | undefined, g = 0): AskedWall | undefined {
  if (!d || (d.kind !== "vented" && d.kind !== "pr")) return undefined;
  const w = placeOf(d, g)?.wall;
  if (!w || w === "front") return undefined;
  if (d.kind === "vented" && d.shape === "slot") return w === "back" ? "back" : undefined;
  return w;
}

/** The cut list's `at` for a row on a side, the top or the bottom (mm); undefined elsewhere or when nothing is typed. */
export function cutAtOf(d: DesignState | null | undefined, g = 0): RowAt | undefined {
  if (!d) return undefined;
  const p = placeOf(d, g);
  const w = cutWallOf(d, g);
  if (!p || !w || w === "back" || (p.x_cm === undefined && p.y_cm === undefined)) return undefined;
  return { ...(p.x_cm !== undefined ? { x: p.x_cm * 10 } : {}), ...(p.y_cm !== undefined ? { y: p.y_cm * 10 } : {}) };
}

/**
 * A front or back row's typed centre (mm from the outside left as seen from the front, and from the
 * top); the back's from-left is typed as seen from behind (D15), so it's mirrored here. With `on`,
 * only for a row that is on that wall.
 */
export function frontRowAt(d: DesignState | null | undefined, g: number, W: number, on?: "front" | "back"): { x?: number; y?: number } | undefined {
  if (!d) return undefined;
  const p = placeOf(d, g);
  if (!p || (p.wall !== "front" && p.wall !== "back") || (p.x_cm === undefined && p.y_cm === undefined)) return undefined;
  // A row Build moved to the other face keeps Build's place there (U2): the typed centre is for its own wall.
  if (on && on !== p.wall) return undefined;
  return { ...(p.x_cm !== undefined ? { x: p.wall === "back" ? W - p.x_cm * 10 : p.x_cm * 10 } : {}), ...(p.y_cm !== undefined ? { y: p.y_cm * 10 } : {}) };
}

/** The cut list's PR groups with each one's wall and typed centre. */
export function cutGroups<G extends { count: number; cutout: number }>(d: DesignState | null | undefined, groups: G[]): (G & { on?: AskedWall; at?: RowAt })[] {
  return groups.map((g, k) => {
    const on = cutWallOf(d, k);
    const at = cutAtOf(d, k);
    return { ...g, ...(on ? { on } : {}), ...(at ? { at } : {}) };
  });
}
