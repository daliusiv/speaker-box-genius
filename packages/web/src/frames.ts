/**
 * Drivers' frames on the cabinet's front (#836): two frames that touch (two ways, or a way's
 * two drivers), or a frame past the front's edge. Frame sizes from the database or estimated
 * (driverMechanics.ts); placements as Build lays them out.
 */
import { clearanceNeeded, reachBehindBaffle, type DriverShape } from "@sbg/engine";
import { mountOf, shapeOfWay, type Mechanics } from "./driverMechanics.ts";
import type { AppState } from "./state.ts";

export interface FrameClash {
  way: number;
  /** The other way whose frame it touches (the same way: its two drivers). */
  other?: number;
  /** Or the front's edge it runs past. */
  edge?: "top" | "bottom" | "left" | "right";
  by_cm: number;
}

export function frameClashes(
  ways: readonly { placement: { x_cm: number; y_cm: number; spacing_cm: number }; drivers: number }[],
  views: readonly AppState[],
  W: number,
  H: number,
  mech: ReadonlyMap<string, Mechanics | null>,
): FrameClash[] {
  const circles = ways.flatMap((w, k) => {
    const view = views[k];
    if (!view) return [];
    const shape = shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null);
    const r = ("d" in shape.frame ? shape.frame.d : Math.max(shape.frame.w, shape.frame.h)) / 20;
    const p = w.placement;
    const dy = w.drivers > 1 ? p.spacing_cm / 2 : 0;
    return (w.drivers > 1 ? [p.y_cm - dy, p.y_cm + dy] : [p.y_cm]).map((y) => ({ way: k, x: p.x_cm, y, r }));
  });
  const out: FrameClash[] = [];
  const round = (x: number) => Math.round(x * 10) / 10;
  for (let a = 0; a < circles.length; a++) {
    const c = circles[a]!;
    const over: [FrameClash["edge"], number][] = [
      ["top", c.r - c.y],
      ["bottom", c.y + c.r - H],
      ["left", c.r - c.x],
      ["right", c.x + c.r - W],
    ];
    const worst = over.reduce((p, q) => (q[1] > p[1] ? q : p));
    if (worst[1] > 0.05 && !out.some((o) => o.way === c.way && o.edge)) out.push({ way: c.way, edge: worst[0]!, by_cm: round(worst[1]) });
    for (let b = a + 1; b < circles.length; b++) {
      const d = circles[b]!;
      const by = c.r + d.r - Math.hypot(c.x - d.x, c.y - d.y);
      if (by > 0.05 && !out.some((o) => o.way === c.way && o.other === d.way)) out.push({ way: c.way, other: d.way, by_cm: round(by) });
    }
  }
  return out;
}

/** A driver's motor too close to what's behind it (#837): the gap and what it needs (mm). */
export interface Clearance {
  way: number;
  gap_mm: number;
  need_mm: number;
  /** What's behind it: the cabinet's back, the way's own chamber wall, or (a bandpass box's driver on the divider) the floor. */
  behind: "back" | "chamber" | "floor";
  vented: boolean;
}

/**
 * Room behind each way's motor: `room_mm` is the inside depth from the front's inner face to
 * what's behind the driver. Less than 10 mm (25 mm with a vented pole, decision 5) is a clearance issue.
 */
export function clearances(rows: readonly { way: number; shape: DriverShape; mount: ReturnType<typeof mountOf>; room_mm: number; behind: Clearance["behind"] }[]): Clearance[] {
  const out: Clearance[] = [];
  for (const r of rows) {
    const gap = Math.round(r.room_mm - reachBehindBaffle(r.shape, r.mount));
    const need = clearanceNeeded(r.shape);
    if (gap < need) out.push({ way: r.way, gap_mm: gap, need_mm: need, behind: r.behind, vented: r.shape.ventedPole });
  }
  return out;
}
