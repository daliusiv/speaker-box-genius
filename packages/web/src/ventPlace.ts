/**
 * Where a box's port row and passive radiator groups are cut, and how far that puts them from
 * the cone (#1065). The simulation takes its distances from here, so the charts follow the
 * drawing and the cut list (D6).
 *
 * Two distances from one place (D10):
 * - on axis (SPL "on-axis", the default, as WinISD): how much farther than the cone the hole is
 *   from a listener in front. A hole on the front: 0. On a side, the top or the bottom: from the
 *   hole round the front edge. On the back: to its nearest edge, then the depth.
 * - apart (SPL "from radiated power", as Hornresp's Acoustic Path Length): the shortest way over
 *   the cabinet's outside between the cone and the hole.
 */
import { cabinetSpotsOf, type CabinetSpot } from "./preview3d.ts";
import { cabinetPlan } from "./sections.ts";
import { backDepthOf, linkedDesign, useVentPlacement } from "./sim.ts";
import { prGroupsOf } from "./prMounting.ts";
import { canonical, speakerDesign, viewOf, wayName } from "./speaker.ts";
import { WAY_LETTER } from "./wayStyle.ts";
import { VENT_WALLS, type AppState, type DesignState, type VentPlace, type VentWall } from "./state.ts";

/** A hole in the cabinet's frame (mm): x from the outside left seen from the front, y from the top, z from the front. */
export interface Spot {
  wall: "front" | "back" | "left" | "right" | "top" | "bottom";
  x: number;
  y: number;
  z: number;
}

/** One port row's or PR group's place as built, and its two distances from the cone (cm). */
export interface PlacedGroup {
  /** The walls its holes are on (two for a pair split over the sides). */
  walls: Spot["wall"][];
  /** Its holes' centres. */
  spots: Spot[];
  onAxis_cm: number;
  apart_cm: number;
}

/** How much farther than the cone a hole is from a listener in front (mm). */
export function onAxisPath(spot: Spot, box: { W: number; H: number; D: number }): number {
  const { W, H, D } = box;
  if (spot.wall === "front") return 0;
  if (spot.wall === "back") return D + Math.max(0, Math.min(spot.x, W - spot.x, spot.y, H - spot.y));
  return Math.max(0, spot.z);
}

/** The shortest way over the cabinet's outside from the cone (on the front) to a hole (mm). */
export function apartPath(cone: { x: number; y: number }, spot: Spot, box: { W: number; H: number; D: number }): number {
  const { W, H, D } = box;
  const dx = spot.x - cone.x, dy = spot.y - cone.y;
  switch (spot.wall) {
    case "front":
      return Math.hypot(dx, dy);
    case "left":
      return Math.hypot(cone.x + spot.z, dy);
    case "right":
      return Math.hypot(W - cone.x + spot.z, dy);
    case "top":
      return Math.hypot(dx, cone.y + spot.z);
    case "bottom":
      return Math.hypot(dx, H - cone.y + spot.z);
    case "back":
      return Math.min(
        Math.hypot(cone.x + D + spot.x, dy),
        Math.hypot(W - cone.x + D + (W - spot.x), dy),
        Math.hypot(dx, cone.y + D + spot.y),
        Math.hypot(dx, H - cone.y + D + (H - spot.y)),
      );
  }
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Holes grouped (one entry per PR group; a port row is group 0), with both distances from the nearest cone. */
function groupsOf(box: { W: number; H: number; D: number }, cones: { x: number; y: number }[], spots: (Spot & { group: number })[]): PlacedGroup[] {
  const out: PlacedGroup[] = [];
  const cs = cones.length ? cones : [{ x: box.W / 2, y: box.H / 2 }];
  for (const sp of spots) {
    const g = (out[sp.group] ??= { walls: [], spots: [], onAxis_cm: 0, apart_cm: 0 });
    g.spots.push(sp);
    if (!g.walls.includes(sp.wall)) g.walls.push(sp.wall);
  }
  for (let k = 0; k < out.length; k++) {
    const g = (out[k] ??= { walls: [], spots: [], onAxis_cm: 0, apart_cm: 0 });
    g.onAxis_cm = mean(g.spots.map((sp) => onAxisPath(sp, box))) / 10;
    g.apart_cm = mean(g.spots.map((sp) => Math.min(...cs.map((c) => apartPath(c, sp, box))))) / 10;
  }
  return out;
}

const fromCut = (sp: CabinetSpot): Spot & { group: number } => ({ wall: sp.wall, x: sp.x, y: sp.y, z: sp.z, group: sp.group });

/**
 * Every boxed way's ports and PR groups as Build cuts them, keyed `<way>:<design id>` (the box in
 * the speaker of that way). Only a Box-shaped cabinet linked to the box: other boxes aren't built.
 */
function placedOf(s: AppState): Map<string, PlacedGroup[]> {
  const c = canonical(s);
  const out = new Map<string, PlacedGroup[]>();
  const spots = cabinetSpotsOf(c);
  const d0 = linkedDesign(c);
  if (spots && d0 && (d0.kind === "vented" || d0.kind === "pr")) {
    out.set(`0:${d0.id}`, groupsOf(spots, spots.cones, spots.spots.map(fromCut)));
  }
  const plan = c.volume.shape === "box" ? cabinetPlan(c) : null;
  if (plan) {
    const box = { W: plan.size.width_cm * 10, H: plan.size.height_cm * 10, D: plan.size.depth_cm * 10 };
    for (const sp of plan.spaces) {
      if (sp.way === 0 || !sp.vents.length) continue;
      const view = viewOf(c, sp.way);
      const d = speakerDesign(view, c.speaker.ways[sp.way]!.inSpeaker);
      if (!d || (d.kind !== "vented" && d.kind !== "pr")) continue;
      // The space's holes in the design's group order (each group's holes together).
      const counts = d.kind === "pr" ? [d.count, ...d.extra.map((g) => g.count)] : [sp.vents.length];
      let k = 0, left = counts[0] ?? 0;
      const sps = sp.vents.map((v) => {
        while (left <= 0 && k < counts.length - 1) left = counts[++k]!;
        left--;
        return { wall: v.on, x: v.x, y: v.y, z: v.on === "back" ? box.D : 0, group: k } as Spot & { group: number };
      });
      out.set(`${sp.way}:${d.id}`, groupsOf(box, sp.centres, sps));
    }
  }
  return out;
}

// Keyed on the parts of the project that place holes: a view and its project share one entry.
const cache = new Map<string, Map<string, PlacedGroup[]>>();
// The same project object asks again for every box and every run (#1076): no key to build then.
const byObject = new WeakMap<AppState, Map<string, PlacedGroup[]>>();
function placedCached(s: AppState): Map<string, PlacedGroup[]> {
  const known = byObject.get(s);
  if (known) return known;
  const hit = placedByKey(s);
  byObject.set(s, hit);
  return hit;
}
function placedByKey(s: AppState): Map<string, PlacedGroup[]> {
  const c = canonical(s);
  const key = JSON.stringify([c.designs, c.volume, c.speaker, c.drivers, c.ts.sd_cm2]);
  let hit = cache.get(key);
  if (!hit) {
    try {
      hit = placedOf(c);
    } catch {
      hit = new Map();
    }
    cache.set(key, hit);
    if (cache.size > 16) cache.delete(cache.keys().next().value!);
  }
  return hit;
}

/** A box's port row / PR groups as Build cuts them; null when the box isn't built in a Box-shaped cabinet. */
export function placedVentsOf(s: AppState, d: DesignState): PlacedGroup[] | null {
  if (d.kind !== "vented" && d.kind !== "pr") return null;
  const way = s.speaker?.viewWay ?? 0;
  return placedCached(s).get(`${way}:${d.id}`) ?? null;
}

/** Where a box asks its port row or PR group g to go (absent = the front; a later group without one: with group 1). */
export function ventPlaceOf(d: DesignState, g = 0): VentPlace {
  if (d.kind !== "vented" && d.kind !== "pr") return { wall: "front" };
  if (g > 0 && d.kind === "pr") return d.extra[g - 1]?.vent ?? d.vent ?? { wall: "front" };
  return d.vent ?? { wall: "front" };
}

/**
 * A box that isn't built: its distance from the asked wall alone (cm), with the volume
 * calculator's outside depth when it's linked to this box (back: the depth; any other wall but
 * the front: half of it), else 0, as before #1065.
 */
function estimate(wall: VentWall, d: DesignState, volume?: AppState["volume"]): number {
  if (wall === "front") return 0;
  const depth = backDepthOf(d, volume) ?? 0;
  return wall === "back" ? depth : depth / 2;
}

/**
 * The distances the simulation uses for a box's port row / PR groups (cm, one per group): a typed
 * "Further away by…" first (D9), else where Build cuts them, in the SPL mode's sense, else the
 * asked wall's estimate. Null for a box with no port or PRs.
 */
export function ventDistancesOf(s: AppState, d: DesignState, mode: "on-axis" | "power" = s.settings.lineSpl): number[] | null {
  if (d.kind !== "vented" && d.kind !== "pr") return null;
  const n = d.kind === "pr" ? 1 + d.extra.length : 1;
  if (d.ventAt === "custom") return Array.from({ length: n }, () => d.ventDistance_cm ?? 0);
  const placed = placedVentsOf(s, d);
  const power = mode === "power";
  return Array.from({ length: n }, (_, g) => {
    const p = placed?.[g];
    if (p && p.spots.length) return Math.round((power ? p.apart_cm : p.onAxis_cm) * 10) / 10;
    return estimate(ventPlaceOf(d, g).wall, d, s.volume);
  });
}

/**
 * How far apart a PR box's groups are, in pairs (cm, [i][j]), where Build cuts them: the nearest two
 * holes of the two groups, in a straight line (#1076: radiated power counts each pair at its spacing;
 * the way round the box can be longer). Null with one group, a typed distance, or when it isn't built.
 */
export function ventSpacingsOf(s: AppState, d: DesignState): number[][] | null {
  if (d.kind !== "pr" || !d.extra.length || d.ventAt === "custom") return null;
  const placed = placedVentsOf(s, d);
  const n = 1 + d.extra.length;
  if (!placed || placed.length < n || placed.slice(0, n).some((g) => !g?.spots.length)) return null;
  const near = (a: PlacedGroup, b: PlacedGroup) => Math.min(...a.spots.flatMap((p) => b.spots.map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))));
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : Math.round(near(placed[i]!, placed[j]!)) / 10)));
}

useVentPlacement(ventDistancesOf, ventSpacingsOf);

/** Boxes › Position's four choices (and Build's PR menu): the asked wall, or a typed distance. */
export type PositionChoice = "front" | "back" | "sides" | "custom";

/** Which Position choice a box shows: a typed distance, else its wall (a single side counts as the sides, the top or bottom as the front, until Build places them). */
export function positionChoiceOf(d: DesignState): PositionChoice {
  if (d.kind !== "vented" && d.kind !== "pr") return "front";
  if (d.ventAt === "custom") return "custom";
  const w = d.vent?.wall ?? "front";
  return w === "back" ? "back" : w === "sides" || w === "left" || w === "right" ? "sides" : "front";
}

/** The fields a Position choice writes. A new wall drops the typed centre (U4); a typed distance keeps the place. */
export function positionPatch(d: DesignState, choice: PositionChoice, distance_cm?: number): { vent?: VentPlace; ventAt?: "custom"; ventDistance_cm?: number } {
  const vent = d.kind === "vented" || d.kind === "pr" ? d.vent : undefined;
  if (choice === "custom") return { vent, ventAt: "custom", ventDistance_cm: distance_cm ?? (d.kind === "vented" || d.kind === "pr" ? d.ventDistance_cm : undefined) ?? 30 };
  const same = vent && (vent.wall === choice || (choice === "sides" && (vent.wall === "left" || vent.wall === "right")));
  return { vent: choice === "front" && !same ? undefined : same ? vent : { wall: choice }, ventAt: undefined };
}

/** A wall as text: "front", "back", "left side", "both sides"… */
export function ventWallName(w: VentWall | undefined): string {
  return w === "sides" ? "both sides" : w === "left" || w === "right" ? `${w} side` : (w ?? "front");
}

/** The two position fields' names on a wall (D15: as seen from outside it). */
export function wallFieldNames(w: VentWall): [string, string] {
  if (w === "left" || w === "right" || w === "sides") return ["From front", "From top"];
  if (w === "top" || w === "bottom") return ["From left", "From front"];
  return ["From left", "From top"];
}

/**
 * Where Build cut a box's port row or PR group g, in that wall's own frame (cm, D15): its wall as the
 * Wall menu names it ("sides" when split over both) and its centre. Null when the box isn't built.
 */
export function shownPlaceOf(s: AppState, d: DesignState, g: number): { wall: VentWall; x_cm: number; y_cm: number } | null {
  const p = placedVentsOf(s, d)?.[g];
  const c = canonical(s);
  if (!p || !p.spots.length) return null;
  const sides = p.walls.includes("left") && p.walls.includes("right");
  const spots = sides ? p.spots.filter((x) => x.wall === "left") : p.spots;
  const wall = (sides ? "sides" : spots[0]!.wall) as VentWall;
  const W = c.volume.width_cm * 10;
  const m = (f: (x: Spot) => number) => Math.round(mean(spots.map(f)) / 5) / 2;
  if (wall === "front") return { wall, x_cm: m((x) => x.x), y_cm: m((x) => x.y) };
  if (wall === "back") return { wall, x_cm: m((x) => W - x.x), y_cm: m((x) => x.y) };
  if (wall === "top" || wall === "bottom") return { wall, x_cm: m((x) => x.x), y_cm: m((x) => x.z) };
  return { wall, x_cm: m((x) => x.z), y_cm: m((x) => x.y) };
}

/**
 * Build › Views' lines under the drawing: every way's port row or PR groups as cut (#1752). The lowest
 * way's is plain ("Port") while it's the only way with holes; else each starts with its way's letter in
 * the drivers' table above ("SW port", "W2 port"), so the line fits beside its place.
 */
export function holePlacesOf(project: AppState): { way: number; group: number; name: string; at: { wall: VentWall; x_cm: number; y_cm: number } }[] {
  const s = canonical(project);
  if (s.volume.shape !== "box") return [];
  const rows = s.speaker.ways.flatMap((x, way) => {
    const view = viewOf(s, way);
    const d = way === 0 ? linkedDesign(s) : speakerDesign(view, x.inSpeaker);
    if (!d || (d.kind !== "vented" && d.kind !== "pr")) return [];
    const groups = d.kind === "pr" ? prGroupsOf(d).map((g, k) => ({ name: d.extra.length ? `PR ${k + 1}` : "Passive radiators", count: g.count })) : [{ name: d.count > 1 ? `Ports × ${d.count}` : "Port", count: d.count }];
    return groups.flatMap((g, group) => {
      const at = g.count > 0 ? shownPlaceOf(view, d, group) : null;
      return at ? [{ way, group, name: g.name, at }] : [];
    });
  });
  if (rows.every((r) => r.way === 0)) return rows;
  return rows.map((r) => {
    const nth = /\d+$/.exec(wayName(s, r.way))?.[0] ?? "";
    const name = r.name === "Passive radiators" ? "PRs" : r.name.startsWith("PR") ? r.name : r.name.toLowerCase();
    return { ...r, name: `${WAY_LETTER[s.speaker.ways[r.way]!.role]}${nth} ${name}` };
  });
}

/** The way the sound goes from a hole to a listener in front, in words ("Round the right side."); "" on the front. */
export function routeOf(s: AppState, d: DesignState, g: number): string {
  const p = placedVentsOf(s, d)?.[g];
  const sp = p?.spots[0];
  if (!sp || sp.wall === "front") return "";
  if (sp.wall !== "back") return "Round the front edge.";
  const c = canonical(s);
  const W = c.volume.width_cm * 10, H = c.volume.height_cm * 10;
  const edges = [
    { mm: sp.x, name: "the left side" },
    { mm: W - sp.x, name: "the right side" },
    { mm: sp.y, name: "the top" },
    { mm: H - sp.y, name: "the bottom" },
  ].sort((a, b) => a.mm - b.mm);
  return `Round ${edges[0]!.name}.`;
}

/** The Wall menu's walls for a box's port row or PR group g, each with why it can't be picked (D8, D11, D12, one cabinet). */
export function wallChoicesOf(s: AppState, d: DesignState, g: number): { wall: VentWall; off?: string; note?: string }[] {
  const c = canonical(s);
  const slot = d.kind === "vented" && d.shape === "slot";
  const count = d.kind === "pr" ? (g > 0 ? (d.extra[g - 1]?.count ?? 0) : d.count) : d.kind === "vented" ? d.count : 0;
  const several = c.speaker.ways.length > 1;
  const what = d.kind === "pr" ? "passive radiators" : "ports";
  // One cabinet (#1052): a way's box that stops short of the back panel can only open on the front.
  const way = s.speaker?.viewWay ?? 0;
  const sp = several && c.volume.shape === "box" ? cabinetPlan(c)?.spaces.find((x) => x.way === way) : undefined;
  const noBack = !!sp && sp.shape !== "main" && !sp.open.back;
  return VENT_WALLS.map((wall) => {
    if (wall === "back" && noBack) return { wall, off: `This way's box doesn't reach the back panel: its ${what} go in the front` };
    if (wall === "front" || wall === "back") return { wall };
    if (slot) return { wall, off: "A slot is built against a wall: front or back" };
    if (several) return { wall, off: `In a cabinet with several ways, ${what} go in the front or the back` };
    if (wall === "sides" && count < 2) return { wall, off: `Needs 2 or more ${what}` };
    if (wall === "bottom") return { wall, note: "Needs feet or a plinth" };
    return { wall };
  });
}

/** The Wall menu's name for a wall. */
export const WALL_NAME: Record<VentWall, string> = { front: "Front", back: "Back", left: "Left side", right: "Right side", sides: "Both sides", top: "Top", bottom: "Bottom" };

/** A box with its port row's or PR group g's place set (undefined: on the front, placed by Build), or its typed distance cleared. */
export function withVent(d: DesignState, g: number, vent: VentPlace | undefined, clearTyped?: boolean): DesignState {
  if (d.kind !== "vented" && d.kind !== "pr") return d;
  if (clearTyped) return { ...d, ventAt: undefined };
  const v = vent && !(vent.wall === "front" && vent.x_cm === undefined && vent.y_cm === undefined) ? vent : undefined;
  if (d.kind === "pr" && g > 0) return { ...d, extra: d.extra.map((x, k) => (k === g - 1 ? { ...x, vent: v ?? (d.vent ? { wall: "front" as const } : undefined) } : x)) };
  return { ...d, vent: v };
}

/** The box in the speaker's place as Boxes › Position shows it (D5): "Back · 57 cm farther"; null when it isn't built. */
export function placedText(s: AppState, d: DesignState): string | null {
  const shown = shownPlaceOf(s, d, 0);
  if (!shown) return null;
  const power = s.settings.lineSpl === "power";
  const dist = ventDistancesOf(s, { ...d, ventAt: undefined } as DesignState)?.[0] ?? 0;
  const groups = d.kind === "pr" ? 1 + d.extra.length : 1;
  const where = groups > 1 ? `${WALL_NAME[shown.wall]} (group 1)` : WALL_NAME[shown.wall];
  return dist > 0 ? `${where} · ${Math.round(dist)} cm ${power ? "apart" : "farther"}` : where;
}
