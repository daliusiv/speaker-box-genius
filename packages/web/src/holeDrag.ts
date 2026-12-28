/** Dragging a port row or PR group across the face it's cut in (#1065): Build's Front, Back and Side views. */
import { useRef, type PointerEvent, type RefObject } from "react";
import { linkedDesign } from "./sim.ts";
import { canonical } from "./speaker.ts";
import { track } from "./telemetry.ts";
import { shownPlaceOf, ventPlaceOf } from "./ventPlace.ts";
import type { AppState, VentWall } from "./state.ts";
import type { VentPatch } from "./VentPlaceFields.tsx";

/** Half-centimetre steps, as drivers move. */
export const half = (x: number) => Math.round(x * 2) / 2;

/**
 * Drag a hole row of the lowest way's (or a 1-way) box across the face it's cut in: the row's
 * centre moves with the pointer, in the face's own frame (the drawing's axes: right and down).
 * A port is drawn as an outline, so the drawings give it `pointerEvents="all"` while it can be dragged:
 * a press in its middle takes hold of it too (#1820).
 * `along` "height" (#1836, a hole on the front or back dragged in the Side section): only From top
 * moves; From left stays as it is, typed or worked out.
 * `onVent` gets a start, then holds at most every 150 ms (one undo step per drag).
 */
export function useHoleDrag(svg: RefObject<SVGSVGElement | null>, project: AppState, wall: VentWall | "side", onVent: ((patch: VentPatch, way: number, gesture: "start" | "hold") => void) | undefined) {
  const drag = useRef<{ g: number; wall: VentWall; x0: number; y0: number; cx: number; cy: number; typedX: number | undefined; along: "face" | "height"; sent: number; moved: boolean; last: { x: number; y: number } | null } | null>(null);
  const toCm = (e: PointerEvent) => {
    const el = svg.current!;
    const r = el.getBoundingClientRect();
    const vb = el.viewBox.baseVal;
    return { x: vb.x + ((e.clientX - r.left) / r.width) * vb.width, y: vb.y + ((e.clientY - r.top) / r.height) * vb.height };
  };
  const send = (d: NonNullable<typeof drag.current>) => {
    if (!d.last || !onVent) return;
    onVent({ g: d.g, vent: { wall: d.wall, ...(d.along === "face" ? { x_cm: d.last.x } : d.typedX !== undefined ? { x_cm: d.typedX } : {}), y_cm: d.last.y } }, 0, d.moved ? "hold" : "start");
    if (!d.moved) track("build_option", { option: "vent_xy" });
    d.moved = true;
    d.sent = performance.now();
  };
  const down = (g: number, along: "face" | "height" = "face") => (e: PointerEvent) => {
    const d = linkedDesign(canonical(project));
    const at = d ? shownPlaceOf(project, d, g) : null;
    if (!at || !onVent) return;
    e.preventDefault();
    e.stopPropagation();
    // The drawing, not the hole: a bent port is drawn as another element once its legs find no room.
    svg.current?.setPointerCapture?.(e.pointerId);
    const p = toCm(e);
    // Moved by Build to another wall: the From left typed for the asked one says nothing here.
    const asked = ventPlaceOf(d!, g);
    const typedX = asked.wall === at.wall ? asked.x_cm : undefined;
    drag.current = { g, wall: wall === "side" ? at.wall : wall, x0: p.x, y0: p.y, cx: at.x_cm, cy: at.y_cm, typedX, along, sent: 0, moved: false, last: null };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toCm(e);
    d.last = { x: Math.max(0, half(d.cx + p.x - d.x0)), y: Math.max(0, half(d.cy + p.y - d.y0)) };
    if (performance.now() - d.sent > 150) send(d);
  };
  const up = () => {
    const d = drag.current;
    if (d && d.last) send(d);
    drag.current = null;
  };
  return { down, move, up, active: !!onVent };
}

