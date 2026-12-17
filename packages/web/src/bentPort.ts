/**
 * A round port bent once (#1113): two straight legs joined by a 90° elbow. The length that tunes
 * is the centre line (the lumped port, as for a folded slot: the bend is not modelled), so Fb is
 * the same as for the straight port of that length.
 *
 * Leg 1 runs straight in from the port's wall; leg 2 runs along the longer of the other two
 * inside dimensions. As the straight-port check (portRoom_cm), each leg keeps one port diameter
 * of air at its end: leg 1 to the opposite wall (the elbow turns there), leg 2 at the open end.
 */

/** The port's wall, as Build places it: front, back, a side, the top or the bottom. */
export type PortWall = "front" | "back" | "left" | "right" | "sides" | "top" | "bottom";

export interface BentLegs {
  /** From the wall to the elbow's centre (cm). */
  leg1_cm: number;
  /** From the elbow's centre to the open end (cm). */
  leg2_cm: number;
  /** The inside dimension leg 1 runs along, and leg 2's. */
  along1: "depth" | "width" | "height";
  along2: "depth" | "width" | "height";
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * The two legs of a bent round port of `length_cm` (centre line) and `diameter_cm` in a box of
 * these inside sizes (cm), or null when it doesn't fit even bent once. Leg 1 ends at the elbow,
 * whose outside stays 1 cm off the far wall; leg 2 runs from the hole's place on its dimension
 * (`start_cm` from the top, or the left, inside; the middle when not known) towards the farther
 * wall and keeps one diameter of air at its open end, as a straight port does.
 */
export function bentLegs(inside: { w: number; h: number; d: number }, wall: PortWall, diameter_cm: number, length_cm: number, start_cm?: { width?: number; height?: number; depth?: number }): BentLegs | null {
  if (!(diameter_cm > 0) || !(length_cm > 0)) return null;
  const dims = { width: inside.w, height: inside.h, depth: inside.d };
  const along1: BentLegs["along1"] = wall === "left" || wall === "right" || wall === "sides" ? "width" : wall === "top" || wall === "bottom" ? "height" : "depth";
  const others = (["height", "width", "depth"] as const).filter((x) => x !== along1);
  const along2 = dims[others[0]!] >= dims[others[1]!] ? others[0]! : others[1]!;
  const span = dims[along2];
  const start = Math.min(Math.max(start_cm?.[along2] ?? span / 2, diameter_cm / 2), span - diameter_cm / 2);
  const room1 = dims[along1] - diameter_cm / 2 - 1;
  const room2 = Math.max(start, span - start) - diameter_cm;
  const min = diameter_cm;
  if (room1 < min || room2 < min) return null;
  let leg2 = Math.min(room2, length_cm - min);
  let leg1 = length_cm - leg2;
  if (leg1 > room1) return null;
  if (leg2 < min) {
    leg2 = min;
    leg1 = length_cm - min;
    if (leg1 < min || leg1 > room1) return null;
  }
  return { leg1_cm: r1(leg1), leg2_cm: r1(length_cm - r1(leg1)), along1, along2 };
}

/** The inside of a box volume (cm), or of a cube of `vb_l` when there's no cabinet. */
export function insideOf(volume: { shape: string; width_cm: number; height_cm: number; depth_cm: number; wall_mm: number } | null, vb_l: number): { w: number; h: number; d: number } {
  if (volume && volume.shape === "box") {
    const t = volume.wall_mm / 10;
    return { w: volume.width_cm - 2 * t, h: volume.height_cm - 2 * t, d: volume.depth_cm - 2 * t };
  }
  const c = Math.cbrt(vb_l * 1000);
  return { w: c, h: c, d: c };
}

/** A typed hole centre (outside cm from the top and the left) as leg 2's start inside the walls; untyped: the middle. */
export function bentStartOf(vent: { x_cm?: number; y_cm?: number } | undefined, wall_mm: number): { width?: number; height?: number } {
  const t = wall_mm / 10;
  return { ...(vent?.y_cm !== undefined ? { height: vent.y_cm - t } : {}), ...(vent?.x_cm !== undefined ? { width: vent.x_cm - t } : {}) };
}
