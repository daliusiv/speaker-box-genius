/**
 * Build's cut list for the box Build builds (#900): worked out from the project, so Checks counts its
 * warnings whether or not Build (or its Cut list card) is on the page. BuildSheet draws the same result.
 */
import { cutList, wedgeCutList, type CutList, type Hole } from "@sbg/engine";
import { cabinetPlan, ventsOf, type CabinetPlan, type Space, type SpaceVent } from "./sections.ts";
import { bentLegs, bentStartOf, insideOf, type BentLegs } from "./bentPort.ts";
import { prCutoutOf, prGroupsOf } from "./prMounting.ts";
import { shapeOfWay, type Mechanics } from "./driverMechanics.ts";
import { askedWallOf, cutoutFromSd, lineFoldOf, linkedDesign, linkVolume, wedgeDimsOf } from "./sim.ts";
import { cutAtOf, cutGroups, frontRowAt } from "./ventCut.ts";
import { ventPlaceOf } from "./ventPlace.ts";
import { TUBE_WARNING } from "./ventChecks.ts";
import { cabinetFront, frontLayout, offCabinetWays, prFrameMm } from "./chamber.ts";
import { canonical, speakerDesign, viewOf, wayName } from "./speaker.ts";
import { tlCabinet } from "./buildKind.ts";
import { bandpassBuildOf } from "./bandpassBuild.ts";
import { meshForState } from "./preview3d.ts";
import { reportedIssues, type Issue } from "./checks.ts";
import { lineFoldIdOf } from "./checksBuild.ts";
import type { freecadFor } from "./freecadExport.ts";
import type { Physical } from "./library.ts";
import type { AppState, DesignState, LineDesign, VentedDesign } from "./state.ts";

type Mech = ReadonlyMap<string, Mechanics | null>;

/**
 * The cut list for `n` speakers (#1127): each panel and hole `n` times over and the panel
 * area with them; sizes and places stay one cabinet's. `n` = 1 gives `c` itself.
 */
export function cutForSpeakers(c: CutList, n: number): CutList {
  if (n === 1) return c;
  const times = <T extends { qty: number }>(x: T): T => ({ ...x, qty: x.qty * n });
  return { ...c, panels: c.panels.map(times), holes: c.holes.map(times), area_m2: c.area_m2 * n };
}

/**
 * The cut list's bolt-hole and weight lines (#837). One way: that driver's, as before. Two or more
 * ways (#1133): one bolt-holes line per way in this cabinet that has the data, named by its way, and
 * the weight of every way's drivers in it. `panelKg`: the panels' weight; `len`/`unit` as the cut list's.
 */
export function driverHardwareLines(s: AppState, mech: Mech, wayMech: Mech, panelKg: number, len: (mm: number) => string, unit: string): { bolts: string[]; weight: string | null } {
  const roundKg = (x: number) => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
  const weightLine = (kg: number, count: number) => `Driver${count > 1 ? "s" : ""} ${roundKg(kg)} kg; about ${roundKg(kg + panelKg)} kg built (panels as MDF).`;
  const holes = (p: Physical | undefined) => Boolean(p?.bolt_holes && p.bolt_circle_mm);
  const holeTail = (p: Physical) => `${p.bolt_hole_mm ? `, ⌀ ${len(p.bolt_hole_mm)}${unit}` : ""}, on a ⌀ ${len(p.bolt_circle_mm!)}${unit} circle (from the datasheet).`;
  const c = canonical(s);
  if (c.speaker.ways.length < 2) {
    const p = s.driverOrigin ? mech.get(s.driverOrigin)?.physical : undefined;
    const drivers = s.drivers * (s.isobaric ? 2 : 1);
    return {
      bolts: holes(p) ? [`Bolt holes: ${p!.bolt_holes} per driver${holeTail(p!)}`] : [],
      weight: p?.weight_kg !== undefined ? weightLine(p.weight_kg * drivers, drivers) : null,
    };
  }
  // The ways in this cabinet: not those in a box of their own or not placed on it.
  const off = offCabinetWays(c);
  const bolts: string[] = [];
  let kg = 0;
  let weighed = 0;
  c.speaker.ways.forEach((_, k) => {
    if (off.own.has(k) || off.unplaced.has(k)) return;
    const w = viewOf(c, k);
    const p = w.driverOrigin ? wayMech.get(w.driverOrigin)?.physical : undefined;
    if (!p) return;
    if (holes(p)) bolts.push(`${wayName(c, k)}: ${p.bolt_holes} holes${holeTail(p)}`);
    if (p.weight_kg !== undefined) {
      const n = w.drivers * (w.isobaric ? 2 : 1);
      kg += p.weight_kg * n;
      weighed += n;
    }
  });
  return { bolts, weight: weighed > 0 ? weightLine(kg, weighed) : null };
}

/** What Build builds first: the speaker's woofer line when its box is a line, else the volume calculator's box ("box"). */
export function defaultBuildWhat(s: AppState): string {
  const c = canonical(s);
  const w = speakerDesign(c, c.speaker.ways[0]?.inSpeaker);
  return w?.kind === "line" ? w.id : "box";
}

/** The line `what` names (null: the volume calculator's box). */
export function buildLineOf(s: AppState, what: string): LineDesign | null {
  return s.designs.find((x): x is LineDesign => x.kind === "line" && x.id === what) ?? null;
}

/**
 * The cut list for `what` (a line's id, or "box"). `shape`: not a box or a car wedge (no cut list);
 * `nofold`: the line can't be folded; `wedge_error`: the wedge can't be built as entered.
 */
/** A box's round port bent once, as the cut list takes it (#1113): its two legs (mm) in this cabinet; null straight, or when it doesn't fit even bent. */
export function bentOf(s: AppState, d: DesignState | null | undefined): { bent: { leg1: number; leg2: number } } | null {
  if (!d || d.kind !== "vented" || d.shape !== "round" || d.bend !== 1 || s.volume.shape !== "box") return null;
  return cutLegs(wholeBoxLegs(s, d));
}

/** A bent port's legs in a space, and whether its second leg runs up or down (when along the height). */
type SpaceLegs = BentLegs & { up?: boolean };

/** A bent port's legs as the cut list takes them (mm). */
const cutLegs = (legs: BentLegs | null): { bent: { leg1: number; leg2: number } } | null => (legs ? { bent: { leg1: legs.leg1_cm * 10, leg2: legs.leg2_cm * 10 } } : null);

/** A bent port's legs worked out in the whole box, as if nothing else stood in it. */
const wholeBoxLegs = (s: AppState, d: VentedDesign): BentLegs | null => bentLegs(insideOf(s.volume, d.vb_l), d.vent?.wall ?? "front", d.diameter_cm, d.length_cm, bentStartOf(d.vent, s.volume.wall_mm));

/** A vented box's port as the cut list takes it (mm): how many, how long, and its hole or slot. */
export interface CutPort {
  count: number;
  length: number;
  holeDiameter?: number;
  slot?: { width: number; height: number };
  bent?: { leg1: number; leg2: number };
}

/** The port of a way's vented box (`s`: that way's view); `bent`: its legs, when it is bent and fits. */
function portOf(s: AppState, d: VentedDesign, bent = bentOf(s, d)): CutPort {
  return {
    count: d.count,
    length: d.length_cm * 10,
    ...(d.shape === "slot"
      ? { slot: { width: d.slotWidth_cm * 10, height: d.slotHeight_cm * 10 } }
      : { holeDiameter: (d.diameter_cm + 2 * (d.flare_cm ?? 0)) * 10 + 2 * s.volume.portWall_mm }),
    ...(bent ?? {}),
  };
}

/** A higher way's bent port (mm): its legs in its own space of the cabinet, from where its hole is cut. Several ports get one pair of legs that fits them all. */
function bentIn(sp: Space, d: VentedDesign, wall_mm: number): SpaceLegs | null {
  if (d.shape !== "round" || d.bend !== 1) return null;
  const x0 = sp.outer.x + (sp.shape === "main" || sp.open.left ? 0 : wall_mm), y0 = sp.outer.y + (sp.shape === "main" || sp.open.top ? 0 : wall_mm);
  const inside = { w: sp.inside.w / 10, h: sp.inside.h / 10, d: sp.inside.d / 10 };
  let least: SpaceLegs | null = null;
  for (const v of sp.vents) {
    const legs = bentLegs(inside, v.on, d.diameter_cm, d.length_cm, { width: (v.x - x0) / 10, height: (v.y - y0) / 10 });
    if (!legs) return null;
    if (!least || legs.leg2_cm < least.leg2_cm) least = { ...legs, up: v.y - y0 > sp.inside.h / 2 };
  }
  return least;
}

/**
 * The free room round a port's hole in its way's space (cm), and where the hole is in it: up, down and
 * across as far as the tube (radius `r`, mm) meets no other way's box or section, and in to the first
 * box behind the hole. A port on the back may run behind the boxes no deeper than `pass` (mm).
 */
function roomAt(plan: CabinetPlan, sp: Space, v: SpaceVent, r: number, wall_mm: number, pass = 0): { inside: { w: number; h: number; d: number }; start: { width: number; height: number } } {
  const x0 = sp.outer.x + (sp.shape === "main" || sp.open.left ? 0 : wall_mm), y0 = sp.outer.y + (sp.shape === "main" || sp.open.top ? 0 : wall_mm);
  let left = x0, right = x0 + sp.inside.w, top = y0, bottom = y0 + sp.inside.h, d = sp.inside.d;
  if (pass > 0) d -= pass;
  for (const o of plan.spaces) {
    // The section it stands in is round it, not in its way.
    if (o === sp || o.shape === "main" || o.within?.includes(sp.way) || o.outer.d <= pass) continue;
    const { x, y, w, h } = o.outer;
    const level = y < v.y + r && y + h > v.y - r, over = x < v.x + r && x + w > v.x - r;
    if (level && over) {
      if (v.on === "back") d = Math.min(d, sp.inside.d - o.outer.d);
    } else if (over) {
      if (y >= v.y) bottom = Math.min(bottom, y);
      else top = Math.max(top, y + h);
    } else if (level) {
      if (x >= v.x) right = Math.min(right, x);
      else left = Math.max(left, x + w);
    }
  }
  return { inside: { w: (right - left) / 10, h: (bottom - top) / 10, d: d / 10 }, start: { width: (v.x - left) / 10, height: (v.y - top) / 10 } };
}

/** One cabinet: the lowest way's bent port (mm): its legs in its own space, clear of the other ways' boxes, from where its hole is cut. Several ports get one pair of legs that fits them all. */
function bentClear(plan: CabinetPlan, sp: Space, vents: readonly SpaceVent[], d: VentedDesign, volume: AppState["volume"]): SpaceLegs | null {
  if (d.shape !== "round" || d.bend !== 1) return null;
  const r = d.diameter_cm * 5 + volume.portWall_mm;
  let least: SpaceLegs | null = null;
  for (const v of vents) {
    const passes = [0, ...(v.on === "back" ? plan.spaces.filter((o) => o !== sp && o.shape === "box").map((o) => o.outer.d) : [])].sort((a, b) => a - b);
    let legs: SpaceLegs | null = null;
    for (const pass of passes) {
      const { inside, start } = roomAt(plan, sp, v, r, volume.wall_mm, pass);
      const fit = bentLegs(inside, v.on, d.diameter_cm, d.length_cm, start);
      legs = fit && { ...fit, up: start.height > inside.h / 2 };
      if (legs) break;
    }
    if (!legs) return null;
    if (!least || legs.leg2_cm < least.leg2_cm) least = legs;
  }
  return least;
}

/**
 * The lowest way's bent port: in one cabinet in its own space (#1801), clear of the other ways' boxes; else in
 * the whole box. Where no pair of lengths is clear of the other ways' boxes it stays bent, with the
 * whole box's lengths: never a straight tube nobody asked for.
 */
function lowestBent(s: AppState, d: VentedDesign): SpaceLegs | null {
  if (d.shape !== "round" || d.bend !== 1 || s.volume.shape !== "box") return null;
  const plan = cabinetPlan(s);
  const sp = plan?.spaces.find((x) => x.way === 0);
  return (plan && sp ? bentClear(plan, sp, ventsOf(s, sp, s.volume.wall_mm, plan), d, s.volume) : null) ?? wholeBoxLegs(s, d);
}

/** One cabinet: the higher ways' ports cut in it (their holes: otherVents), each tube to cut as the lowest way's is (#1751). */
function otherPorts(s: AppState): { way: number; d: VentedDesign; port: CutPort }[] {
  return [...higherPorts(canonical(s))].map(([way, x]) => ({ way, d: x.d, port: portOf(viewOf(s, way), x.d, cutLegs(x.legs)) }));
}

type WayPort = { d: VentedDesign; legs: SpaceLegs | null };

/** The higher ways whose ports are cut in the cabinet: each one's box and its bent port's legs. */
function higherPorts(s: AppState): Map<number, WayPort> {
  const out = new Map<number, WayPort>();
  for (const sp of cabinetPlan(s)?.spaces ?? []) {
    if (sp.way === 0 || !sp.vents.some((v) => v.kind === "port")) continue;
    const d = speakerDesign(viewOf(s, sp.way), s.speaker.ways[sp.way]!.inSpeaker);
    if (d?.kind === "vented") out.set(sp.way, { d, legs: bentIn(sp, d, s.volume.wall_mm) });
  }
  return out;
}

/** One cabinet's ported ways (#1793): each way's box and, when its port is bent and fits, the legs the cut list gives it. */
export function wayPortsOf(project: AppState): Map<number, WayPort> {
  const s = canonical(project);
  const own = speakerDesign(s, s.speaker.ways[0]?.inSpeaker);
  return new Map([...(own?.kind === "vented" ? [[0, { d: own, legs: lowestBent(s, own) }] as const] : []), ...higherPorts(s)]);
}

const isPr = (h: Hole) => /^passive/i.test(h.name);
type BoxSize = { W: number; H: number; D: number };
/** A wall's width and height as its holes' centres count them (mm). */
const wallSize = (wall: Hole["wall"], b: BoxSize): [number, number] => (wall === "left" || wall === "right" ? [b.D, b.H] : wall === "top" || wall === "bottom" ? [b.W, b.D] : [b.W, b.H]);
/** Any of the hole's cutouts runs past its wall's edge. */
const offPanel = (h: Hole, b: BoxSize) => {
  const [w, t] = wallSize(h.wall, b), r = (h.diameter ?? 0) / 2;
  return (h.at ?? []).some((p) => p.x - r < 0 || p.y - r < 0 || p.x + r > w || p.y + r > t);
};
const ON_WALL: Record<NonNullable<Hole["wall"]>, string> = { front: "the front", back: "the back", left: "the left side", right: "the right side", top: "the top", bottom: "the bottom" };

/** One line per wall whose passive radiators' frames overlap or run past its edge (#1967): the cut list itself only measures the cutouts. */
function prFrameWarnings(holes: readonly Hole[], b: BoxSize, T: number, typed: (group: number) => boolean): string[] {
  const out: string[] = [];
  for (const wall of Object.keys(ON_WALL) as (keyof typeof ON_WALL)[]) {
    const prs = holes.filter((h) => isPr(h) && (h.wall ?? "front") === wall).flatMap((h) => (h.at ?? []).map((p) => ({ ...p, r: prFrameMm(h.diameter ?? 0) / 2, cut: (h.diameter ?? 0) / 2, typed: typed(h.group ?? 0) })));
    const [w, t] = wallSize(wall, b);
    // A typed hole that itself runs off its wall has its own row (vent_off_wall).
    const over = prs.some((p) => !(p.typed && Math.max(p.cut - p.x, p.cut - p.y, p.x + p.cut - w, p.y + p.cut - t) + T > 0) && Math.max(p.r - p.x, p.r - p.y, p.x + p.r - w, p.y + p.r - t) > 1);
    const hit = prs.some((p, k) => prs.slice(k + 1).some((q) => p.r + q.r - Math.hypot(p.x - q.x, p.y - q.y) > 1));
    if (over || hit) out.push(`${prs.length > 1 ? "The passive radiators' frames don't" : "The passive radiator's frame doesn't"} fit on ${ON_WALL[wall]}: ${[hit ? "they overlap" : "", over ? `${hit ? "" : prs.length > 1 ? "they run" : "it runs"}${hit ? "run" : ""} past its edge` : ""].filter(Boolean).join(" and ")}. Make the box bigger, or pick another wall.`);
  }
  return out;
}

export function buildCutOf(s: AppState, what: string, mech: Mech, wayMech: Mech, driverSd_cm2?: number) {
  const v = s.volume;
  const line = buildLineOf(s, what);
  const d = linkedDesign(s);
  const shape = shapeOfWay(s, s.driverOrigin ? (mech.get(s.driverOrigin) ?? null) : null);
  const rear = v.driverMount === "rear";
  const wedge = !line && v.shape === "wedge";
  if (!line && v.shape !== "box" && !wedge) return { kind: "shape" as const };
  let cabinet: Parameters<typeof freecadFor>[3] = null;
  const drivers = s.drivers * (s.isobaric ? 2 : 1);
  const onBaffle = s.isobaric ? s.drivers : drivers;
  const frontCutout = v.driverCutout_mm > 0 ? v.driverCutout_mm : driverSd_cm2 ? cutoutFromSd(driverSd_cm2) : 0;
  // Rear mounted: the hole the datasheet gives for that, when it gives one (#837).
  const driverCutout = rear && shape.cutoutRear ? shape.cutoutRear : frontCutout;
  // Passive radiators per group (#999): each group's own cutout (typed, or from its cone area).
  const prGroups = !line && d?.kind === "pr" ? prGroupsOf(d) : [];
  const prCount = prGroups.reduce((n, g) => n + g.count, 0);
  const prCuts = prGroups.map((g, k) => ({ count: g.count, cutout: prCutoutOf(v, k, g) }));
  const prCutout = prCuts.find((g) => g.count > 0)?.cutout ?? 0;
  const port: CutPort | undefined =
    line
      ? line.end === "port"
        ? { count: 1, length: line.portLength_cm * 10 }
        : undefined
      : d?.kind === "vented"
      ? portOf(s, d, cutLegs(lowestBent(s, d)))
      : undefined;

  let fold: ReturnType<typeof lineFoldOf> | null = null;
  if (line) {
    try {
      fold = lineFoldOf(line, v.wall_mm, driverCutout > 0 ? driverCutout : undefined);
    } catch {
      fold = null;
    }
  }
  // The speaker's own line: built with its chambers above it (#874 D6).
  const tlCab = line && fold ? tlCabinet(s, line) : null;
  const woofLine = (() => {
    const c0 = canonical(s);
    return speakerDesign(c0, c0.speaker.ways[0]?.inSpeaker)?.id === line?.id;
  })();
  const lineCab = woofLine && tlCab && tlCab.chambers.length ? tlCab : null;
  if (line && !fold) return { kind: "nofold" as const };
  let wedgeCut: CutList | null = null;
  if (wedge) {
    try {
      wedgeCut = wedgeCutList({
        ...wedgeDimsOf(v),
        slope: v.slope,
        joinery: v.joinery,
        drivers: driverCutout > 0 ? { count: onBaffle, cutout: driverCutout } : undefined,
        prs: prCount > 0 ? { count: prCount, cutout: prCutout, groups: prCuts } : undefined,
        ports: port,
      });
    } catch (e) {
      return { kind: "wedge_error" as const, message: (e as Error).message };
    }
  }
  // A bandpass box in a car wedge: built as the wedge only (the divider needs a Box shape).
  if (wedgeCut && d?.kind === "bandpass") wedgeCut.warnings.push("A bandpass box is built with its divider and front chamber as a Box: pick Box under Shape. This cut list is the rear chamber only.");
  // A bandpass box (#840): the calculator's box is the rear chamber, the divider and the front chamber go on top.
  const bp = !line && !wedge ? bandpassBuildOf(s, s.driverOrigin ? mech.get(s.driverOrigin) : null) : null;
  // One cabinet: the chambers built in this box and the other ways' cutouts on its front.
  const front = !fold && !wedge && !bp ? cabinetFront(s) : { own: [], holes: [], panels: [], chambers: [] };
  // Another way on this front (#998): its own mount; rear mounted, the rear-mount cutout its data gives.
  const wayShape = (k: number) => {
    const view = viewOf(canonical(s), k);
    return { view, shape: shapeOfWay(view, view.driverOrigin ? wayMech.get(view.driverOrigin) : null) };
  };
  const wayCut = (h: (typeof front.holes)[number]) => {
    const { view, shape } = wayShape(h.way);
    return view.volume.driverMount === "rear" && view.volume.driverCutout_mm === 0 && shape.cutoutRear ? shape.cutoutRear : h.cutout_mm;
  };
  const c: CutList = lineCab ? lineCab.cut : fold ? fold.cut : wedgeCut ? wedgeCut : bp ? bp.cut : cutList({
    width: v.width_cm * 10,
    height: v.height_cm * 10,
    depth: v.depth_cm * 10,
    wall: v.wall_mm,
    drivers: driverCutout > 0 ? { count: onBaffle, cutout: driverCutout, ...(front.own.length === onBaffle ? { at: front.own } : {}) } : undefined,
    frontHoles: [
      ...front.holes.map((h) => ({ name: `${h.name} cutout`, qty: h.at.length, diameter: wayCut(h), where: h.chamber ? `Front, into the ${h.name} ${front.chambers.find((c) => c.way === h.way)?.shape === "shelf" ? "section" : "box"}` : "Front", at: h.at })),
      ...otherVents(s),
    ],
    extraPanels: front.panels,
    prs: prCount > 0 ? { count: prCount, cutout: prCutout, groups: cutGroups(d, prCuts), ...(askedWallOf(d) ? { on: askedWallOf(d) } : {}) } : undefined,
    ports: port && !line && askedWallOf(d) ? { ...port, on: askedWallOf(d), ...(cutAtOf(d) ? { at: cutAtOf(d)! } : {}) } : port,
  });
  // The speaker's front (#727): the ports and PRs go below the drivers and chambers (or on the back), and the cut list says where.
  // A 1-way cabinet keeps the cut list's back and sides (as the 3D view, preview3d boxHoles); one carrying other ways only an asked-for back.
  const alone = front.holes.length === 0 && front.chambers.length === 0;
  // Each PR group's (or the ports') wall as the cut list put it (#1065: each group its own).
  const wallOfKind = (kind: "pr" | "port", g?: number) => c.holes.find((h) => (kind === "pr" ? /^passive/i : /^(port|slot port)/i).test(h.name) && (g === undefined || h.group === undefined || h.group === g))?.wall ?? "front";
  const onFace = (w: string) => w === "front" || w === "back";
  const keep = (kind: "pr" | "port", g?: number) => !alone || onFace(wallOfKind(kind, g));
  const back = (kind: "pr" | "port", g?: number) => (alone ? wallOfKind(kind, g) === "back" : askedWallOf(d) === "back") ? { on: "back" as const } : {};
  const placed =
    !fold && !wedge && !bp && front.own.length
      ? frontLayout(s, driverCutout, [
          ...prCuts.flatMap((g, k) => (keep("pr", k) ? Array.from({ length: g.count }, () => ({ kind: "pr" as const, diameter: g.cutout, ...back("pr", k), row: k, rowY: frontRowAt(d, k, v.width_cm * 10, "back")?.y })) : [])),
          ...(port && !line && keep("port") ? Array.from({ length: port.count }, () => ({ kind: "port" as const, diameter: port.slot ? port.slot.height : (port.holeDiameter ?? 0), ...(port.slot ? { slot: port.slot } : {}), ...back("port") })) : []),
        ])
      : null;
  if (placed) {
    // Each PR group's (or the ports') holes take their places in order (#999: mixed groups).
    const taken = { pr: 0, port: 0 };
    for (const h of c.holes) {
      const kind = /^passive/i.test(h.name) ? "pr" : /^(port|slot port)/i.test(h.name) ? "port" : null;
      // A side, the top or the bottom: the cut list placed it itself.
      if (!kind || (alone && h.wall && !onFace(h.wall))) continue;
      const all = placed.holes.filter((x) => x.kind === kind);
      const mine = all.slice(taken[kind], taken[kind] + h.qty);
      taken[kind] += h.qty;
      if (!mine.length) continue;
      // A typed centre (#1065) moves the row there, as Build's views draw it.
      const want = frontRowAt(d, kind === "pr" ? (h.group ?? 0) : 0, v.width_cm * 10, mine[0]!.on === "back" ? "back" : "front");
      const cx = mine.reduce((a, x) => a + x.x, 0) / mine.length, cy = mine.reduce((a, x) => a + x.y, 0) / mine.length;
      const dx = want?.x !== undefined ? want.x - cx : 0, dy = want?.y !== undefined ? want.y - cy : 0;
      h.where = mine[0]!.on === "back" ? "Back" : alone ? "Front, below the driver" : "Front, below the drivers";
      h.wall = mine[0]!.on === "back" ? "back" : "front";
      // The back's centres as you mark them, from its left seen from behind (D15).
      h.at = mine.map((x) => ({ x: Math.round(h.wall === "back" ? v.width_cm * 10 - (x.x + dx) : x.x + dx), y: Math.round(x.y + dy) }));
      if (want && h.wall === "front") h.where = "Front";
    }
    c.warnings.push(...placed.notes);
    if (alone) {
      const size = { W: v.width_cm * 10, H: v.height_cm * 10, D: v.depth_cm * 10 };
      if (!c.warnings.some((w) => / fit on any wall/.test(w))) c.warnings.push(...prFrameWarnings(c.holes, size, v.wall_mm, (g) => { const p = d ? ventPlaceOf(d, g) : { wall: "front" as const, x_cm: undefined, y_cm: undefined }; return p.x_cm !== undefined || p.y_cm !== undefined; }));
      // No room for them at all: no centres off the panel to mark (#1967).
      c.holes = c.holes.map((h) => (isPr(h) && offPanel(h, size) ? (({ at: _off, ...rest }) => rest)(h) : h));
    }
    // A cabinet carrying other ways puts them in the front or the back, as above: the box's own move to another wall (#1818: "… one on each side") isn't what is built.
    if (!alone) for (const m of c.moved ?? []) c.notes = c.notes.filter((n) => !n.endsWith(` fit ${m.from}: ${m.to}.`));
    // A higher way's port or PRs with no room in its own space (#1190): said as the lowest way's is.
    for (const sp of cabinetPlan(s)?.spaces ?? []) {
      if (sp.way === 0 || !sp.vents.some((x) => x.tight)) continue;
      c.warnings.push(`No room for the ${sp.vents[0]!.kind === "port" ? "port" : "passive radiators"} in the ${wayName(s, sp.way).toLowerCase()}'s own space: make its box bigger, or the cabinet wider.`);
    }
    cabinet = { holes: placed.holes, notes: placed.notes, chambers: front.chambers.map((ch) => ({ name: wayName(s, ch.way), shape: ch.shape, outer: ch.outer, dividers: ch.dividers, open: { ...ch.open, back: !!ch.back }, ...(ch.bottomBoard ? { bottomBoard: ch.bottomBoard } : {}) })) };
  }
  const morePorts = !fold && !wedge && !bp ? otherPorts(s) : [];
  return { kind: "cut" as const, c, cabinet, line, d, shape, rear, wedge, fold, lineCab, bp, front, wayShape, drivers, driverCutout, prGroups, port, morePorts };
}

export type BuildCut = ReturnType<typeof buildCutOf>;

/** Checks' issues from the cut list (none when there's no cut list). */
export function cutListIssues(cut: BuildCut, s: AppState): Issue[] {
  if (cut.kind !== "cut") return [];
  // A port tube that doesn't fit behind its wall is its own row by the Wall field (vent_tube, #1065).
  const rows = reportedIssues("cut_list", cut.c.warnings.filter((w) => !TUBE_WARNING.test(w)), "Build · Cut list");
  // A line's own card says it can't be folded as set: the same issue, under the card's id, so Checks has it once (#1970).
  const line = cut.line;
  return line ? rows.map((r) => ({ ...r, id: lineFoldIdOf(s, line, r.detail) ?? r.id })) : rows;
}

/**
 * Build's findings for Checks (#900): the cut list's warnings and the 3D view's notes, from the
 * project alone, so the count is the same on every screen and in every Build view. A note the cut
 * list already gives is one issue, not two. `s`: the view of way 0 (Build builds its cabinet).
 */
export { asBuilt } from "./sim.ts";

/**
 * What Build shows for a one-way project (#1251): the cabinet built for the box in the speaker, as
 * if linked, without storing the link (opening Build changes nothing). An edit made in Build starts
 * from this, so it is then that the link is stored. Else `s` itself.
 */
export function shownInBuild(s: AppState): AppState {
  const c = canonical(s);
  if ((c.speaker?.ways.length ?? 0) > 1) return s;
  const d = speakerDesign(c, c.speaker?.ways[0]?.inSpeaker);
  if (!d || d.kind === "line" || d.kind === "ib" || d.kind === "ob" || c.volume.link === d.id) return s;
  return { ...c, volume: linkVolume(c, d.id) };
}

export function buildFindingsOf(s: AppState, what: string, mech: Mech, driverSd_cm2?: number): Issue[] {
  let cut: Issue[] = [];
  try {
    cut = cutListIssues(buildCutOf(s, what, mech, mech, driverSd_cm2), s);
  } catch {
    cut = [];
  }
  let notes: string[] = [];
  try {
    notes = meshForState(s).notes;
  } catch {
    notes = [];
  }
  const said = new Set(cut.map((i) => i.detail));
  return [...cut, ...reportedIssues("box_3d", notes.filter((n) => !said.has(n)), "Build · 3D view")];
}

/** One cabinet (#1052, D5): the higher ways' ports and passive radiators, each on a wall of its own space. */
function otherVents(s: AppState): Hole[] {
  const plan = cabinetPlan(s);
  if (!plan) return [];
  const out: Hole[] = [];
  for (const sp of plan.spaces) {
    if (sp.way === 0 || !sp.vents.length) continue;
    const name = wayName(s, sp.way);
    for (const [on, list] of [["front", sp.vents.filter((v) => v.on === "front")], ["back", sp.vents.filter((v) => v.on === "back")]] as const) {
      if (!list.length) continue;
      const v = list[0]!;
      const what = v.kind === "pr" ? "passive radiator" : v.slot ? "slot port" : "port";
      out.push({
        name: `${name} ${what}${list.length > 1 ? "s" : ""}`,
        qty: list.length,
        ...(v.slot ? { width: v.slot.width, height: v.slot.height } : { diameter: v.diameter }),
        where: `${on === "front" ? "Front" : "Back"}, into the ${name.toLowerCase()}'s ${sp.shape === "main" ? "space" : sp.shape}`,
        wall: on,
        // The back's centres as you mark them, from its left seen from behind (D15), as the lowest way's.
        at: list.map((x) => ({ x: on === "back" ? Math.round(canonical(s).volume.width_cm * 10 - x.x) : x.x, y: x.y })),
      });
    }
  }
  return out;
}
