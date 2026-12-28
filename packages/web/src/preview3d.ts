import {
  boxInsidePanels,
  obPanels,
  buildBoxCutPanels,
  cutList,
  type CutList,
  buildWedgePanels,
  chamberPanels,
  cylinderMesh,
  frustumMesh,
  lineFits,
  lineUp,
  panelSetMesh,
  sphereMesh,
  taperColumn,
  wedgeGeometry,
  type TaperWall,
  type BoxHole,
  type PanelSet,
  type SolidPanel,
  type BoxMesh,
  type HoleSpec,
  type MeshPart,
  type PanelHole,
} from "@sbg/engine";
import { cabinetPlan } from "./sections.ts";
import { askedWallOf, cutoutFromSd, linkedDesign, wedgeDimsOf } from "./sim.ts";
import { cutAtOf, cutGroups, frontRowAt } from "./ventCut.ts";
import { prCutoutOf, prGroupsOf } from "./prMounting.ts";
import type { AppState } from "./state.ts";
import { cabinetFront, frontLayout } from "./chamber.ts";
import { belowCm, boxVolumeOf, wayName } from "./speaker.ts";
import { linkedSlotFold } from "./slotFold.ts";
import { bandpassBuildOf } from "./bandpassBuild.ts";
import { buildKind, ibBuildOf, obBuildOf, tlCabinet } from "./buildKind.ts";
import { foldShapes } from "./foldShapes.ts";

/** Space left round holes and between them (mm), as the cut list leaves. */
const MARGIN = 15;

interface Item {
  kind: PanelHole["kind"];
  diameter: number;
  slot?: { width: number; height: number };
  /** A passive radiator's group (#999): mixed groups have their own cutouts. */
  group?: number;
}

/**
 * The holes the build sheet knows for the calculator's box: the drivers (the cutout entered, or
 * one from the cone area), the linked design's passive radiators and its ports.
 */
export function holeItems(s: AppState): { drivers: Item[]; others: Item[] } {
  const v = s.volume;
  const d = linkedDesign(s);
  const cutout = v.driverCutout_mm > 0 ? v.driverCutout_mm : s.ts.sd_cm2 ? cutoutFromSd(s.ts.sd_cm2) : 0;
  const drivers: Item[] = cutout > 0 ? Array.from({ length: Math.max(1, s.drivers) }, () => ({ kind: "driver" as const, diameter: cutout })) : [];
  const others: Item[] = [];
  if (d?.kind === "pr") {
    for (const [g, group] of prGroupsOf(d).entries()) {
      const pr = prCutoutOf(v, g, group);
      for (let k = 0; k < group.count; k++) others.push({ kind: "pr", diameter: pr, group: g });
    }
  }
  if (d?.kind === "vented") {
    for (let k = 0; k < d.count; k++) {
      others.push(
        d.shape === "slot"
          ? { kind: "port", diameter: d.slotHeight_cm * 10, slot: { width: d.slotWidth_cm * 10, height: d.slotHeight_cm * 10 } }
          : { kind: "port", diameter: (d.diameter_cm + 2 * (d.flare_cm ?? 0)) * 10 + 2 * v.portWall_mm },
      );
    }
  }
  return { drivers, others };
}

/**
 * The cut list's pieces inside a plain box: each slot port's wall, lined up with its opening as
 * drawn. Pushed onto the panel table; notes for pieces drawn shorter.
 */
export function addInside(s: AppState, set: PanelSet, box: { width: number; height: number; depth: number; wall: number }, notes: string[]): void {
  const d = linkedDesign(s);
  const length = d?.kind === "vented" ? d.length_cm * 10 : 0;
  const fold = linkedSlotFold(s);
  const slots = set.panels.flatMap((p) =>
    (p.holes ?? []).filter((h) => h.slot).map((h) => ({ y: h.center[1], z: h.center[2], width: h.slot!.width, height: h.slot!.height, length, on: p.role === "back" ? ("back" as const) : ("baffle" as const), ...(fold ? { fold } : {}) })),
  );
  const inside = boxInsidePanels(box, slots);
  // One at a time: spreading a long array into push() overflows the call stack (#1320).
  for (const p of inside.panels) set.panels.push(p);
  for (const n of inside.notes) notes.push(n);
}

/** An item's size along a line of holes running across (true) or up the face. */
const along = (h: Item, across: boolean) => (h.slot ? (across ? h.slot.width : h.slot.height) : h.diameter);

/** Holes in a line along the longer of a face's two inside runs (u across, v up), offsets from its middle. */
function lineOn(items: Item[], across: number, up: number): HoleSpec[] {
  const wide = across >= up;
  const offs = lineUp(items.map((h) => along(h, wide)), wide ? across : up, MARGIN);
  return items.map((h, k) => ({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), ...(wide ? { u: offs[k]! } : { v: offs[k]! }) }));
}

/** Whether a line of holes fits a face (the cut list's rule). */
const fits = (items: Item[], across: number, up: number) => {
  const wide = across >= up;
  const room = wide ? across : up;
  const cross = wide ? up : across;
  return items.reduce((s, h) => s + along(h, wide) + MARGIN, MARGIN) <= room && items.every((h) => along(h, !wide) + 2 * MARGIN <= cross);
};

/**
 * A box's panel table as its build sheet builds it: the holes (where Layout puts them in one
 * cabinet, else in a line), the slot port walls, the chambers' walls. Notes for
 * anything drawn other than built.
 */
/** `notes`: what's drawn wrong (overlapping, shorter); `decided`: what the cut list chose for you (holes moved to another wall), not a problem (#900). */
export function boxCutSet(s: AppState): { set: PanelSet; notes: string[]; decided: string[]; bare: FrameOnly[] } {
  // A bandpass box (#840): the rear chamber, the divider with the drivers on it, the front chamber.
  const bp = bandpassBuildOf(s);
  if (bp) return { set: bp.set, notes: [], decided: [], bare: [] };
  const v = s.volume;
  const wall = Math.max(1, v.wall_mm);
  const W = v.width_cm * 10, H = v.height_cm * 10, D = v.depth_cm * 10;
  const h = boxHoles(s);
  const notes = [...h.notes];
  const decided = [...h.decided];
  const set = buildBoxCutPanels({ width: W, height: H, depth: D, wall, holes: h.holes });
  if (!h.cabinet) {
    addInside(s, set, { width: W, height: H, depth: D, wall }, notes);
    return { set, notes, decided, bare: [] };
  }
  // The ways on the front whose cutout isn't known (#1128): no hole, but where Layout puts them.
  const bare = cabinetFront(s)
    .holes.filter((x) => !(x.cutout_mm > 0))
    .flatMap((x) => x.at.map((p): FrameOnly => ({ way: x.way, center: [D, H - p.y, p.x], normal: [1, 0, 0] })));
  addInside(s, set, { width: W, height: H, depth: D, wall }, notes);
  for (const c of cabinetFront(s).chambers) set.panels.push(...chamberPanels({ name: wayName(s, c.way), shape: c.shape, outer: c.outer, dividers: c.dividers, open: { ...c.open, back: !!c.back }, ...(c.bottomBoard ? { bottomBoard: c.bottomBoard } : {}) }, { width: W, height: H, depth: D, wall }));
  // The divider that closes the woofer's box above a sealed space below it.
  if (belowCm(s) > 0) {
    const top = boxVolumeOf(s).height_cm * 10 - wall;
    const y1 = H - top, y0 = y1 - wall;
    set.panels.push({ id: "below-divider", name: "Divider: closes the woofer's box", role: "chamber", profile: [[wall, y0], [D - wall, y0], [D - wall, y1], [wall, y1]], axis: "z", z0: wall, z1: W - wall, thickness: wall, blank: { a: Math.max(W, D) - 2 * wall, b: Math.min(W, D) - 2 * wall }, inside: true });
  }
  // The divider under the spaces when the plan closes off room no box needs (#1190).
  const spare = (cabinetPlan(s)?.spare_cm ?? 0) * 10;
  if (spare > 0) {
    const below = belowCm(s) * 10;
    const y1 = wall + (below > 0 ? below + wall : 0) + spare + wall, y0 = y1 - wall;
    set.panels.push({ id: "spare-divider", name: "Divider: closes the room no box needs", role: "chamber", profile: [[wall, y0], [D - wall, y0], [D - wall, y1], [wall, y1]], axis: "z", z0: wall, z1: W - wall, thickness: wall, blank: { a: Math.max(W, D) - 2 * wall, b: Math.min(W, D) - 2 * wall }, inside: true });
  }
  return { set, notes, decided, bare };
}

/**
 * Every hole boxCutSet cuts in a (non-bandpass) box: where Layout puts them in one cabinet
 * (`cabinet`), else each group (all the PRs, all the ports) on the wall the cut list puts it, in a line.
 */
/** A hole as boxHoles places it, with its PR group (#1065: each group's distance from the cone); `way`: a higher way's, not the lowest's (#1752). */
type GroupHole = BoxHole & { group?: number; way?: number };

function boxHoles(s: AppState): { holes: GroupHole[]; notes: string[]; decided: string[]; cabinet: boolean } {
  const v = s.volume;
  const wall = Math.max(1, v.wall_mm);
  const { drivers, others } = holeItems(s);
  const notes: string[] = [];
  // What the cut list decided (PRs or ports moved off the wall asked for): said, not counted as a problem.
  const decided: string[] = [];
  const line = (items: Item[], across: number, up: number, where: string) => {
    if (items.length && !fits(items, across, up)) notes.push(`${listName(items)} on the ${where}: drawn overlapping.`);
    return lineOn(items, across, up);
  };
  const W = v.width_cm * 10, H = v.height_cm * 10, D = v.depth_cm * 10;
  const iw = W - 2 * wall, ih = H - 2 * wall;
  const cut = boxCutOf(s, { drivers, others });
  const d = linkedDesign(s);
  // The wall the cut list put an item's row on: each PR group its own (#1065, D4).
  const isKind = (h: { name: string }, kind: Item["kind"]) => (kind === "pr" ? /^passive/i : /^(port|slot port)/i).test(h.name);
  const wallOf = (it: Item) => cut?.holes.find((h) => isKind(h, it.kind) && (it.kind !== "pr" || h.group === undefined || it.group === undefined || h.group === it.group))?.wall ?? "front";
  const offFace = (w: string) => w === "left" || w === "right" || w === "top" || w === "bottom";
  // PRs and ports the cut list puts on a side, the top or the bottom (#775, #1065), where it puts them.
  const sides: GroupHole[] = [];
  for (const h of cut?.holes ?? []) {
    if (!h.wall || !offFace(h.wall) || !(isKind(h, "pr") || isKind(h, "port"))) continue;
    const kind: Item["kind"] = isKind(h, "pr") ? "pr" : "port";
    const it = others.find((x) => x.kind === kind && (kind !== "pr" || h.group === undefined || x.group === h.group));
    const dia = h.diameter ?? it?.diameter ?? 0;
    for (const a of h.at ?? []) {
      const g = h.group !== undefined ? { group: h.group } : {};
      if (h.wall === "left" || h.wall === "right") sides.push({ kind, diameter: dia, on: h.wall, x: D - a.x, y: H - a.y, ...g });
      else sides.push({ kind, diameter: dia, on: h.wall as "top" | "bottom", x: D - a.y, z: a.x, ...g });
    }
  }
  // A front or back row typed at a centre (#1065): the row moves there as a whole.
  const typed = (holes: GroupHole[]): GroupHole[] => {
    if (!d) return holes;
    const out = holes.map((h) => ({ ...h }));
    const keys = new Set(out.filter((h) => h.kind === "pr" || h.kind === "port").map((h) => `${h.kind}:${h.group ?? 0}`));
    for (const key of keys) {
      const [kind, gs] = key.split(":");
      const row = out.filter((h) => `${h.kind}:${h.group ?? 0}` === key && (h.on === "baffle" || h.on === "back" || h.on === undefined));
      if (!row.length) continue;
      const want = frontRowAt(d, kind === "pr" ? Number(gs) : 0, W, row[0]!.on === "back" ? "back" : "front");
      if (!want) continue;
      const cz = row.reduce((a, h) => a + (h.z ?? W / 2), 0) / row.length;
      const cy = row.reduce((a, h) => a + (h.y ?? H / 2), 0) / row.length;
      const dz = want.x !== undefined ? want.x - cz : 0, dy = want.y !== undefined ? H - want.y - cy : 0;
      for (const h of row) {
        h.z = (h.z ?? W / 2) + dz;
        h.y = (h.y ?? H / 2) + dy;
      }
    }
    return out;
  };
  // The speaker's front (#727): every way's cutout where Layout puts it, the PRs and ports below
  // them or on the back. A 1-way cabinet keeps the cut list's back, sides, top and bottom; one
  // carrying other ways (its chambers aren't in the cut list's sums) only an asked-for back.
  const f = cabinetFront(s);
  const alone = f.holes.length === 0 && f.chambers.length === 0;
  const onSide = (h: Item) => alone && offFace(wallOf(h));
  const toBack = (h: Item) => (alone ? wallOf(h) === "back" : askedWallOf(d) === "back");
  const placed = others.filter((h) => !onSide(h));
  const cab = frontLayout(
    s,
    drivers[0]?.diameter ?? 0,
    placed.map((h) => ({ kind: h.kind === "pr" ? ("pr" as const) : ("port" as const), diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), ...(toBack(h) ? { on: "back" as const } : {}), row: h.group ?? 0, rowY: frontRowAt(d, h.kind === "pr" ? (h.group ?? 0) : 0, W, "back")?.y })),
  );
  if (cab) {
    notes.push(...cab.notes);
    if (cut && alone) decided.push(...cut.notes);
    let n = 0;
    const holes = cab.holes.map((h): GroupHole => {
      const g = h.kind === "driver" ? undefined : placed[n++]?.group;
      return { kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), on: h.on === "back" ? "back" : "baffle", y: H - h.y, z: h.x, ...(g !== undefined ? { group: g } : {}) };
    });
    // The higher ways' ports and passive radiators, each where its own space has it (#1190).
    const higher = (cabinetPlan(s)?.spaces ?? [])
      .filter((sp) => sp.way !== 0)
      .flatMap((sp) => sp.vents.map((v): GroupHole => ({ kind: v.kind, diameter: v.diameter, ...(v.slot ? { slot: v.slot } : {}), on: v.on === "back" ? "back" : "baffle", y: H - v.y, z: v.x, way: sp.way })));
    const all = [...typed(holes), ...higher, ...(alone ? sides : [])];
    return { holes: all, notes, decided, cabinet: true };
  }
  const front = [...drivers];
  const back: Item[] = [];
  for (const it of others) {
    const w = wallOf(it);
    if (w === "back") back.push(it);
    else if (!offFace(w)) front.push(it);
  }
  if (cut) decided.push(...cut.notes);
  const place = (items: Item[], on: "baffle" | "back"): GroupHole[] =>
    line(items, iw, ih, on === "back" ? "back" : "baffle").map((h, k) => ({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), on, y: h.slot && linkedSlotFold(s) ? wall + h.slot.height / 2 : H / 2 + (h.v ?? 0), z: W / 2 + (on === "back" ? -1 : 1) * (h.u ?? 0), ...(items[k]!.group !== undefined ? { group: items[k]!.group } : {}) }));
  const all = [...typed([...place(front, "baffle"), ...place(back, "back")]), ...sides];
  return { holes: all, notes, decided, cabinet: false };
}

/**
 * The passive radiators and ports cut in the box's front or back, for Build's Front and Side
 * views (#831 follow-up), none of those in the sides, the top or the bottom (#2014): cm from the outside left (seen from the front) and top, diameter cm.
 */
export function faceHolesOf(s: AppState): { kind: "pr" | "port"; on: "front" | "back"; x_cm: number; y_cm: number; d_cm: number; slot?: { w_cm: number; h_cm: number }; way: number; group: number }[] {
  if (s.volume.shape !== "box" || bandpassBuildOf(s)) return [];
  const W = s.volume.width_cm * 10, H = s.volume.height_cm * 10;
  // One cabinet (#1052): the higher ways' ports and PRs, each in its own space.
  const higher = (cabinetPlan(s)?.spaces ?? [])
    .filter((sp) => sp.way !== 0)
    .flatMap((sp) => sp.vents.map((v) => ({ kind: v.kind, on: v.on, x_cm: v.x / 10, y_cm: v.y / 10, d_cm: v.diameter / 10, ...(v.slot ? { slot: { w_cm: v.slot.width / 10, h_cm: v.slot.height / 10 } } : {}), way: sp.way, group: 0 })));
  try {
    return [...higher, ...boxHoles(s)
      .holes.filter((h) => h.way === undefined && (h.kind === "pr" || h.kind === "port") && ["baffle", "back"].includes(h.on ?? "baffle"))
      .map((h) => ({
        kind: h.kind as "pr" | "port",
        on: h.on === "back" ? ("back" as const) : ("front" as const),
        x_cm: (h.z ?? W / 2) / 10,
        y_cm: (H - (h.y ?? H / 2)) / 10,
        d_cm: h.diameter / 10,
        ...(h.slot ? { slot: { w_cm: h.slot.width / 10, h_cm: h.slot.height / 10 } } : {}),
        way: 0,
        group: h.group ?? 0,
      }))];
  } catch {
    return higher;
  }
}

/** A cut hole in the cabinet's frame (mm): x from the outside left as seen from the front, y from the outside top, z from the outside front. */
export interface CabinetSpot {
  kind: "pr" | "port";
  group: number;
  wall: "front" | "back" | "left" | "right" | "top" | "bottom";
  x: number;
  y: number;
  z: number;
}

/**
 * Where Build cuts the lowest way's (or a 1-way box's) drivers, ports and passive radiators, in the
 * cabinet's frame (#1065): the simulation's distance from the cone comes from here, so the charts
 * follow the drawing. Null when the box isn't built (not a box shape, a bandpass, nothing linked).
 */
export function cabinetSpotsOf(s: AppState): { W: number; H: number; D: number; cones: { x: number; y: number }[]; spots: CabinetSpot[] } | null {
  const v = s.volume;
  if (v.shape !== "box" || bandpassBuildOf(s) || !linkedDesign(s)) return null;
  const W = v.width_cm * 10, H = v.height_cm * 10, D = v.depth_cm * 10;
  try {
    const holes = boxHoles(s).holes;
    const cones = holes.filter((h) => h.kind === "driver" && (h.on ?? "baffle") === "baffle").map((h) => ({ x: h.z ?? W / 2, y: H - (h.y ?? H / 2) }));
    const spots: CabinetSpot[] = [];
    for (const h of holes) {
      // The lowest way's own only: a higher way's port averaged in moved its place and distance (#1752).
      if ((h.kind !== "pr" && h.kind !== "port") || h.way !== undefined) continue;
      const on = h.on ?? "baffle";
      const y = H - (h.y ?? H / 2);
      const base = { kind: h.kind as "pr" | "port", group: h.group ?? 0, y };
      if (on === "baffle") spots.push({ ...base, wall: "front", x: h.z ?? W / 2, z: 0 });
      else if (on === "back") spots.push({ ...base, wall: "back", x: h.z ?? W / 2, z: D });
      else if (on === "top" || on === "bottom") spots.push({ ...base, wall: on, x: h.z ?? W / 2, y: on === "top" ? 0 : H, z: D - (h.x ?? D / 2) });
      else spots.push({ ...base, wall: on, x: on === "left" ? 0 : W, z: D - (h.x ?? D / 2) });
    }
    return { W, H, D, cones, spots };
  } catch {
    return null;
  }
}

/** The PR items as the cut list's groups (#999): one entry per group, in order. */
function prGroupItems(prs: readonly Item[]): { count: number; cutout: number }[] {
  const out: { count: number; cutout: number }[] = [];
  for (const h of prs) {
    const k = h.group ?? 0;
    while (out.length <= k) out.push({ count: 0, cutout: h.diameter });
    if (out[k]!.count === 0) out[k]!.cutout = h.diameter;
    out[k]!.count++;
  }
  return out;
}

/**
 * The box's cut list as the build sheet builds it, for where its PRs and ports go (null: no wall
 * entered or no inside). The holes come from holeItems, so they match the 3D view's.
 */
export function boxCutOf(s: AppState, items = holeItems(s)): CutList | null {
  const v = s.volume;
  if (!(v.wall_mm > 0)) return null;
  const d = linkedDesign(s);
  const on = askedWallOf(d);
  const prs = items.others.filter((h) => h.kind === "pr");
  const ports = items.others.filter((h) => h.kind === "port");
  try {
    return cutList({
      width: v.width_cm * 10,
      height: v.height_cm * 10,
      depth: v.depth_cm * 10,
      wall: v.wall_mm,
      ...(items.drivers.length ? { drivers: { count: items.drivers.length, cutout: items.drivers[0]!.diameter } } : {}),
      ...(prs.length ? { prs: { count: prs.length, cutout: prs[0]!.diameter, ...(on ? { on } : {}), groups: cutGroups(d, prGroupItems(prs)) } } : {}),
      ...(ports.length && d?.kind === "vented"
        ? { ports: { count: ports.length, length: d.length_cm * 10, ...(ports[0]!.slot ? { slot: ports[0]!.slot } : { holeDiameter: ports[0]!.diameter }), ...(on ? { on } : {}), ...(cutAtOf(d) ? { at: cutAtOf(d)! } : {}) } }
        : {}),
    });
  } catch {
    return null;
  }
}

/** A box's port or passive radiators that Build puts on another wall than its Position asks for (#901). */
export interface VentMove {
  /** The wall that matches where Build puts them ("side": both sides). */
  to: "front" | "back" | "side" | "left" | "right" | "top" | "bottom";
  /** "beside the driver", "on the back"…: the wall asked for (the simulation follows where Build puts them, #1065). */
  from: string;
  /** "one on each side", "on the back"…: where Build puts them. */
  where: string;
  /** How many holes moved. */
  count: number;
}

/**
 * Where the cut list moves the linked box's port or PRs, when they don't fit the wall its Position
 * asks for; null when they fit (or the cabinet isn't a plain box of its own: a speaker's shared
 * cabinet lays its front out differently). The same cut list Build shows, so the two can't disagree.
 */
export function ventMoveOf(s: AppState): VentMove | null {
  if (s.volume.shape !== "box" || bandpassBuildOf(s)) return null;
  try {
    const f = cabinetFront(s);
    if (f.holes.length > 0 || f.chambers.length > 0) return null;
    const m = boxCutOf(s)?.moved?.[0];
    if (!m) return null;
    return { to: m.placed === "sides" ? "side" : m.placed, from: m.from, where: m.to, count: m.count };
  } catch {
    return null;
  }
}

/**
 * The PR and port cutouts on the box's sides (cm from the outside front and top, diameter cm), for
 * the Side view: the near (left) side's, and a row cut in the right side only (`far`, #1065).
 */
export function sideHolesOf(s: AppState): { x_cm: number; y_cm: number; d_cm: number; kind: Item["kind"]; group: number; far: boolean; both: boolean }[] {
  if (s.volume.shape !== "box" || bandpassBuildOf(s)) return [];
  const D = s.volume.depth_cm * 10, H = s.volume.height_cm * 10;
  try {
    const holes = boxHoles(s).holes.filter((h) => (h.on === "left" || h.on === "right") && (h.kind === "pr" || h.kind === "port"));
    const key = (h: GroupHole) => `${h.kind}:${h.group ?? 0}`;
    const near = new Set(holes.filter((h) => h.on === "left").map(key));
    const far = new Set(holes.filter((h) => h.on === "right").map(key));
    return holes
      .filter((h) => h.on === "left" || !near.has(key(h)))
      .map((h) => ({ x_cm: (D - (h.x ?? D / 2)) / 10, y_cm: (H - (h.y ?? H / 2)) / 10, d_cm: h.diameter / 10, kind: h.kind as Item["kind"], group: h.group ?? 0, far: h.on === "right", both: near.has(key(h)) && far.has(key(h)) }));
  } catch {
    return [];
  }
}

/** The slot port walls and dividers of the calculator's box, as the 3D view draws them (for the FreeCAD macro). */
export function boxInsidePieces(s: AppState): SolidPanel[] {
  if (s.volume.shape !== "box") return [];
  try {
    return boxCutSet(s).set.panels.filter((p) => p.id.startsWith("slot-wall-") || p.id === "below-divider" || p.id === "spare-divider");
  } catch {
    return [];
  }
}

/**
 * The 3D mesh of the box in the volume calculator, built as its build sheet says (a box: front
 * and back full size, sides inside; a wedge: the sides cover everything) with its holes; for a
 * tube, a sphere or a tapered box, the pieces it is usually made from. Throws a RangeError
 * (with a message to show) when the shape can't be built as entered.
 */
/**
 * The speaker's folded line as built (#874): the box from the fold's outside, the driver cutout
 * where the line puts it, the mouth (or port) opening, and the dividers inside (null: not a line,
 * or it can't be folded).
 */
export function foldPanelSet(s: AppState): PanelSet | null {
  const k = buildKind(s);
  if (k.kind !== "line") return null;
  const cab = tlCabinet(s, k.line);
  if (!cab) return null;
  const f = cab.fold;
  // Chambers above the line (D6): the box is taller by `top`, the fold sits below them.
  const top = cab.top;
  const W = cab.outside.width, H = cab.outside.height, D = cab.outside.depth, T = Math.max(1, s.volume.wall_mm);
  const holes: BoxHole[] = [];
  const cut = s.volume.driverCutout_mm > 0 ? s.volume.driverCutout_mm : cutoutFromSd(s.ts.sd_cm2 ?? 50);
  if (f.driverFromTop !== null && !f.driverOnDivider && !f.horn) for (let n = 0; n < Math.max(1, s.drivers); n++) holes.push({ kind: "driver", diameter: cut, on: "baffle", y: H - top - f.driverFromTop, z: W / 2 });
  for (const ch of cab.chambers) for (let n = 0; n < Math.max(1, ch.drivers); n++) holes.push({ kind: "driver", diameter: ch.cutout, on: "baffle", y: H - ch.y - ch.h / 2, z: W / 2 });
  // The mouth (a line) or the port's opening: across the inside width, at the top or the bottom.
  const mh = f.mouth.height;
  if (mh > 0) holes.push({ kind: "port", diameter: mh, slot: { width: W - 2 * T, height: mh }, on: f.mouth.panel === "front" ? "baffle" : "back", y: f.mouth.at === "top" ? H - T - mh / 2 : T + mh / 2, z: W / 2 });
  const set = buildBoxCutPanels({ width: W, height: H, depth: D, wall: T, holes });
  // Dividers (and a horn's boards) from the side drawing: x front to back, y top down → 3D x back to front, y up.
  foldShapes(f, T)
    .filter((r) => r.kind === "divider")
    .forEach((r, n) => {
      const x0 = D - r.x - r.w, x1 = D - r.x, y0 = H - top - r.y - r.h, y1 = H - top - r.y;
      set.panels.push({ id: `fold-divider-${n + 1}`, name: `Divider ${n + 1}`, role: "chamber", profile: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], axis: "z", z0: T, z1: W - T, thickness: r.w, blank: { a: Math.max(r.h, W - 2 * T), b: Math.min(r.h, W - 2 * T) }, inside: true });
    });
  // Each chamber's board: under the chamber, across the inside (the lowest one is the line's top).
  for (const ch of cab.chambers) {
    const y1 = H - ch.y - ch.h, y0 = y1 - T;
    set.panels.push({ id: `tl-chamber-${ch.way}`, name: `Board under the ${ch.name.toLowerCase()} chamber`, role: "chamber", profile: [[T, y0], [D - T, y0], [D - T, y1], [T, y1]], axis: "z", z0: T, z1: W - T, thickness: T, blank: { a: Math.max(W, D) - 2 * T, b: Math.min(W, D) - 2 * T }, inside: true });
  }
  return set;
}

export function meshForState(s: AppState): PreviewMesh {
  const v = s.volume;
  // A wall of 0 means inside dimensions were entered: draw a thin wall rather than nothing.
  const wall = Math.max(1, v.wall_mm);
  const { drivers, others } = holeItems(s);
  const notes: string[] = [];
  // A line of holes that doesn't fit is still drawn (spread evenly), with a note.
  const line = (items: Item[], across: number, up: number, where: string) => {
    if (items.length && !fits(items, across, up)) notes.push(`${listName(items)} on the ${where}: drawn overlapping.`);
    return lineOn(items, across, up);
  };
  const decided: string[] = [];
  const done = (m: BoxMesh): PreviewMesh => ({ ...m, notes, decided });
  // The speaker's woofer box is a folded line (#874): that is what's built.
  const fold = foldPanelSet(s);
  if (fold) return done(panelSetMesh(fold));
  // An open baffle (#874): its board and frame, as built.
  const k = buildKind(s);
  if (k.kind === "ob") return done(panelSetMesh(obPanels(obBuildOf(s, k.ob))));
  // An infinite baffle (#874 D2): its mounting board.
  if (k.kind === "ib") return done(panelSetMesh(obPanels(ibBuildOf(s))));
  switch (v.shape) {
    case "box": {
      const b = boxCutSet(s);
      notes.push(...b.notes);
      decided.push(...b.decided);
      return { ...done(panelSetMesh(b.set)), ...(b.bare.length ? { bare: b.bare } : {}) };
    }
    case "wedge": {
      const d = { ...wedgeDimsOf(v), wall };
      const g = wedgeGeometry(d);
      const run = v.slope === "front" ? g.insideSlant : g.insideHeight;
      const items = [...drivers, ...others];
      const specs = line(items, g.insideWidth, run, "baffle");
      // One driver alone: where the calculator puts it (Driver at), else the middle.
      const at0 = items.length === 1 && v.driverAt_mm !== null ? v.driverAt_mm : run / 2;
      return done(
        panelSetMesh(
          buildWedgePanels({
            ...d,
            slope: v.slope,
            joinery: v.joinery,
            holes: specs.map((h) => ({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), at: at0 + (h.v ?? 0), z: d.width / 2 + (h.u ?? 0) })),
          }),
        ),
      );
    }
    case "cylinder": {
      const D = v.diameter_cm * 10;
      const inner = D - 2 * wall;
      const items = [...drivers, ...others];
      if (items.length && !lineFits(items.map((h) => along(h, true)), inner, MARGIN)) notes.push(`${listName(items)} on the top cap: drawn overlapping.`);
      return done(cylinderMesh({ diameter: D, length: v.height_cm * 10, wall, capWall: Math.max(1, v.capWall_mm ?? v.wall_mm), holes: lineOn(items, inner, 0) }));
    }
    case "sphere": {
      const D = v.diameter_cm * 10;
      const items = [...drivers, ...others];
      // Round the front: about a quarter of the way round each side.
      const room = (Math.PI * D) / 2.5;
      if (items.length && !lineFits(items.map((h) => along(h, true)), room, MARGIN)) notes.push(`${listName(items)} on the front: drawn overlapping.`);
      return done(sphereMesh({ diameter: D, wall, holes: lineOn(items, room, 0) }));
    }
    case "frustum": {
      const W1 = v.width_cm * 10, W2 = v.topWidth_cm * 10, D1 = v.depth_cm * 10, D2 = v.topDepth_cm * 10, H = v.height_cm * 10;
      return done(frustumMesh({ bottomWidth: W1, bottomDepth: D1, topWidth: W2, topDepth: D2, height: H, wall, holes: taperHoles(drivers, others, W1, W2, D1, D2, H, wall, notes) }));
    }
  }
}

/** A way's driver on the baffle with no hole cut for it (its cutout isn't known, #1128): centre on the baffle's outside face (mm) and its outward normal. */
export interface FrameOnly {
  way: number;
  center: PanelHole["center"];
  normal: PanelHole["normal"];
}

/** A drawn box, with what couldn't be placed as built ("The 2 passive radiators don't fit…"). */
export type PreviewMesh = BoxMesh & {
  notes: string[];
  /** What the cut list chose for you (holes moved to another wall): shown as a note, not a Checks issue. */
  decided: string[];
  /** Drivers drawn on the baffle without a hole (#1128). */
  bare?: FrameOnly[];
};

const KIND_NAME: Record<PanelHole["kind"], [string, string]> = {
  driver: ["driver", "drivers"],
  pr: ["passive radiator", "passive radiators"],
  port: ["port", "ports"],
};
/** "The driver doesn't fit" / "The 2 passive radiators don't fit" / "The driver and 2 passive radiators don't fit". */
function listName(items: Item[]): string {
  const parts = groupsOf(items).map((g) => (g.length === 1 ? `the ${KIND_NAME[g[0]!.kind][0]}` : `${g.length} ${KIND_NAME[g[0]!.kind][1]}`));
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
  const one = items.length === 1;
  return `${text[0]!.toUpperCase()}${text.slice(1)}${one ? " doesn't" : " don't"} fit`;
}

/**
 * Holes on a tapered box: the drivers on the front; each other group (all the PRs, all the ports)
 * on the front with them if it fits, else the back, then a side. Each wall takes one column up
 * its slant, checked against the wall's width where each hole sits.
 */
function taperHoles(drivers: Item[], others: Item[], W1: number, W2: number, D1: number, D2: number, H: number, t: number, notes: string[]): HoleSpec[] {
  // Usable inside size of each wall: its outside width less a wall each side, its slant less a wall each end.
  const face = (b: number, top: number, run: number) => ({ bottom: b - 2 * t, top: Math.max(0, top - 2 * t), slant: Math.hypot(H, run) - 2 * t });
  const walls: Record<TaperWall, ReturnType<typeof face>> = {
    front: face(W1, W2, (D1 - D2) / 2),
    back: face(W1, W2, (D1 - D2) / 2),
    left: face(D1, D2, (W1 - W2) / 2),
    right: face(D1, D2, (W1 - W2) / 2),
  };
  // Up the slant a slot takes its height; across, its width.
  const column = (items: Item[], w: TaperWall): number[] | null => {
    const f = walls[w];
    const up = items.map((h) => (h.slot ? h.slot.height : h.diameter));
    const vs = taperColumn(up, f.bottom, f.top, f.slant, MARGIN);
    if (!vs) return null;
    const width = (y: number) => f.bottom + ((f.top - f.bottom) * (y + f.slant / 2)) / f.slant;
    return items.every((h, k) => !h.slot || Math.min(width(vs[k]! - up[k]! / 2), width(vs[k]! + up[k]! / 2)) >= h.slot.width + 2 * MARGIN) ? vs : null;
  };
  const on: Record<TaperWall, Item[]> = { front: [...drivers], back: [], left: [], right: [] };
  if (drivers.length && !column(drivers, "front")) notes.push(`${listName(drivers)} on the front wall: drawn overlapping.`);
  for (const g of groupsOf(others)) {
    const w = (["front", "back", "left", "right"] as const).find((x) => column([...on[x], ...g], x));
    if (w) on[w].push(...g);
    else {
      on.back.push(...g);
      notes.push(`${listName(g)} on any wall: drawn overlapping on the back.`);
    }
  }
  return (Object.keys(on) as TaperWall[]).flatMap((w) => {
    const items = on[w];
    const vs = column(items, w) ?? lineUp(items.map((h) => (h.slot ? h.slot.height : h.diameter)), walls[w].slant, MARGIN);
    return items.map((h, k) => ({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), v: vs[k]!, on: w }));
  });
}

/** Items of one kind together (all the PRs, all the ports), so a group moves as one. */
function groupsOf(items: Item[]): Item[][] {
  const out: Item[][] = [];
  for (const h of items) {
    const g = out.find((x) => x[0]!.kind === h.kind);
    if (g) g.push(h);
    else out.push([h]);
  }
  return out;
}

const SHAPE_NAME: Record<AppState["volume"]["shape"], string> = {
  box: "box",
  wedge: "car wedge",
  cylinder: "tube",
  sphere: "sphere",
  frustum: "tapered box",
};

/** "3D view of the car wedge: 6 pieces (…)." for screen readers. */
export function sceneSummary(shape: AppState["volume"]["shape"], parts: MeshPart[]): string {
  const names: string[] = [];
  const count = parts.length;
  for (const p of parts) {
    const n = p.name.toLowerCase();
    if (!names.includes(n)) names.push(n);
  }
  const holes = parts.reduce((s, p) => s + p.holes.length, 0);
  return `3D view of the ${SHAPE_NAME[shape]}: ${count} pieces (${names.join(", ")})${holes ? `, ${holes} ${holes === 1 ? "hole" : "holes"} for drivers and ports` : ""}.`;
}

const HOLE_NAME: Record<PanelHole["kind"], [string, string]> = {
  driver: ["driver cutout", "driver cutouts"],
  pr: ["passive radiator cutout", "passive radiator cutouts"],
  port: ["port hole", "port holes"],
};

/** What a piece is and what to cut it to, in the reader's units ("Side: cut 450 × 414, 18 thick"). */
export function partLabel(p: MeshPart, mm: (x: number) => string): string {
  let size = "";
  if (p.role === "cap") size = `⌀ ${mm(p.diameter!)} disc, ${mm(p.thickness!)} thick`;
  else if (p.role === "tube") size = `⌀ ${mm(p.diameter!)} outside, ${mm(p.length!)} long, ${mm(p.thickness!)} wall`;
  else if (p.role === "shell") size = `half of a ⌀ ${mm(p.diameter!)} sphere, ${mm(p.thickness!)} wall`;
  else if (p.blank) size = `cut ${mm(p.blank.a)} × ${mm(p.blank.b)}${p.thickness ? `, ${mm(p.thickness)} thick` : ""}`;
  const counts = new Map<PanelHole["kind"], number>();
  for (const h of p.holes) counts.set(h.kind, (counts.get(h.kind) ?? 0) + 1);
  const holes = [...counts].map(([k, n]) => `${n} ${HOLE_NAME[k][n === 1 ? 0 : 1]}`);
  return `${p.name}: ${size}${holes.length ? `; ${holes.join(", ")}` : ""}`;
}

/** Ticking "Show the inside" keeps the box as it is: assembled, its outer walls are drawn see-through (#1052 D13). */
export const explodeForInside = (_on: boolean, explode: number): number => explode;
