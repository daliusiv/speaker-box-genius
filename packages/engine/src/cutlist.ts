/**
 * Cut list for a rectangular box: the six panels, the holes in the baffle, the port to
 * cut, and how the panels lay out on stock sheets.
 *
 * Joinery is the usual butt-joint scheme for glued MDF/plywood boxes: front (baffle) and
 * back cover the full outside width × height; top and bottom fit between them; the sides
 * fit between all four. Every outside dimension then comes out exactly as given.
 * All lengths in mm.
 */

import { buildWedgePanels, type PanelInput, type SolidPanel } from "./panels.ts";
import { wedgeAngles, wedgeGeometry, wedgeIssues } from "./wedge.ts";
import { foldFor, type SlotFold } from "./slotfold.ts";

export interface Panel {
  name: string;
  qty: number;
  /** Longer side first. */
  a: number;
  b: number;
  /** How to cut its edges, when they are not all square ("front edge bevelled 21.5°…"). */
  note?: string;
}

export interface Hole {
  name: string;
  qty: number;
  /** Round hole diameter… */
  diameter?: number;
  /** …or a rectangular opening. A diameter of 0: size not known yet (from the datasheet). */
  width?: number;
  height?: number;
  where: string;
  /** Which wall it's on, once the cut list has placed it (front holes from the input may leave it out). */
  wall?: HoleWall;
  /**
   * Where each hole's centre is, when the layout is known: on the front, mm from the outside left
   * and top; on a side, mm from the outside front and top; on the top or bottom, mm from the
   * outside left and front.
   */
  at?: { x: number; y: number }[];
  /** Mixed passive radiators: which group the hole is for (index into the input's `prs.groups`). */
  group?: number;
}

/** A wall a hole is cut in. */
export type HoleWall = "front" | "back" | "left" | "right" | "top" | "bottom";

/** The wall asked for PRs or ports (the sides: split over both, mirrored). */
export type AskedWall = "front" | "back" | "sides" | "left" | "right" | "top" | "bottom";

/**
 * Where a row of PRs or ports is asked to be centred on its wall (#1065), mm from the wall's
 * outside edges as seen from outside it: a side from the front and top, the top or bottom from
 * the left and front. Front and back rows are placed by the caller (the cut list doesn't lay
 * them out); missing coordinates are centred.
 */
export interface RowAt {
  x?: number;
  y?: number;
}

export interface CutListInput {
  /** Outside size. */
  width: number;
  height: number;
  depth: number;
  wall: number;
  drivers?: { count: number; cutout: number; at?: { x: number; y: number }[] };
  /** `on`: the wall asked for (default the front, beside the drivers); the cut list moves them when they don't fit. */
  /** `groups`: passive radiators of different sizes (mixed groups, #999), each its own hole; `count` and `cutout` are then unused. */
  /** A group's own `on` / `at` (#1065, each group its own wall) wins over the PRs' `on`. */
  prs?: { count: number; cutout: number; on?: AskedWall; groups?: { count: number; cutout: number; on?: AskedWall; at?: RowAt }[] };
  /** Round port tubes (outside diameter of the tube = hole) or a slot opening. A slot goes on the front or the back only. */
  ports?: { count: number; length: number; holeDiameter?: number; slot?: { width: number; height: number }; on?: AskedWall; at?: RowAt; bent?: { leg1: number; leg2: number } };
  /** One cabinet: other ways' cutouts on the front, placed (they don't join the line of holes), and chamber panels. */
  frontHoles?: Hole[];
  extraPanels?: Panel[];
  /** Fold a slot longer than the box is deep along its walls (default true; a wedge's sloped walls don't take one). */
  foldSlot?: boolean;
  /** PRs and ports may go on the sides (default true; a wedge's sides are not rectangles). */
  sideHoles?: boolean;
}

export interface CutList {
  panels: Panel[];
  holes: Hole[];
  inside: { width: number; height: number; depth: number };
  /** Total panel area (m²). */
  area_m2: number;
  /** Things to check, in plain words. */
  warnings: string[];
  /** What the cut list decided for you, in plain words (holes moved off the wall asked for). */
  notes: string[];
  /**
   * The ports or passive radiators the cut list put on another wall than the one asked for (#901):
   * `from` and `to` as the note words them. The box card offers to set that position, since the
   * simulation still counts the wall asked for.
   */
  moved?: { what: "ports" | "prs"; asked: AskedWall; placed: AskedWall; count: number; from: string; to: string }[];
  /** A slot longer than the box is deep, folded along the walls (one slot only): its boards are in `panels`. */
  fold?: SlotFold;
}

/** Space to leave around holes on the baffle and between them (mm). The cabinet sizer uses it too (#1106). */
export const CUTOUT_MARGIN_MM = 15;
const MARGIN = CUTOUT_MARGIN_MM;

export function cutList(i: CutListInput): CutList {
  const t = i.wall;
  const inside = { width: i.width - 2 * t, height: i.height - 2 * t, depth: i.depth - 2 * t };
  const warnings: string[] = [];
  const sorted = (name: string, qty: number, x: number, y: number): Panel => ({ name, qty, a: Math.max(x, y), b: Math.min(x, y) });

  const panels: Panel[] = [
    sorted("Front (baffle)", 1, i.width, i.height),
    sorted("Back", 1, i.width, i.height),
    sorted("Top and bottom", 2, i.width, inside.depth),
    sorted("Sides", 2, inside.height, inside.depth),
  ];
  if (inside.width <= 0 || inside.height <= 0 || inside.depth <= 0) {
    warnings.push("The walls are thicker than half the box: check the outside size and wall thickness.");
  }

  // Holes. Everything goes on the baffle unless it doesn't fit; then PRs and ports move to the back.
  const holes: Hole[] = [];
  const baffle: { name: string; size: number }[] = [];
  let fold: SlotFold | undefined;
  if (i.drivers && i.drivers.count > 0 && i.drivers.cutout > 0) {
    holes.push({ name: "Driver cutout", qty: i.drivers.count, diameter: i.drivers.cutout, where: "Front", ...(i.drivers.at?.length ? { at: i.drivers.at } : {}) });
    for (let k = 0; k < i.drivers.count; k++) baffle.push({ name: "driver", size: i.drivers.cutout });
  }
  const others: { hole: Hole; size: number; ports?: true; slot?: true; on: AskedWall; at?: RowAt }[] = [];
  for (const [k, g] of (i.prs?.groups ?? (i.prs ? [i.prs] : [])).entries()) {
    const own = "on" in g ? (g as { on?: AskedWall }).on : undefined;
    const at = "at" in g ? (g as { at?: RowAt }).at : undefined;
    if (g.count > 0 && g.cutout > 0) others.push({ hole: { name: "Passive radiator cutout", qty: g.count, diameter: g.cutout, where: "Front", ...(i.prs?.groups ? { group: k } : {}) }, size: g.cutout, on: own ?? i.prs?.on ?? "front", ...(at ? { at } : {}) });
  }
  if (i.ports && i.ports.count > 0) {
    if (i.ports.slot) {
      const s = i.ports.slot;
      // Longer than the box is deep: one slot folds along the floor, the back and the top (#776).
      fold = i.foldSlot !== false ? (foldFor(inside, s, i.ports.count, i.ports.length, t) ?? undefined) : undefined;
      // A slot port is usually built against a box wall: one extra wall makes the channel.
      if (fold) for (const b of fold.boards) panels.push({ ...sorted(b.name, 1, b.length, s.width), note: b.role });
      else if (i.ports.length > 0) panels.push(sorted("Slot port wall", i.ports.count, i.ports.length, s.width));
      const on = i.ports.on === "back" ? "back" : "front";
      others.push({ hole: { name: "Slot port opening", qty: i.ports.count, width: s.width, height: s.height, where: fold ? "Front, against the floor" : "Front" }, size: Math.min(s.width, s.height), ports: true, slot: true, on });
    } else if (i.ports.holeDiameter) {
      others.push({ hole: { name: "Port hole (tube's outside diameter)", qty: i.ports.count, diameter: i.ports.holeDiameter, where: "Front" }, size: i.ports.holeDiameter, ports: true, on: i.ports.on ?? "front", ...(i.ports.at ? { at: i.ports.at } : {}) });
    }
  }
  // Lay round holes in a line along the baffle's longer inside dimension.
  const along = Math.max(inside.width, inside.height);
  const across = Math.min(inside.width, inside.height);
  const used = (list: number[]) => list.reduce((s, d) => s + d + MARGIN, MARGIN);
  const driverSizes = baffle.map((h) => h.size);
  for (const d of driverSizes) {
    if (d + 2 * MARGIN > across) {
      // Both numbers and the difference, so the rule reads (#1106): the cutout plus MARGIN of wood each side.
      const need = Math.round(d + 2 * MARGIN), have = Math.round(across);
      warnings.push(`A ${Math.round(d)} mm driver cutout needs ${need} mm across (${MARGIN} mm of wood each side); the baffle is ${have} mm inside: make the box ${need - have} mm wider.`);
    }
  }
  // PRs and ports: the wall asked for, then the front, the back, then the sides (split over both, #775).
  const notes: string[] = [];
  const moved: NonNullable<CutList["moved"]> = [];
  const side = sideFace(inside, t, fold, i.ports?.slot?.height);
  const lines = { front: [...driverSizes], back: [] as number[], left: [] as number[], right: [] as number[], top: [] as number[], bottom: [] as number[] };
  const fitsLine = (list: number[], size: number, len: number, wide: number) => size + 2 * MARGIN <= wide && used(list) <= len;
  const sideLong = Math.max(side.u1 - side.u0, side.v1 - side.v0), sideWide = Math.min(side.u1 - side.u0, side.v1 - side.v0);
  // The top and bottom: the inside width by the inside depth (a folded slot runs along the floor).
  const lid = { long: Math.max(inside.width, inside.depth), wide: Math.min(inside.width, inside.depth) };
  const sideHoles: { wall: "left" | "right" | "top" | "bottom"; size: number; hole: Hole; at?: RowAt }[] = [];
  for (const o of others) {
    const n = o.hole.qty;
    const extra = Array(n).fill(o.size) as number[];
    const asked = o.on;
    // A tube going in from a side runs across the width; from the top or bottom, down the height.
    const tube = o.ports ? (i.ports?.length ?? 0) : 0;
    // A wall asked for keeps a tube too long for the room behind it (a warning says so, D14); one the cut list picks itself needs the room.
    // Split over both sides, the two rows face each other: each tube has half the width.
    const sidesOk = (w: AskedWall) => i.sideHoles !== false && !o.slot && (w === asked || tube <= (w === "sides" ? inside.width / 2 : inside.width) - o.size / 2);
    const lidOk = (w: "top" | "bottom") => i.sideHoles !== false && !o.slot && (w === asked || tube <= inside.height - o.size / 2) && !(w === "bottom" && fold);
    const order = [...new Set<AskedWall>([asked, "front", "back", "sides"])].filter((w) => (w === "sides" || w === "left" || w === "right" ? sidesOk(w) : w === "top" || w === "bottom" ? lidOk(w) : true));
    const l = Math.ceil(n / 2), r = n - l;
    let placed: AskedWall | null = null;
    for (const w of order) {
      if (w === "front" && fitsLine([...lines.front, ...extra], o.size, along, across)) lines.front.push(...extra);
      else if (w === "back" && fitsLine([...lines.back, ...extra], o.size, along, across)) lines.back.push(...extra);
      else if ((w === "left" || w === "right") && fitsLine([...lines[w], ...extra], o.size, sideLong, sideWide)) lines[w].push(...extra);
      else if ((w === "top" || w === "bottom") && fitsLine([...lines[w], ...extra], o.size, lid.long, lid.wide)) lines[w].push(...extra);
      else if (w === "sides" && fitsLine([...lines.left, ...extra.slice(0, l)], o.size, sideLong, sideWide) && fitsLine([...lines.right, ...extra.slice(0, r)], o.size, sideLong, sideWide)) {
        lines.left.push(...extra.slice(0, l));
        lines.right.push(...extra.slice(0, r));
      } else continue;
      placed = w;
      break;
    }
    const label = o.hole.name.replace(/ \(.*\)$/, "").replace(/ cutout$| hole$| opening$/, "").toLowerCase();
    const they = n > 1 ? `The ${label}s don't` : `The ${label} doesn't`;
    if (placed === null) {
      warnings.push(`${they} fit on any wall: make the box bigger.`);
      lines.front.push(...extra);
      holes.push({ ...o.hole, wall: "front" });
      continue;
    }
    if (placed !== asked) {
      const from = asked === "front" ? (driverSizes.length ? "beside the driver" : "on the front") : asked === "sides" ? "on the sides" : asked === "left" || asked === "right" ? `on the ${asked} side` : `on the ${asked}`;
      const to = placed === "front" ? "on the front" : placed === "back" ? "on the back" : placed === "sides" ? (n === 1 ? "on the left side" : n === 2 ? "one on each side" : `${l} on the left side, ${r} on the right`) : placed === "left" || placed === "right" ? `on the ${placed} side` : `on the ${placed}`;
      notes.push(`${they} fit ${from}: ${to}.`);
      moved.push({ what: o.ports ? "ports" : "prs", asked, placed, count: n, from, to });
    }
    const at = placed === asked ? o.at : undefined;
    const WHERE = { left: "Left side", right: "Right side", top: "Top", bottom: "Bottom" } as const;
    if (placed === "sides") {
      sideHoles.push({ wall: "left", size: o.size, hole: { ...o.hole, qty: l, where: "Left side", wall: "left" }, ...(at ? { at } : {}) });
      if (r > 0) sideHoles.push({ wall: "right", size: o.size, hole: { ...o.hole, qty: r, where: "Right side", wall: "right" }, ...(at ? { at } : {}) });
    } else if (placed === "left" || placed === "right" || placed === "top" || placed === "bottom") {
      sideHoles.push({ wall: placed, size: o.size, hole: { ...o.hole, where: WHERE[placed], wall: placed }, ...(at ? { at } : {}) });
    } else holes.push({ ...o.hole, where: placed === "front" ? o.hole.where : "Back", wall: placed });
  }
  // Each side's holes in a line along its longer free dimension, equal gaps, centred across.
  // A row asked for at a typed centre (#1065): its holes in a line along the face's longer side, centred there, kept on the face.
  const typedRows: { mine: typeof sideHoles; w: "left" | "right" | "top" | "bottom" }[] = [];
  for (const w of ["left", "right", "top", "bottom"] as const) {
    for (const h of sideHoles.filter((x) => x.wall === w && x.at)) typedRows.push({ mine: [h], w });
  }
  for (const { mine, w } of typedRows) {
    const h = mine[0]!;
    const lidFace = w === "top" || w === "bottom";
    // Face in inside mm: u along x of the wall's own outside frame (a side: from the front; the top or bottom: from the left), v along its y.
    const f = lidFace ? { u0: 0, u1: inside.width, v0: 0, v1: inside.depth } : { u0: side.u0, u1: side.u1, v0: inside.height - side.v1, v1: inside.height - side.v0 };
    const alongU = f.u1 - f.u0 >= f.v1 - f.v0;
    const d = h.size;
    const span = h.hole.qty * d + (h.hole.qty - 1) * MARGIN;
    const clamp = (c: number, lo: number, hi: number, half: number) => Math.min(Math.max(c, lo + half + MARGIN), hi - half - MARGIN);
    const cu = clamp(h.at!.x !== undefined ? h.at!.x - t : (f.u0 + f.u1) / 2, f.u0, f.u1, alongU ? span / 2 : d / 2);
    const cv = clamp(h.at!.y !== undefined ? h.at!.y - t : (f.v0 + f.v1) / 2, f.v0, f.v1, alongU ? d / 2 : span / 2);
    const at: { x: number; y: number }[] = [];
    for (let j = 0; j < h.hole.qty; j++) {
      const off = -span / 2 + d / 2 + j * (d + MARGIN);
      const u = alongU ? cu + off : cu, v = alongU ? cv : cv + off;
      at.push({ x: Math.round(t + u), y: Math.round(t + v) });
    }
    holes.push({ ...h.hole, at });
  }
  for (const w of ["left", "right", "top", "bottom"] as const) {
    const mine = sideHoles.filter((h) => h.wall === w && !h.at);
    const sizes = mine.flatMap((h) => Array(h.hole.qty).fill(h.size) as number[]);
    if (!sizes.length) continue;
    if (w === "top" || w === "bottom") {
      // A line along the longer side, equal gaps, centred across.
      const alongW = inside.width >= inside.depth;
      const len = alongW ? inside.width : inside.depth;
      const gap = (len - sizes.reduce((a, d) => a + d, 0)) / (sizes.length + 1);
      let pos = 0, k = 0;
      for (const h of mine) {
        const at: { x: number; y: number }[] = [];
        for (let j = 0; j < h.hole.qty; j++, k++) {
          const d = sizes[k]!;
          pos += gap + d / 2;
          at.push(alongW ? { x: Math.round(t + pos), y: Math.round(t + inside.depth / 2) } : { x: Math.round(t + inside.width / 2), y: Math.round(t + pos) });
          pos += d / 2;
        }
        holes.push({ ...h.hole, at });
      }
      continue;
    }
    const alongU = side.u1 - side.u0 >= side.v1 - side.v0;
    const len = alongU ? side.u1 - side.u0 : side.v1 - side.v0;
    const gap = (len - sizes.reduce((a, d) => a + d, 0)) / (sizes.length + 1);
    let pos = (alongU ? side.u0 : side.v1) ;
    let k = 0;
    for (const h of mine) {
      const at: { x: number; y: number }[] = [];
      for (let j = 0; j < h.hole.qty; j++, k++) {
        const d = sizes[k]!;
        pos = alongU ? pos + gap + d / 2 : pos - gap - d / 2;
        const u = alongU ? pos : (side.u0 + side.u1) / 2;
        const v = alongU ? (side.v0 + side.v1) / 2 : pos;
        pos = alongU ? pos + d / 2 : pos - d / 2;
        at.push({ x: Math.round(t + u), y: Math.round(t + inside.height - v) });
      }
      holes.push({ ...h.hole, at });
    }
  }
  if (used(driverSizes) > along) warnings.push("The drivers don't fit on the baffle side by side: make the box taller or wider.");
  for (const h of i.frontHoles ?? []) holes.push(h);
  for (const p of i.extraPanels ?? []) panels.push(p);

  // A row typed on a side, the top or the bottom can land on another row there (#1076): say so.
  for (const w of ["left", "right", "top", "bottom"] as const) {
    const circles = holes.filter((h) => h.wall === w && h.diameter).flatMap((h) => (h.at ?? []).map((a) => ({ ...a, r: h.diameter! / 2 })));
    const hit = circles.some((a, k) => circles.slice(k + 1).some((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r));
    if (hit) warnings.push(`Holes overlap on the ${w === "left" || w === "right" ? `${w} side` : w}: move a typed position, or pick another wall.`);
  }
  // Port tubes and their clearance from the back wall (about one diameter is the usual minimum).
  // A round port bent once (#1113) has its legs worked out to fit: no straight-length warning.
  if (i.ports && i.ports.count > 0 && i.ports.length > 0 && !fold && !i.ports.bent) {
    const clearance = i.ports.slot ? Math.min(i.ports.slot.width, i.ports.slot.height) : (i.ports.holeDiameter ?? 0);
    // A tube runs straight in from its wall (#1065, D14): from a side across the width, from the top or bottom down the height.
    const portHoles = holes.filter((h) => /^(Port hole|Slot port)/.test(h.name));
    const portWall = portHoles[0]?.wall ?? "front";
    // Tubes in both sides face each other: each has half the inside width.
    const facing = portHoles.some((h) => h.wall === "left") && portHoles.some((h) => h.wall === "right");
    const run = facing ? inside.width / 2 : portWall === "left" || portWall === "right" ? inside.width : portWall === "top" || portWall === "bottom" ? inside.height : inside.depth;
    if ((portWall === "left" || portWall === "right" || portWall === "top" || portWall === "bottom") && i.ports.length > run - clearance / 2) {
      const room = facing ? `${Math.round(run)} mm (half the inside width: the tubes face each other)` : `${Math.round(run)} mm inside ${portWall === "top" || portWall === "bottom" ? "height" : "width"}`;
      warnings.push(`The port (${Math.round(i.ports.length)} mm) is longer than the ${room} behind the ${facing ? "sides" : portWall === "left" || portWall === "right" ? `${portWall} side` : portWall}: put it on another wall, or bend it.`);
    } else if (i.ports.length > inside.depth - clearance / 2) {
      const len = Math.round(i.ports.length);
      const along = [
        { mm: inside.height, name: "height" },
        { mm: inside.width, name: "width" },
      ].find((d) => i.ports!.length <= d.mm - clearance / 2);
      const kind = i.ports.slot ? "slot" : "port";
      warnings.push(
        along
          ? `The ${kind} (${len} mm) is longer than the ${Math.round(inside.depth)} mm inside depth: bend it once behind the baffle and run it along the ${along.name} (${Math.round(along.mm)} mm inside).`
          : i.ports.slot
            ? `The slot (${len} mm) is longer than any inside dimension: fold it (an L or U along two walls) or make the box bigger. A smaller slot would be shorter, but its air moves faster.`
            : `The port (${len} mm) is longer than any inside dimension: fold it (an L or U, or a slot along two walls) or make the box bigger. A smaller port would be shorter, but its air moves faster.`,
      );
    }
  }

  const area = panels.reduce((s, p) => s + p.qty * p.a * p.b, 0);
  return { panels, holes, inside, area_m2: area / 1e6, warnings, notes, ...(moved.length ? { moved } : {}), ...(fold ? { fold } : {}) };
}

/** The cut-list note for a panel's bevelled or mitred edges ("" when all square). */
export function bevelNote(p: SolidPanel): string {
  if (!p.bevels?.length) return "";
  const parts = p.bevels.map((b) => `${b.edge} edge ${b.angle.toFixed(1)}°, long point ${b.longPoint === "outer" ? "outside" : "inside"}`);
  const par = p.bevels.length === 2 && p.bevels[0]!.longPoint !== p.bevels[1]!.longPoint && Math.abs(p.bevels[0]!.angle - p.bevels[1]!.angle) < 1e-6;
  return `${parts.join("; ")}${par ? " (parallel: a parallelogram in section)" : ""}; size is the longer face`;
}

/**
 * Cut list for a car wedge (one sloped panel), or a box built the same way: the sides cover
 * the whole outside, the other four panels fit between them. Panels come from the panel table
 * (buildWedgePanels) with their bevel or miter notes; holes and warnings as for a box of the
 * same inside, with the baffle's face as long as the sloped panel's.
 */
export function wedgeCutList(i: PanelInput & Pick<CutListInput, "drivers" | "prs" | "ports">): CutList {
  const set = buildWedgePanels(i);
  const g = wedgeGeometry(i);
  const T = i.wall;
  const front = (i.slope ?? "front") === "front";
  const baffleIn = front ? g.insideSlant : g.insideHeight;
  const meanDepth = (g.insideTopDepth + g.insideBottomDepth) / 2;
  const box = cutList({
    width: i.width,
    height: baffleIn + 2 * T,
    depth: meanDepth + 2 * T,
    wall: T,
    drivers: i.drivers,
    prs: i.prs,
    ports: i.ports,
    foldSlot: false,
    sideHoles: false,
  });
  const panels: Panel[] = [];
  for (const p of set.panels) {
    const note = bevelNote(p);
    const same = panels.find((x) => x.name === p.name && x.a === p.blank.a && x.b === p.blank.b && (x.note ?? "") === note);
    if (same) same.qty++;
    else panels.push({ name: p.name, qty: 1, a: p.blank.a, b: p.blank.b, ...(note ? { note } : {}) });
  }
  for (const p of panels) if (p.name === "Side" && p.qty > 1) p.name = "Sides";
  // Slot port walls from the box cut list.
  panels.push(...box.panels.filter((p) => p.name === "Slot port wall"));
  const holes = box.holes.map((h) => (h.where === "Front" ? { ...h, where: front ? "Baffle (sloped)" : "Baffle" } : h));
  const a = wedgeAngles(i);
  const warnings = [
    ...wedgeIssues(i, { joinery: i.joinery, slope: i.slope }).filter((x) => x.level !== "info").map((x) => x.message),
    ...box.warnings.filter((w) => !w.startsWith("The walls are thicker")),
  ];
  if ((i.joinery ?? "butt") === "miter" && Math.max(...a.miter.bottom) > 45) {
    warnings.push(`The bottom miter needs a ${Math.max(...a.miter.bottom).toFixed(1)}° saw tilt: past most saws' 45°.`);
  }
  const area = panels.reduce((s, p) => s + p.qty * p.a * p.b, 0);
  return {
    panels,
    holes,
    inside: { width: g.insideWidth, height: g.insideHeight, depth: meanDepth },
    area_m2: area / 1e6,
    warnings,
    notes: box.notes,
  };
}

/**
 * The part of a side's inside face free for cutouts (u back from the baffle's inner face, v up
 * from the floor): all of it, less a folded slot's floor run, riser and top run.
 */
export function sideFace(inside: { height: number; depth: number }, wall: number, fold?: SlotFold, slotHeight?: number): { u0: number; u1: number; v0: number; v1: number } {
  const f = { u0: 0, u1: inside.depth, v0: 0, v1: inside.height };
  if (!fold || !(slotHeight! > 0)) return f;
  const band = slotHeight! + wall;
  f.v0 = band;
  if (fold.kind !== "straight") f.u1 = inside.depth - band;
  if (fold.kind === "L-top" || fold.kind === "U") f.v1 = inside.height - band;
  return f;
}

/** A slot port opening on a box (centre in the box's outside frame, mm: y up from the bottom, z across from the left). */
export interface SlotWallSpec {
  y: number;
  z: number;
  width: number;
  height: number;
  /** Port length (mm). */
  length: number;
  on?: "baffle" | "back";
  /** The slot folded along the walls (cutList's fold): its boards are drawn in place of the one straight wall. */
  fold?: SlotFold;
}

/**
 * The pieces the cut list adds inside a plain box, in the panel-table frame (x = depth from the
 * back, y = height, z = across): each slot port's wall (a shelf along the opening's edge that
 * faces the middle of the box, running in from the front for the port's length). Notes say where
 * a piece is drawn shorter than cut.
 */
export function boxInsidePanels(box: { width: number; height: number; depth: number; wall: number }, slots: SlotWallSpec[] = []): { panels: SolidPanel[]; notes: string[] } {
  const { width: W, height: H, depth: D, wall: T } = box;
  const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const blank = (x: number, y: number) => ({ a: Math.max(x, y), b: Math.min(x, y) });
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  const panels: SolidPanel[] = [];
  const notes: string[] = [];
  slots.forEach((s, k) => {
    if (!(s.length > 0)) return;
    if (s.fold) {
      // The fold frame (u back from the baffle's inner face, v up from the floor) in the panel table's
      // frame; a slot on the back runs forward from the back, one at the top runs down from the top.
      const back = s.on === "back";
      const top = s.y > H / 2;
      const xOf = (u: number) => (back ? T + u : D - T - u);
      const yOf = (v: number) => (top ? H - T - v : T + v);
      const z0 = clamp(s.z - s.width / 2, T, W - T), z1 = clamp(s.z + s.width / 2, T, W - T);
      s.fold.boards.forEach((b, j) => {
        const [x0, x1] = [xOf(b.u0), xOf(b.u1)].sort((p, q) => p - q) as [number, number];
        const [y0, y1] = [yOf(b.v0), yOf(b.v1)].sort((p, q) => p - q) as [number, number];
        panels.push({ id: `slot-wall-${k + 1}-${j + 1}`, name: b.name, role: "chamber", profile: rect(x0, y0, x1, y1), axis: "z", z0, z1, thickness: T, blank: blank(b.length, s.width), inside: true });
      });
      return;
    }
    // The wall goes on the edge of the opening that faces the middle, so the channel runs along the nearer wall.
    const low = s.y < H / 2;
    const y0 = clamp(low ? s.y + s.height / 2 : s.y - s.height / 2 - T, T, H - 2 * T);
    const z0 = clamp(s.z - s.width / 2, T, W - T), z1 = clamp(s.z + s.width / 2, T, W - T);
    const room = D - 2 * T - Math.min(s.width, s.height) / 2;
    const len = Math.min(s.length, Math.max(T, room));
    if (s.length > len + 0.5) notes.push(`Slot port wall drawn ${Math.round(len)} mm long (straight): it is ${Math.round(s.length)} mm, so it folds as the cut list says.`);
    const back = s.on === "back";
    const x0 = back ? T : D - T - len;
    panels.push({ id: `slot-wall-${k + 1}`, name: "Slot port wall", role: "chamber", profile: rect(x0, y0, x0 + len, y0 + T), axis: "z", z0, z1, thickness: T, blank: blank(s.length, s.width), inside: true });
  });
  return { panels, notes };
}

// ---------------------------------------------------------------------------
// Sheet layout
// ---------------------------------------------------------------------------

export interface Placed {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  sheets: Placed[][];
  /** Pieces larger than a sheet. */
  tooBig: string[];
  /** Share of the sheets used (0–1). */
  used: number;
}

/**
 * Lay pieces on sheets: largest first, in rows (shelves), turning a piece when that fits
 * better. Simple, and close to how panels are actually ripped and cross-cut.
 */
export function layoutSheets(pieces: { name: string; a: number; b: number }[], sheetW: number, sheetH: number, kerf: number): Layout {
  const list = [...pieces].sort((p, q) => Math.max(q.a, q.b) - Math.max(p.a, p.b) || q.a * q.b - p.a * p.b);
  const sheets: { shelves: { y: number; h: number; x: number }[]; placed: Placed[] }[] = [];
  const tooBig: string[] = [];
  const fits = (w: number, h: number) => w <= sheetW && h <= sheetH;

  for (const p of list) {
    // Orientations: lying along the sheet first.
    const opts = [
      { w: Math.max(p.a, p.b), h: Math.min(p.a, p.b) },
      { w: Math.min(p.a, p.b), h: Math.max(p.a, p.b) },
    ].filter((o) => fits(o.w, o.h));
    if (opts.length === 0) {
      tooBig.push(p.name);
      continue;
    }
    let done = false;
    for (const s of sheets) {
      // Into an existing shelf.
      for (const sh of s.shelves) {
        const o = opts.find((o) => o.h <= sh.h && sh.x + o.w <= sheetW);
        if (o) {
          s.placed.push({ name: p.name, x: sh.x, y: sh.y, w: o.w, h: o.h });
          sh.x += o.w + kerf;
          done = true;
          break;
        }
      }
      if (done) break;
      // A new shelf on this sheet.
      const top = s.shelves.reduce((y, sh) => Math.max(y, sh.y + sh.h + kerf), 0);
      const o = opts.find((o) => top + o.h <= sheetH);
      if (o) {
        s.shelves.push({ y: top, h: o.h, x: o.w + kerf });
        s.placed.push({ name: p.name, x: 0, y: top, w: o.w, h: o.h });
        done = true;
        break;
      }
    }
    if (!done) {
      const o = opts[0]!;
      sheets.push({ shelves: [{ y: 0, h: o.h, x: o.w + kerf }], placed: [{ name: p.name, x: 0, y: 0, w: o.w, h: o.h }] });
    }
  }
  const area = sheets.reduce((s, sh) => s + sh.placed.reduce((a, p) => a + p.w * p.h, 0), 0);
  return { sheets: sheets.map((s) => s.placed), tooBig, used: sheets.length ? area / (sheets.length * sheetW * sheetH) : 0 };
}

/** Expand a cut list into individual pieces for the layout. */
export function piecesOf(c: CutList): { name: string; a: number; b: number }[] {
  const out: { name: string; a: number; b: number }[] = [];
  for (const p of c.panels) {
    const short = p.name.replace(/ \([^()]*\)$/, "").replace(/ and bottom$/, "/bottom");
    for (let k = 0; k < p.qty; k++) out.push({ name: p.qty > 1 ? `${short} ${k + 1}` : short, a: p.a, b: p.b });
  }
  return out;
}
