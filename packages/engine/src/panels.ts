/**
 * Panel table: every piece of wood in a box as a prism, plus the air inside. The one shared
 * description of how a box is built, for the cut list, CAD export and 3D previews.
 *
 * Coordinate frame (all lengths mm):
 *   x  depth, from the outside of the back towards the front
 *   y  height, from the outside of the bottom up
 *   z  width, from the outside of the left side (seen from the front) to the right
 * Origin at the outer bottom-back-left corner. Every panel is a side-view polygon (x, y),
 * counter-clockwise, extruded along z from z0 to z1. One entry per physical piece.
 *
 * Joinery: the two sides cover the whole outside profile (they "capture" everything); top,
 * bottom, back and baffle are W − 2T wide between them. Butt joints: top and bottom run to the
 * back's outside face, the back fits between them, the sloped baffle sits between top and
 * bottom with its top and bottom edges bevelled at φ (a parallelogram in section). Mitred:
 * every top/bottom/back/baffle joint runs from the outside corner to the inside corner.
 *
 * A lip (an upright strip under the slope, `lip` > 0): it stands on the bottom for butt
 * joints (the bottom runs to the front) and is mitred to it otherwise; its joint with the
 * sloped baffle always runs from the outside corner to the inside one (wedge.ts).
 */

import { slopeWallOf, wedgeGeometry, type Vec2, type WedgeDims, type WedgeJoinery, type WedgeSlope } from "./wedge.ts";

export type Vec3 = [number, number, number];

export type PanelRole = "side" | "top" | "bottom" | "back" | "front" | "baffle" | "chamber";

export interface PanelHole {
  kind: "driver" | "port" | "pr";
  /** Centre of the hole on the panel's outside face (mm). */
  center: Vec3;
  /** Unit normal pointing out of the box. */
  normal: Vec3;
  diameter: number;
  /** A rectangular opening (a slot port) instead of a round one: width across the panel, height up it. */
  slot?: { width: number; height: number };
}

/** A cut edge that is not square to the face. */
export interface PanelBevel {
  /** Which edge, by where it is in the box ("front", "top", …). */
  edge: string;
  /** Saw tilt from square (°). */
  angle: number;
  /** Which face is the longer one at this edge. */
  longPoint: "outer" | "inner";
}

export interface SolidPanel {
  id: string;
  name: string;
  role: PanelRole;
  /** Side-view polygon (x = depth, y = height), counter-clockwise (mm). */
  profile: Vec2[];
  axis: "z";
  z0: number;
  z1: number;
  /** Thickness square to the faces (mm). */
  thickness: number;
  /**
   * Rectangle to cut it from, longer side first (mm): the longer of its two faces by its width.
   * A bevelled piece is cut to this and then bevelled; a parallelogram baffle nests as its face.
   */
  blank: { a: number; b: number };
  holes?: PanelHole[];
  /** A piece inside the box (a chamber's wall): not part of the outer shell. */
  inside?: true;
  bevels?: PanelBevel[];
}

export interface PanelSet {
  panels: SolidPanel[];
  /** The air inside, as a prism like the panels. */
  cavity: { profile: Vec2[]; z0: number; z1: number };
  /** The outside of the box in side view (counter-clockwise). */
  outer: Vec2[];
  /** Outside and inside volumes (mm³). */
  outerVolume: number;
  innerVolume: number;
  slope: WedgeSlope;
  joinery: WedgeJoinery;
}

/** A hole to put on the baffle. */
export interface BaffleHole {
  kind: PanelHole["kind"];
  diameter: number;
  /** Centre, mm along the baffle's inside face from its bottom inside edge (default: the middle). */
  at?: number;
  /** Centre across the width, mm from the outside of the left side (default: the middle). */
  z?: number;
  slot?: PanelHole["slot"];
}

export interface PanelInput extends WedgeDims {
  /** Which panel slopes (default front). Ignored for a box. */
  slope?: WedgeSlope;
  /** Default butt. */
  joinery?: WedgeJoinery;
  holes?: BaffleHole[];
}

/** Signed area of a polygon (mm²): positive when counter-clockwise. */
export function polygonArea(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i]!;
    const [x1, y1] = p[(i + 1) % p.length]!;
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** Volume of a panel or the cavity (mm³). */
export const prismVolume = (x: { profile: Vec2[]; z0: number; z1: number }) => polygonArea(x.profile) * (x.z1 - x.z0);

const DEG = 180 / Math.PI;
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec2) => Math.hypot(a[0], a[1]);

/**
 * A top, bottom, back or baffle panel from its outside face edge a0 → a1 (counter-clockwise
 * round the box) and its inside face edge b0 → b1. Bevels come from the end joints a0–b0, a1–b1.
 */
function facePanel(id: string, name: string, role: PanelRole, a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2, ends: [string, string], z0: number, z1: number): SolidPanel {
  const e = sub(a1, a0);
  const L = len(e);
  const u: Vec2 = [e[0] / L, e[1] / L];
  const n: Vec2 = [-u[1], u[0]]; // inward (left of a counter-clockwise edge)
  const bevels: PanelBevel[] = [];
  for (const [k, a, b, sign] of [[0, a0, b0, 1], [1, a1, b1, -1]] as const) {
    const j = sub(b, a);
    const along = dot(j, u) * sign; // > 0: the inside face is shorter at this end
    const angle = Math.atan2(Math.abs(along), dot(j, n)) * DEG;
    if (angle > 1e-6) bevels.push({ edge: ends[k], angle, longPoint: along > 0 ? "outer" : "inner" });
  }
  const thickness = Math.abs(dot(sub(b0, a0), n));
  const face = Math.max(L, len(sub(b1, b0)));
  const w = z1 - z0;
  return {
    id,
    name,
    role,
    profile: [a0, a1, b1, b0],
    axis: "z",
    z0,
    z1,
    thickness,
    blank: { a: Math.max(face, w), b: Math.min(face, w) },
    ...(bevels.length ? { bevels } : {}),
  };
}

/**
 * Every panel of a single-slope wedge (or, with equal depths, a plain box) and its inside.
 * Throws a RangeError when the walls leave no inside or the top is deeper than the bottom.
 */
export function buildWedgePanels(p: PanelInput): PanelSet {
  const { width: W, height: H, topDepth: D1, bottomDepth: D2, wall: T } = p;
  const Tb = slopeWallOf(p);
  const g = wedgeGeometry(p);
  if (!(W > 2 * T) || !(H > 2 * T)) throw new RangeError("The walls leave no inside: check the width, height and wall.");
  if (D1 > D2) throw new RangeError("The top is deeper than the bottom.");
  if (!(g.insideTopDepth > 0)) throw new RangeError("The inside closes before the top.");
  const slope: WedgeSlope = p.slope ?? "front";
  const joinery: WedgeJoinery = p.joinery ?? "butt";
  const { s, k } = g;
  const zi0 = T, zi1 = W - T;

  const L = g.lip;
  if (L > 0 && !(g.insideLip > 0 && g.insideSlant > 0)) throw new RangeError("The lip must be taller than the wall and leave room for the slope.");
  // Built with the slope at the front, then mirrored (x → D2 − x) for a sloped back.
  type Quad = { id: string; role: PanelRole; a0: Vec2; a1: Vec2; b0: Vec2; b1: Vec2; ends: [string, string] };
  let quads: Quad[];
  let outerF: Vec2[], innerF: Vec2[];
  if (L > 0) {
    const yk = g.slopeFoot;
    const topIn: Vec2 = [D1 + s * T - Tb * k, H - T];
    outerF = [[0, 0], [D2, 0], [D2, L], [D1, H], [0, H]];
    innerF = [[T, T], [D2 - T, T], [D2 - T, yk], topIn, [T, H - T]];
    const lipBaffle: Quad = { id: "baffle", role: "baffle", a0: [D2, L], a1: joinery === "miter" ? [D1, H] : [D1 + s * T, H - T], b0: [D2 - T, yk], b1: topIn, ends: ["lip", "top"] };
    if (joinery === "miter") {
      quads = [
        { id: "bottom", role: "bottom", a0: [0, 0], a1: [D2, 0], b0: [T, T], b1: [D2 - T, T], ends: ["back", "front"] },
        { id: "lip", role: "front", a0: [D2, 0], a1: [D2, L], b0: [D2 - T, T], b1: [D2 - T, yk], ends: ["bottom", "top"] },
        lipBaffle,
        { id: "top", role: "top", a0: [D1, H], a1: [0, H], b0: topIn, b1: [T, H - T], ends: ["front", "back"] },
        { id: "back", role: "back", a0: [0, H], a1: [0, 0], b0: [T, H - T], b1: [T, T], ends: ["top", "bottom"] },
      ];
    } else {
      quads = [
        { id: "bottom", role: "bottom", a0: [0, 0], a1: [D2, 0], b0: [0, T], b1: [D2, T], ends: ["back", "front"] },
        { id: "lip", role: "front", a0: [D2, T], a1: [D2, L], b0: [D2 - T, T], b1: [D2 - T, yk], ends: ["bottom", "top"] },
        lipBaffle,
        { id: "top", role: "top", a0: [D1, H], a1: [0, H], b0: [D1 + s * T, H - T], b1: [0, H - T], ends: ["front", "back"] },
        { id: "back", role: "back", a0: [0, H - T], a1: [0, T], b0: [T, H - T], b1: [T, T], ends: ["top", "bottom"] },
      ];
    }
  } else if (joinery === "miter") {
    outerF = [[0, 0], [D2, 0], [D1, H], [0, H]];
    innerF = [[T, T], [D2 - s * T - Tb * k, T], [D1 + s * T - Tb * k, H - T], [T, H - T]];
    const [o0, o1, o2, o3] = outerF as [Vec2, Vec2, Vec2, Vec2];
    const [i0, i1, i2, i3] = innerF as [Vec2, Vec2, Vec2, Vec2];
    quads = [
      { id: "bottom", role: "bottom", a0: o0, a1: o1, b0: i0, b1: i1, ends: ["back", "front"] },
      { id: "baffle", role: "baffle", a0: o1, a1: o2, b0: i1, b1: i2, ends: ["bottom", "top"] },
      { id: "top", role: "top", a0: o2, a1: o3, b0: i2, b1: i3, ends: ["front", "back"] },
      { id: "back", role: "back", a0: o3, a1: o0, b0: i3, b1: i0, ends: ["top", "bottom"] },
    ];
  } else {
    outerF = [[0, 0], [D2, 0], [D1, H], [0, H]];
    innerF = [[T, T], [D2 - s * T - Tb * k, T], [D1 + s * T - Tb * k, H - T], [T, H - T]];
    quads = [
      { id: "bottom", role: "bottom", a0: [0, 0], a1: [D2, 0], b0: [0, T], b1: [D2 - s * T, T], ends: ["back", "front"] },
      { id: "baffle", role: "baffle", a0: [D2 - s * T, T], a1: [D1 + s * T, H - T], b0: [D2 - s * T - Tb * k, T], b1: [D1 + s * T - Tb * k, H - T], ends: ["bottom", "top"] },
      { id: "top", role: "top", a0: [D1, H], a1: [0, H], b0: [D1 + s * T, H - T], b1: [0, H - T], ends: ["front", "back"] },
      { id: "back", role: "back", a0: [0, H - T], a1: [0, T], b0: [T, H - T], b1: [T, T], ends: ["top", "bottom"] },
    ];
  }

  const rear = slope === "rear" && D1 < D2;
  const mx = (v: Vec2): Vec2 => (rear ? [D2 - v[0], v[1]] : v);
  // Mirroring flips the winding; reversing the edge (a1 → a0) restores counter-clockwise.
  const swapEnds = (e: [string, string]): [string, string] => [e[1], e[0]];
  const boxLike = D1 === D2;
  const names: Record<string, [string, PanelRole]> = rear
    ? { baffle: ["Back (sloped)", "back"], back: ["Baffle", "baffle"], lip: ["Back lip", "front"] }
    : { baffle: [boxLike ? "Baffle" : "Baffle (sloped)", "baffle"], back: ["Back", "back"], lip: ["Lip", "front"] };
  const panels: SolidPanel[] = [];
  const outer = rear ? [...outerF].reverse().map(mx) : outerF;
  panels.push(sidePanel("side-left", "Side", outer, 0, T, D2, H));
  panels.push(sidePanel("side-right", "Side", outer, W - T, W, D2, H));
  for (const q of quads) {
    const [name, role] = names[q.id] ?? [q.id === "top" ? "Top" : "Bottom", q.role];
    // In a sloped-back box the old "front"/"back" ends swap places.
    const ends = rear ? (q.ends.map((e) => (e === "front" ? "back" : e === "back" ? "front" : e)) as [string, string]) : q.ends;
    const panel = rear
      ? facePanel(name === "Baffle" ? "baffle" : q.id === "baffle" ? "back" : q.id, name, role, mx(q.a1), mx(q.a0), mx(q.b1), mx(q.b0), swapEnds(ends), zi0, zi1)
      : facePanel(q.id, name, role, q.a0, q.a1, q.b0, q.b1, ends, zi0, zi1);
    panels.push(panel);
  }
  const order = ["side-left", "side-right", "top", "bottom", "lip", "back", "baffle"];
  panels.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  // Holes on the baffle's outside face.
  const baffle = panels.find((x) => x.role === "baffle")!;
  if (p.holes?.length) {
    const th = g.theta / DEG;
    baffle.holes = p.holes.map((h): PanelHole => {
      const z = h.z ?? W / 2;
      const slot = h.slot ? { slot: h.slot } : {};
      if (rear) {
        const at = h.at ?? g.insideHeight / 2;
        return { kind: h.kind, diameter: h.diameter, center: [D2, T + at, z], normal: [1, 0, 0], ...slot };
      }
      const at = h.at ?? g.insideSlant / 2;
      // Inside face bottom edge (on the bottom, or the lip's top), up the slope by `at`, then out through the panel.
      const ix = D2 - s * (g.slopeFoot - L) - Tb * k - at * Math.cos(th);
      const iy = g.slopeFoot + at * Math.sin(th);
      const nx = Math.sin(th), ny = Math.cos(th);
      return { kind: h.kind, diameter: h.diameter, center: [ix + Tb * nx, iy + Tb * ny, z], normal: [nx, ny, 0], ...slot };
    });
  }

  const cavityProfile = rear ? [...innerF].reverse().map(mx) : innerF;
  const cavity = { profile: cavityProfile, z0: zi0, z1: zi1 };
  return {
    panels,
    cavity,
    outer,
    outerVolume: polygonArea(outer) * W,
    innerVolume: prismVolume(cavity),
    slope: rear ? "rear" : "front",
    joinery,
  };
}

function sidePanel(id: string, name: string, outer: Vec2[], z0: number, z1: number, D: number, H: number): SolidPanel {
  return { id, name, role: "side", profile: outer, axis: "z", z0, z1, thickness: z1 - z0, blank: { a: Math.max(D, H), b: Math.min(D, H) } };
}

/** A plain box (outside width × height × depth) as a panel table: the wedge with equal depths. */
export function buildBoxPanels(p: { width: number; height: number; depth: number; wall: number; joinery?: WedgeJoinery; holes?: BaffleHole[] }): PanelSet {
  return buildWedgePanels({ width: p.width, height: p.height, topDepth: p.depth, bottomDepth: p.depth, wall: p.wall, joinery: p.joinery, holes: p.holes });
}

/** A hole in a plain box built as the box cut list says (centre in outside coordinates, mm). */
export interface BoxHole {
  kind: PanelHole["kind"];
  diameter: number;
  /** Which panel (default the baffle). */
  on?: "baffle" | "back" | "left" | "right" | "top" | "bottom";
  /** Centre height from the outside bottom, and across from the outside of the left side (default: the middle). */
  y?: number;
  z?: number;
  /** On a side, the top or the bottom: centre's depth from the outside back (default: the middle); on the top or bottom `z` is across. */
  x?: number;
  slot?: PanelHole["slot"];
}

/**
 * A plain box as the box cut list (cutList) builds it: front (baffle) and back cover the full
 * outside width × height, top and bottom fit between them (full width), the sides fit inside
 * all four. Same frame and table as buildWedgePanels, so the 3D preview shows what the box's
 * build sheet tells you to cut. Throws a RangeError when the walls leave no inside.
 */
export function buildBoxCutPanels(p: { width: number; height: number; depth: number; wall: number; holes?: BoxHole[] }): PanelSet {
  const { width: W, height: H, depth: D, wall: T } = p;
  if (!(W > 2 * T) || !(H > 2 * T) || !(D > 2 * T) || !(T > 0)) throw new RangeError("The walls leave no inside: check the width, height, depth and wall.");
  const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const blank = (x: number, y: number) => ({ a: Math.max(x, y), b: Math.min(x, y) });
  const panels: SolidPanel[] = [
    { id: "side-left", name: "Side", role: "side", profile: rect(T, T, D - T, H - T), axis: "z", z0: 0, z1: T, thickness: T, blank: blank(H - 2 * T, D - 2 * T) },
    { id: "side-right", name: "Side", role: "side", profile: rect(T, T, D - T, H - T), axis: "z", z0: W - T, z1: W, thickness: T, blank: blank(H - 2 * T, D - 2 * T) },
    { id: "top", name: "Top", role: "top", profile: rect(T, H - T, D - T, H), axis: "z", z0: 0, z1: W, thickness: T, blank: blank(W, D - 2 * T) },
    { id: "bottom", name: "Bottom", role: "bottom", profile: rect(T, 0, D - T, T), axis: "z", z0: 0, z1: W, thickness: T, blank: blank(W, D - 2 * T) },
    { id: "back", name: "Back", role: "back", profile: rect(0, 0, T, H), axis: "z", z0: 0, z1: W, thickness: T, blank: blank(W, H) },
    { id: "baffle", name: "Front (baffle)", role: "baffle", profile: rect(D - T, 0, D, H), axis: "z", z0: 0, z1: W, thickness: T, blank: blank(W, H) },
  ];
  for (const h of p.holes ?? []) {
    const extra = h.slot ? { slot: h.slot } : {};
    if (h.on === "left" || h.on === "right") {
      const left = h.on === "left";
      const panel = panels.find((x) => x.id === (left ? "side-left" : "side-right"))!;
      (panel.holes ??= []).push({ kind: h.kind, diameter: h.diameter, center: [h.x ?? D / 2, h.y ?? H / 2, left ? 0 : W], normal: [0, 0, left ? -1 : 1], ...extra });
      continue;
    }
    if (h.on === "top" || h.on === "bottom") {
      const top = h.on === "top";
      const panel = panels.find((x) => x.id === h.on)!;
      (panel.holes ??= []).push({ kind: h.kind, diameter: h.diameter, center: [h.x ?? D / 2, top ? H : 0, h.z ?? W / 2], normal: [0, top ? 1 : -1, 0], ...extra });
      continue;
    }
    const back = h.on === "back";
    const panel = panels.find((x) => x.id === (back ? "back" : "baffle"))!;
    (panel.holes ??= []).push({ kind: h.kind, diameter: h.diameter, center: [back ? 0 : D, h.y ?? H / 2, h.z ?? W / 2], normal: [back ? -1 : 1, 0, 0], ...extra });
  }
  const outer = rect(0, 0, D, H);
  const cavity = { profile: rect(T, T, D - T, H - T), z0: T, z1: W - T };
  return { panels, cavity, outer, outerVolume: W * H * D, innerVolume: prismVolume(cavity), slope: "front", joinery: "butt" };
}

/** A chamber built inside a box (one cabinet): where it sits on the front and how it's closed. */
export interface ChamberSpec {
  name: string;
  shape: "shelf" | "box";
  /** Outside of the chamber on the front (mm from the cabinet's outside left and top) and its depth from the front's inside face. */
  outer: { x: number; y: number; w: number; h: number; d: number };
  /** Shelf: how many dividers (1 = the chamber is at the top or the bottom of the cabinet). */
  dividers: number;
  /** Box: sides against the cabinet's walls, closed by them (no board of its own); `outer` then ends at the wall's inside face. */
  open?: { top?: boolean; bottom?: boolean; left?: boolean; right?: boolean; back?: boolean };
  /** Box: its bottom board shared with the box below it, made to cover that box too (#1185): across (x, w) and depth from the front's inside face (d), mm. */
  bottomBoard?: { x: number; w: number; d: number };
}

/**
 * A chamber's walls as panels in a box's frame (x = depth from the back, y = height from the
 * bottom, z = across from the left), each flagged `inside`. Box inside the box: back, top and
 * bottom (its full width), sides between them; the cabinet's front closes it, and its walls close
 * the sides marked `open` (a mid at the top: the cabinet's top is the chamber's). Shelf: full-width,
 * full-depth dividers above and/or below it.
 */
export function chamberPanels(c: ChamberSpec, box: { width: number; height: number; depth: number; wall: number }): SolidPanel[] {
  const { width: W, height: H, depth: D, wall: T } = box;
  const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const blank = (x: number, y: number) => ({ a: Math.max(x, y), b: Math.min(x, y) });
  const yt = H - c.outer.y, yb = H - c.outer.y - c.outer.h;
  const id = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  if (c.shape === "box") {
    const { x, w, d } = c.outer;
    const front = D - T, back = D - T - d;
    const o = c.open ?? {};
    // Against the cabinet's back (`open.back`): no back board, and the other boards run to the back.
    const inner = o.back ? d : d - T;
    const b0 = o.back ? back : back + T;
    // Sides run between the top and bottom boards, or up to the cabinet's wall where there is none.
    const sy0 = o.bottom ? yb : yb + T, sy1 = o.top ? yt : yt - T;
    // A shared bottom board runs under the back: the back stands on it.
    const by = c.bottomBoard && !o.bottom ? yb + T : yb;
    const out: SolidPanel[] = o.back ? [] : [{ id: `${id}-back`, name: `${c.name} chamber: back`, role: "chamber", profile: rect(back, by, back + T, yt), axis: "z", z0: x, z1: x + w, thickness: T, blank: blank(w, yt - by), inside: true }];
    if (!o.top) out.push({ id: `${id}-top`, name: `${c.name} chamber: top`, role: "chamber", profile: rect(b0, yt - T, front, yt), axis: "z", z0: x, z1: x + w, thickness: T, blank: blank(w, inner), inside: true });
    const bb = c.bottomBoard;
    if (!o.bottom && bb) out.push({ id: `${id}-bottom`, name: `${c.name} chamber: bottom`, role: "chamber", profile: rect(front - bb.d, yb, front, yb + T), axis: "z", z0: bb.x, z1: bb.x + bb.w, thickness: T, blank: blank(bb.w, bb.d), inside: true });
    else if (!o.bottom) out.push({ id: `${id}-bottom`, name: `${c.name} chamber: bottom`, role: "chamber", profile: rect(b0, yb, front, yb + T), axis: "z", z0: x, z1: x + w, thickness: T, blank: blank(w, inner), inside: true });
    if (!o.left) out.push({ id: `${id}-side-left`, name: `${c.name} chamber: side`, role: "chamber", profile: rect(b0, sy0, front, sy1), axis: "z", z0: x, z1: x + T, thickness: T, blank: blank(sy1 - sy0, inner), inside: true });
    if (!o.right) out.push({ id: `${id}-side-right`, name: `${c.name} chamber: side`, role: "chamber", profile: rect(b0, sy0, front, sy1), axis: "z", z0: x + w - T, z1: x + w, thickness: T, blank: blank(sy1 - sy0, inner), inside: true });
    return out;
  }
  // Shelf: a divider where the chamber doesn't meet the cabinet's top or bottom.
  const atTop = c.outer.y <= T + 0.5;
  const atBottom = c.outer.y + c.outer.h >= H - T - 0.5;
  const out: SolidPanel[] = [];
  const divider = (y0: number, k: string) =>
    out.push({ id: `${id}-divider-${k}`, name: `${c.name} chamber: divider`, role: "chamber", profile: rect(T, y0, D - T, y0 + T), axis: "z", z0: T, z1: W - T, thickness: T, blank: blank(W - 2 * T, D - 2 * T), inside: true });
  // One cabinet's sections say which end the cabinet (or the section next to them) closes (#1190).
  if (c.open && (c.open.top || c.open.bottom)) {
    if (!c.open.top) divider(yt - T, "top");
    if (!c.open.bottom) divider(yb, "bottom");
    return out;
  }
  if (!atTop && c.dividers > 0) divider(yt - T, "top");
  if (!atBottom && (c.dividers > 1 || atTop)) divider(yb, "bottom");
  return out;
}
