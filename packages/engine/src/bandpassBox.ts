/**
 * A bandpass box as it is built (#840): the box in the volume calculator is the rear chamber; a
 * shelf divider on top of it carries the driver(s), firing up into the front chamber above. The
 * front chamber's port(s) or passive radiators are on the front; a 6th-order (parallel) rear
 * chamber's are on the front below the divider, a series-tuned one's go through the divider.
 *
 * Butt joints as `cutList`: front and back cover the full outside, top and bottom fit between
 * them, the sides fit inside all four, the divider fits inside the sides, front and back.
 * Frame as `buildBoxCutPanels`: x = depth (the front at x = depth), y = height up from the
 * outside bottom, z = across from the outside of the left side. All lengths in mm.
 */
import { type CutList, type Hole, type Panel } from "./cutlist.ts";
import { buildBoxCutPanels, type BoxHole, type PanelSet } from "./panels.ts";
import type { Vec2 } from "./wedge.ts";

/** A chamber's opening: ports (`diameter` = the hole, a tube's outside) or a slot, or passive radiators. */
export interface BandpassOpening {
  kind: "port" | "pr";
  count: number;
  /** Round hole (port tube's outside, or PR cutout). */
  diameter: number;
  slot?: { width: number; height: number };
  /** Port: tube or slot length. */
  length?: number;
  /** What it takes from the chamber (L), each: a tube's outside volume, a PR's displacement. */
  takes_l: number;
}

export interface BandpassBoxInput {
  /** The rear chamber's box (the volume calculator's), outside. */
  width: number;
  height: number;
  depth: number;
  wall: number;
  order: "4" | "6p" | "6s";
  drivers: {
    count: number;
    cutout: number;
    /** The frame's outside size (mm), for how far apart they sit on the divider. */
    frame: number;
    /** How far the driver stands above the divider's top face (flange, surround, cone at full excursion). */
    above: number;
    /** What the driver(s) take from the front chamber (L, all of them). */
    takes_l: number;
  };
  /** The front chamber: its net volume (L) and its opening. */
  front: { vb_l: number; opening: BandpassOpening | null };
  /** 6th order: the rear chamber's opening. */
  rear?: BandpassOpening | null;
}

export interface BandpassBox {
  outside: { width: number; height: number; depth: number };
  /** Inside of each chamber. */
  rearInside: { width: number; height: number; depth: number };
  frontInside: { width: number; height: number; depth: number };
  /** The front chamber's net volume as built (L): more than asked when it had to be taller. */
  frontNet_l: number;
  /** Height of the front chamber its volume alone needs (mm), and what it had to be. */
  frontNeeds_mm: number;
  /** The divider's top face, mm up from the outside bottom. */
  dividerTop: number;
  /** Driver centres on the divider: mm from the outside left and from the outside front. */
  driverAt: { x: number; y: number }[];
  cut: CutList;
  set: PanelSet;
}

/** Space to leave round holes and between them (mm), as the cut list. */
const MARGIN = 15;
/** Air to leave over the cone at full excursion (mm). */
export const CONE_ROOM_MM = 10;

const sorted = (name: string, qty: number, x: number, y: number, note?: string): Panel => ({ name, qty, a: Math.max(x, y), b: Math.min(x, y), ...(note ? { note } : {}) });

/** Centres of `n` items of size `size` spread with equal gaps along `len` (from its start); overlapping when they don't fit. */
function spread(n: number, size: number, len: number): number[] {
  if (n <= 0) return [];
  const gap = (len - n * size) / (n + 1);
  return Array.from({ length: n }, (_, k) => gap * (k + 1) + size * k + size / 2);
}

/** The inside length (mm) n holes of this size in a row take, with room round each. */
export const dividerRun = (n: number, size: number) => n * size + (n + 1) * MARGIN;
const fitsRow = (n: number, size: number, len: number) => dividerRun(n, size) <= len;
const openingSize = (o: BandpassOpening) => (o.slot ? { across: o.slot.width, up: o.slot.height } : { across: o.diameter, up: o.diameter });
const what = (o: BandpassOpening) => (o.kind === "pr" ? (o.count > 1 ? "passive radiators" : "passive radiator") : o.slot ? (o.count > 1 ? "slot ports" : "slot port") : o.count > 1 ? "ports" : "port");
const holeName = (o: BandpassOpening) => (o.kind === "pr" ? "Passive radiator cutout" : o.slot ? "Slot port opening" : "Port hole (tube's outside diameter)");

export function bandpassBox(i: BandpassBoxInput): BandpassBox {
  const T = i.wall;
  const W = i.width, H = i.height, D = i.depth;
  const Wi = W - 2 * T, Hi = H - 2 * T, Di = D - 2 * T;
  if (!(Wi > 0) || !(Hi > 0) || !(Di > 0) || !(T > 0)) throw new RangeError("The walls leave no inside: check the width, height, depth and wall.");
  const warnings: string[] = [];
  const notes: string[] = [];
  const fo = i.front.opening;
  const ro = i.order === "4" ? null : (i.rear ?? null);

  // The front chamber: as tall as its volume needs, but tall enough for the cone and the front opening.
  const takes = i.drivers.takes_l + (fo ? fo.count * fo.takes_l : 0);
  const needs = ((i.front.vb_l + takes) * 1e6) / (Wi * Di);
  const forCone = i.drivers.above + CONE_ROOM_MM;
  const forOpening = fo ? openingSize(fo).up + 2 * MARGIN : 0;
  const hf = Math.ceil(Math.max(needs, forCone, forOpening));
  if (hf > needs + 1) {
    const why = forCone >= forOpening ? `the cone needs ${Math.round(forCone)} mm above the divider` : `the ${what(fo!)} need${fo!.count > 1 ? "" : "s"} ${Math.round(forOpening)} mm of front`;
    warnings.push(
      `The front chamber has to be ${Math.round(hf)} mm tall (${why}), so it holds ${((hf * Wi * Di) / 1e6 - takes).toFixed(1)} L, not the ${i.front.vb_l.toFixed(1)} L simulated: make the box narrower or shallower, or the front chamber bigger in the design.`,
    );
  }
  const Ht = H + hf + T;
  const dividerTop = H;
  const frontNet = (hf * Wi * Di) / 1e6 - takes;

  // Drivers on the divider, in a row across the width (two rows when the depth allows and the width doesn't).
  const n = Math.max(1, i.drivers.count);
  const size = Math.max(i.drivers.cutout, i.drivers.frame);
  const driverAt: { x: number; y: number }[] = [];
  if (fitsRow(n, size, Wi) || !fitsRow(Math.ceil(n / 2), size, Wi) || !fitsRow(2, size, Di)) {
    const xs = spread(n, size, Wi);
    for (const x of xs) driverAt.push({ x: Math.round(T + x), y: Math.round(T + Di / 2) });
    if (!fitsRow(n, size, Wi)) warnings.push(`The ${n > 1 ? `${n} drivers don't` : "driver doesn't"} fit on the divider (${Math.round(Wi)} × ${Math.round(Di)} mm inside): make the box wider or deeper.`);
    else if (size + 2 * MARGIN > Di) warnings.push(`The driver's frame (${Math.round(size)} mm) is wider than the divider is deep (${Math.round(Di)} mm inside): make the box deeper.`);
  } else {
    const per = Math.ceil(n / 2);
    const rows = [spread(per, size, Wi), spread(n - per, size, Wi)];
    const ys = spread(2, size, Di);
    rows.forEach((xs, r) => xs.forEach((x) => driverAt.push({ x: Math.round(T + x), y: Math.round(T + ys[r]!) })));
  }

  // Openings on the front: the front chamber's in a row across it, a parallel rear chamber's below the divider.
  const holes: Hole[] = [];
  const boxHoles: BoxHole[] = [];
  const rowOnFront = (o: BandpassOpening, yCentre: number, room: number, chamber: string) => {
    const s = openingSize(o);
    if (!fitsRow(o.count, s.across, Wi) || s.up + 2 * MARGIN > room) warnings.push(`The ${chamber} chamber's ${what(o)} don't fit on its part of the front: make the box wider${chamber === "rear" ? " or taller" : ""}.`);
    const xs = spread(o.count, s.across, Wi);
    const at = xs.map((x) => ({ x: Math.round(T + x), y: Math.round(Ht - yCentre) }));
    holes.push({ name: holeName(o), qty: o.count, ...(o.slot ? { width: o.slot.width, height: o.slot.height } : { diameter: o.diameter }), where: `Front, into the ${chamber} chamber`, wall: "front", at });
    for (const a of at) boxHoles.push({ kind: o.kind, diameter: o.slot ? o.slot.height : o.diameter, ...(o.slot ? { slot: o.slot } : {}), on: "baffle", y: Ht - a.y, z: a.x });
  };
  if (fo) rowOnFront(fo, dividerTop + hf / 2, hf, "front");
  if (ro && i.order === "6p") rowOnFront(ro, T + Hi / 2, Hi, "rear");
  // A series-tuned rear chamber's opening: through the divider, beside the drivers.
  const dividerHoles: { kind: "port" | "pr"; diameter: number; slot?: { width: number; height: number }; x: number; y: number }[] = [];
  if (ro && i.order === "6s") {
    const s = openingSize(ro);
    const xs = spread(ro.count, s.across, Wi);
    const y = Math.round(T + Math.min(Di - MARGIN - s.up / 2, Di / 2 + size / 2 + MARGIN + s.up / 2));
    if (Di / 2 + size / 2 + 2 * MARGIN + s.up > Di) warnings.push(`The rear chamber's ${what(ro)} don't fit on the divider beside the driver: make the box deeper.`);
    const at = xs.map((x) => ({ x: Math.round(T + x), y }));
    holes.push({ name: holeName(ro), qty: ro.count, ...(ro.slot ? { width: ro.slot.width, height: ro.slot.height } : { diameter: ro.diameter }), where: "Divider, from the rear chamber into the front one", at });
    for (const a of at) dividerHoles.push({ kind: ro.kind, diameter: ro.slot ? ro.slot.height : ro.diameter, ...(ro.slot ? { slot: ro.slot } : {}), x: a.x, y: a.y });
    if (ro.kind === "port" && (ro.length ?? 0) > Hi - s.up / 2) warnings.push(`The rear chamber's port (${Math.round(ro.length!)} mm) is longer than the rear chamber is tall (${Math.round(Hi)} mm inside): bend it once, or make the box taller.`);
  }
  holes.unshift({ name: "Driver cutout", qty: n, diameter: i.drivers.cutout, where: "Divider (the driver fires up into the front chamber)", at: driverAt });

  // Port tubes along the depth of their chamber, about one diameter clear of the back.
  const tube = (o: BandpassOpening | null, chamber: string) => {
    if (!o || o.kind !== "port" || !(o.length && o.length > 0)) return;
    const clear = openingSize(o).up;
    if (o.length > Di - clear / 2) warnings.push(`The ${chamber} chamber's ${o.slot ? "slot" : "port"} (${Math.round(o.length)} mm) is longer than the ${Math.round(Di)} mm inside depth: bend it once behind the front, or make the box deeper.`);
  };
  tube(fo, "front");
  if (i.order === "6p") tube(ro, "rear");

  // Panels.
  const panels: Panel[] = [
    sorted("Front (baffle)", 1, W, Ht),
    sorted("Back", 1, W, Ht),
    sorted("Top and bottom", 2, W, Di),
    sorted("Sides", 2, Ht - 2 * T, Di),
    sorted("Divider", 1, Wi, Di, `shelf between the chambers, ${Math.round(dividerTop)} mm from the outside bottom to its top face; the driver cutouts go in it`),
  ];
  for (const o of [fo, ro]) if (o?.slot && o.kind === "port" && (o.length ?? 0) > 0) panels.push(sorted("Slot port wall", o.count, o.length!, o.slot.width));

  // 3D / FreeCAD panel table: the box, the divider and its holes.
  const set = buildBoxCutPanels({ width: W, height: Ht, depth: D, wall: T, holes: boxHoles });
  const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  set.panels.push({
    id: "bandpass-divider",
    name: "Divider",
    role: "chamber",
    profile: rect(T, dividerTop - T, D - T, dividerTop),
    axis: "z",
    z0: T,
    z1: W - T,
    thickness: T,
    blank: { a: Math.max(Wi, Di), b: Math.min(Wi, Di) },
    inside: true,
    holes: [
      ...driverAt.map((a) => ({ kind: "driver" as const, diameter: i.drivers.cutout, center: [D - a.y, dividerTop, a.x] as [number, number, number], normal: [0, 1, 0] as [number, number, number] })),
      ...dividerHoles.map((h) => ({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), center: [D - h.y, dividerTop, h.x] as [number, number, number], normal: [0, 1, 0] as [number, number, number] })),
    ],
  });

  const area = panels.reduce((s, p) => s + p.qty * p.a * p.b, 0);
  const cut: CutList = { panels, holes, inside: { width: Wi, height: Ht - 2 * T, depth: Di }, area_m2: area / 1e6, warnings, notes };
  return {
    outside: { width: W, height: Ht, depth: D },
    rearInside: { width: Wi, height: Hi, depth: Di },
    frontInside: { width: Wi, height: hf, depth: Di },
    frontNet_l: Math.round(frontNet * 100) / 100,
    frontNeeds_mm: Math.round(needs),
    dividerTop,
    driverAt,
    cut,
    set,
  };
}
