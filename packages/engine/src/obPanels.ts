/**
 * An open baffle as built (#874): the board with its driver cutouts and, for a U- or H-frame, the
 * two side walls it's glued between. Panels for the 3D view (same frame as panels.ts: x = depth,
 * the front at x = depth, y up from the bottom, z across from the left) and the cut list. mm.
 */
import type { CutList, Hole, Panel } from "./cutlist.ts";
import type { PanelHole, PanelSet, SolidPanel } from "./panels.ts";
import type { Vec2 } from "./wedge.ts";

export interface ObBuild {
  frame: "flat" | "h" | "u";
  /** Outside width and height of the board (the frame's, with its walls). */
  width: number;
  height: number;
  /** Front edge to back edge of a U/H frame (a flat board is its own thickness). */
  depth: number;
  thickness: number;
  /** Driver cutouts on the board: centre from the outside left and top (mm). */
  holes: { name: string; diameter: number; x: number; y: number }[];
}

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Where the board sits, front to back: x0..x1 (mm, the front at x = depth). */
export function obBoardAt(o: Pick<ObBuild, "frame" | "depth" | "thickness">): { x0: number; x1: number; depth: number } {
  const t = o.thickness;
  const D = o.frame === "flat" ? t : Math.max(o.depth, t);
  if (o.frame === "h") return { x0: (D - t) / 2, x1: (D + t) / 2, depth: D };
  return { x0: D - t, x1: D, depth: D };
}

/** The open baffle's panels: the board (between the side walls of a U/H frame) and the walls. */
export function obPanels(o: ObBuild): PanelSet {
  const { width: W, height: H, thickness: t } = o;
  if (!(W > 0) || !(H > 0) || !(t > 0)) throw new RangeError("The board needs a width, a height and a thickness.");
  const walls = o.frame !== "flat";
  if (walls && !(W > 2 * t)) throw new RangeError("The board is narrower than its two side walls.");
  const { x0, x1, depth: D } = obBoardAt(o);
  const z0 = walls ? t : 0, z1 = walls ? W - t : W;
  const holes: PanelHole[] = o.holes.map((h) => ({ kind: "driver", diameter: h.diameter, center: [x1, H - h.y, h.x], normal: [1, 0, 0] }));
  const panels: SolidPanel[] = [
    { id: "ob-board", name: "Board", role: "baffle", profile: rect(x0, 0, x1, H), axis: "z", z0, z1, thickness: t, blank: { a: Math.max(H, z1 - z0), b: Math.min(H, z1 - z0) }, holes },
  ];
  if (walls)
    for (const [id, a, b] of [
      ["ob-side-left", 0, t],
      ["ob-side-right", W - t, W],
    ] as const)
      panels.push({ id, name: "Side wall", role: "side", profile: rect(0, 0, D, H), axis: "z", z0: a, z1: b, thickness: t, blank: { a: Math.max(H, D), b: Math.min(H, D) } });
  const outer = rect(0, 0, D, H);
  // No air of its own: an open baffle has no cavity (a zero-size one keeps PanelSet's shape).
  return { panels, cavity: { profile: rect(x0, 0, x0, 0), z0: 0, z1: 0 }, outer, outerVolume: W * H * D, innerVolume: 0, slope: "front", joinery: "butt" };
}

/** The open baffle's cut list: the board, the side walls, the driver cutouts with their places. */
export function obCutList(o: ObBuild): CutList {
  const set = obPanels(o);
  const r = Math.round;
  const panels: Panel[] = [];
  const board = set.panels[0]!;
  const walls = o.frame !== "flat";
  panels.push({ name: walls ? "Board (between the side walls)" : "Board", qty: 1, a: board.blank.a, b: board.blank.b });
  if (walls) {
    const w = set.panels[1]!;
    panels.push({ name: "Side walls", qty: 2, a: w.blank.a, b: w.blank.b, note: o.frame === "h" ? `board glued in mid-way, ${r(obBoardAt(o).x0)} mm from the back edge` : "board glued in at the front edge" });
  }
  // Centres on the board: across from its own left edge (inside the walls) and down from the top.
  const off = walls ? o.thickness : 0;
  const holes: Hole[] = o.holes.map((h) => ({ name: `${h.name} cutout`, qty: 1, diameter: h.diameter, where: `Board, centre ${r(h.x - off)} mm from its left edge, ${r(h.y)} mm from the top`, wall: "front", at: [{ x: r(h.x), y: r(h.y) }] }));
  const warnings: string[] = [];
  for (const h of o.holes) {
    const left = h.x - h.diameter / 2 - off, right = o.width - off - (h.x + h.diameter / 2), top = h.y - h.diameter / 2, bottom = o.height - (h.y + h.diameter / 2);
    if (Math.min(left, right, top, bottom) < 0) warnings.push(`The ${h.name.toLowerCase()} cutout runs off the board: move it or make the board bigger.`);
  }
  const area = panels.reduce((s, p) => s + p.qty * p.a * p.b, 0);
  return { panels, holes, inside: { width: 0, height: 0, depth: 0 }, area_m2: area / 1e6, warnings, notes: [] };
}
