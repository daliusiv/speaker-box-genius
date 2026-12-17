/**
 * What the volume calculator takes off a design's box, apart from the simulation (sim.ts) so the
 * one-cabinet solver (sections.ts) can use it without an import cycle.
 */
import { foldDisplacement, type Shape, type VolumeInput } from "@sbg/engine";
import { slotFoldOf } from "./slotFold.ts";
import { boxVolumeOf } from "./speaker.ts";
import type { AppState, DesignState, PrDesign } from "./state.ts";

export const prTotal = (d: PrDesign) => d.count + d.extra.reduce((n, g) => n + g.count, 0);

export function shapeOf(v: AppState["volume"]): Shape {
  switch (v.shape) {
    case "box":
      return { kind: "box", width_cm: v.width_cm, height_cm: v.height_cm, depth_cm: v.depth_cm };
    case "cylinder":
      return {
        kind: "cylinder",
        diameter_cm: v.diameter_cm,
        length_cm: v.height_cm,
        ...(typeof v.capWall_mm === "number" && Number.isFinite(v.capWall_mm) && v.capWall_mm >= 0 ? { capWall_mm: v.capWall_mm } : {}),
      };
    case "sphere":
      return { kind: "sphere", diameter_cm: v.diameter_cm };
    case "wedge":
      return {
        kind: "wedge",
        width_cm: v.width_cm,
        height_cm: v.height_cm,
        topDepth_cm: v.topDepth_cm,
        bottomDepth_cm: v.depth_cm,
        ...(v.slopeWall_mm !== null && v.slopeWall_mm > 0 ? { slopeWall_mm: v.slopeWall_mm } : {}),
        ...(v.lip_cm > 0 ? { lip_cm: v.lip_cm } : {}),
      };
    case "frustum":
      return {
        kind: "frustum",
        bottomWidth_cm: v.width_cm,
        bottomDepth_cm: v.depth_cm,
        topWidth_cm: v.topWidth_cm,
        topDepth_cm: v.topDepth_cm,
        height_cm: v.height_cm,
      };
  }
}

/**
 * What the volume calculator takes off a design's box, without the chambers (the one cabinet's
 * solver sizes each way's space from it: sections.ts).
 */
export function volumeInputOf(s: AppState, d: DesignState | undefined): VolumeInput {
  // One cabinet with a sealed space below the woofer's box: the box above the divider.
  const v = boxVolumeOf(s);
  const fold = slotFoldOf(s, d);
  return {
    shape: shapeOf(v),
    wall_mm: v.wall_mm,
    drivers: { count: s.drivers * (s.isobaric ? 2 : 1), displacement_l: v.driverDisp_l },
    passiveRadiators:
      d?.kind === "pr"
        ? { count: prTotal(d), displacement_l: v.prDisp_l }
        : d?.kind === "bandpass" && d.order !== "4" && d.rearOpening === "pr"
          ? { count: d.rearPrs.reduce((n, g) => n + g.count, 0), displacement_l: v.prDisp_l }
          : undefined,
    ports:
      d?.kind === "bandpass" && d.order !== "4" && d.rearOpening === "port"
        ? {
            count: d.rear.count,
            length_cm: d.rear.length_cm,
            wall_mm: v.portWall_mm,
            innerDiameter_cm: d.rear.diameter_cm,
            slot: d.rear.shape === "slot" ? { width_cm: d.rear.slotWidth_cm, height_cm: d.rear.slotHeight_cm } : undefined,
          }
        : d?.kind === "vented"
        ? {
            count: d.count,
            length_cm: d.length_cm,
            wall_mm: v.portWall_mm,
            innerDiameter_cm: d.diameter_cm,
            slot: d.shape === "slot" ? { width_cm: d.slotWidth_cm, height_cm: d.slotHeight_cm } : undefined,
            ...(fold ? { folded_l: foldDisplacement(fold) } : {}),
          }
        : undefined,
    bracing_pct: v.bracing_pct,
    other_l: v.other_l,
  };
}
