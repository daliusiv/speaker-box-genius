import {
  baffleHolesOf,
  sideHoleCuts,
  buildBoxPanels,
  buildWedgePanels,
  freecadMacro,
  freecadShapeMacro,
  chamberPanels,
  layoutBaffleHoles,
  type ChamberSpec,
  type CutList,
  type PanelInput,
  type SolidPanel,
} from "@sbg/engine";
import { shapeOf, wedgeDimsOf } from "./sim.ts";
import type { AppState } from "./state.ts";
import type { PlacedHole } from "./chamber.ts";

/** A name safe for a file. */
export const macroFileName = (name: string) => `${name.replace(/[^\w.-]+/g, " ").trim() || "speaker-box"}.FCMacro`;

/**
 * The volume calculator's enclosure as a FreeCAD macro. Boxes and car wedges come panel by panel
 * (with the cut list's round baffle holes), cylinders, spheres and tapered boxes as primitives.
 * A message instead when the shape can't be modelled as entered.
 */
export function freecadFor(
  v: AppState["volume"],
  cut: CutList | null,
  name: string,
  /** One cabinet: every hole where Layout puts it, and the chambers inside (box shape only). */
  cab?: { holes: PlacedHole[]; chambers: ChamberSpec[]; notes: string[] } | null,
  /** A box's slot port walls and dividers, as the 3D view draws them (boxInsidePieces). */
  inside: SolidPanel[] = [],
  /** How many speakers are built (#1127): the macro models one cabinet and says so in its header. */
  speakers = 1,
): { text: string; fileName: string } | string {
  try {
    if (v.shape === "box" || v.shape === "wedge") {
      const p: PanelInput =
        v.shape === "wedge"
          ? { ...wedgeDimsOf(v), slope: v.slope, joinery: v.joinery }
          : { width: v.width_cm * 10, height: v.height_cm * 10, topDepth: v.depth_cm * 10, bottomDepth: v.depth_cm * 10, wall: v.wall_mm };
      const { holes, skipped } = cut ? baffleHolesOf(cut) : { holes: [], skipped: [] };
      const placed = v.shape === "box" && cab;
      const input = {
        ...p,
        holes: placed
          ? cab.holes.filter((h) => h.on === "front" && !h.slot).map((h) => ({ kind: h.kind, diameter: h.diameter, at: p.height - h.y - p.wall, z: h.x }))
          : layoutBaffleHoles(p, holes),
      };
      const set =
        v.shape === "wedge"
          ? buildWedgePanels(input)
          : buildBoxPanels({ width: p.width, height: p.height, depth: p.bottomDepth, wall: p.wall, holes: input.holes });
      if (v.shape === "box") set.panels.push(...inside);
      // PRs or ports on the sides (#775): cut in the side panels (Layout places only the front and back).
      if (v.shape === "box" && cut) {
        for (const c of sideHoleCuts(cut, { width: p.width, height: p.height, depth: p.bottomDepth })) {
          const panel = set.panels.find((x) => x.role === "side" && (c.side === "left" ? x.z0 < p.width / 2 : x.z0 >= p.width / 2));
          if (panel) (panel.holes ??= []).push(c.hole);
        }
      }
      if (placed) for (const c of cab.chambers) set.panels.push(...chamberPanels(c, { width: p.width, height: p.height, depth: p.bottomDepth, wall: p.wall }));
      const notes = [
        ...(v.shape === "box" ? ["Built like the car wedge: the sides cover the outside (the cut list puts the front and back over everything instead); same inside."] : []),
        ...(placed
          ? ["Holes are where Layout puts the drivers; the chambers' walls are in the group too (inside the cavity)."]
          : holes.length
            ? ["Holes are laid out evenly on the baffle: move them to suit before cutting."]
            : []),
        ...(placed ? cab.notes : []),
        ...(placed ? cab.holes.filter((h) => h.on === "back" || h.slot).map((h) => `${h.kind === "port" ? "Port" : "Passive radiator"} ${h.slot ? "slot" : "hole"}${h.on === "back" ? " on the back" : ""}: not cut in the model.`) : []),
        ...skipped.map((s) => s.charAt(0).toUpperCase() + s.slice(1) + "."),
        ...pairNote(speakers),
      ];
      return { text: freecadMacro(set, { name, notes }), fileName: macroFileName(name) };
    }
    const shape = shapeOf(v);
    if (shape.kind === "box" || shape.kind === "wedge") return "Not a shape FreeCAD export covers.";
    return { text: freecadShapeMacro(shape, v.wall_mm, { name }), fileName: macroFileName(name) };
  } catch (e) {
    return `Can't model this shape as entered: ${(e as Error).message}`;
  }
}

/** The macro's header line for more than one speaker (#1127): it models one cabinet. */
export const pairNote = (speakers: number): string[] => (speakers > 1 ? [`One cabinet, for ${speakers} speakers: build it ${speakers === 2 ? "twice" : `${speakers} times`}.`] : []);

/** Save the macro as a file. */
export function downloadMacro(m: { text: string; fileName: string }) {
  const url = URL.createObjectURL(new Blob([m.text], { type: "text/x-python" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = m.fileName;
  a.click();
  URL.revokeObjectURL(url);
}
