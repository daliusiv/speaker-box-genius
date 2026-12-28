/**
 * One cabinet: a mid (or mid-bass) built as a chamber inside another way's box (`WayXo.chamberIn`).
 *
 * Two shapes. A shelf runs across the whole cabinet, inside width and depth, closed by one divider
 * (at the top or bottom of the cabinet) or two; it can't be shorter than the mid's frame, so in a
 * big cabinet it is often far bigger than the mid's box. A box inside the box has its own walls
 * (back, top, bottom, sides; the front is the cabinet's), sized round the mid's cutout and as deep
 * as its volume needs. With no shape chosen, the box is picked when a shelf would be more than 1.5 ×
 * the mid's box. Walls and dividers are the cabinet's wall thickness. The chamber sits round the
 * mid's place on the front (Layout), clamped inside the cabinet.
 *
 * Pure: geometry in mm, volumes in litres. The host's net volume takes `takes_l` off (sim.ts
 * volumeFor); the mid's own simulation keeps its design's Vb (the chamber is sized for it).
 */
import { boxChamberInside, CHAMBER_CLEARANCE, cutoutFromSd, EDGE_MM, frameFromCutoutCm, placements, wayCutoutMm } from "./placement.ts";
import { boxVolumeOf, canonical, speakerDesign, viewOf, wayHasBox, wayName, type ChamberShape } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { linkedSlotFold } from "./slotFold.ts";
import { cabinetPlan, ventsOf, type CabinetPlan, type Space } from "./sections.ts";

/** A shelf bigger than this × the mid's box makes the box inside the box the pick. */
export const SHELF_LIMIT = 1.5;

export interface ChamberPanel {
  name: string;
  qty: number;
  /** Long and short side (mm). */
  a: number;
  b: number;
}

export interface Chamber {
  /** The chamber's way and the way whose box it is in (canonical indexes). */
  way: number;
  host: number;
  shape: ChamberShape;
  /** Shape picked for the design (no choice stored). */
  auto: boolean;
  /** The mid's box in the speaker (L) and what the chamber needs for it: Vb plus the driver(s). */
  vb_l: number;
  needs_l: number;
  /** Inside size (mm) and its net volume (inside less the driver(s)). */
  inside: { w: number; h: number; d: number };
  net_l: number;
  /** What it takes from the host's box, walls or dividers included. */
  takes_l: number;
  /** Outside of the chamber on the cabinet's front (mm from the cabinet's outside left and top), and its depth. */
  outer: { x: number; y: number; w: number; h: number; d: number };
  /** Shelf: how many dividers close it (1 at the top or bottom of the cabinet, else 2). */
  dividers: number;
  /** Box: sides closed by the cabinet's own walls (the chamber sits against them, with no board of its own there). */
  open: ChamberOpen;
  panels: ChamberPanel[];
  /** The other shape's net (L), for the shape choice. */
  otherNet_l: number;
  /** The mid's cutout (mm) and where its centre sits on the front (mm from the cabinet's outside left and top). */
  cutout_mm: number;
  centre: { x: number; y: number };
  /**
   * Other ways' cutouts reaching into the chamber's walls, and a height (cm from the top) that clears
   * them with the cutout still on the front; null when neither side has room, with the cabinet height
   * (cm) that would.
   */
  overlaps: { way: number; reach_mm: number; clearY_cm: number | null; needH_cm: number }[];
  /** Things to fix, in plain words. */
  warnings: string[];
  /** One cabinet: its bottom board, shared with the box below and made to cover it (#1185). */
  bottomBoard?: { x: number; w: number; d: number };
  /** One cabinet (sections.ts): the box reaches the cabinet's back (a section, or a box against it). */
  back?: boolean;
  /** One cabinet: the spare height closed off below the lowest space (cm). */
  spare_cm?: number;
}

export interface ChamberOpen {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}
const CLOSED: ChamberOpen = { top: false, bottom: false, left: false, right: false };

const round5 = (mm: number) => Math.ceil(mm / 5) * 5;
export { CHAMBER_CLEARANCE, EDGE_MM };
const litres = (mm3: number) => mm3 / 1e6;
const cutoutOf = (v: AppState) => wayCutoutMm(v.speaker.ways[v.speaker.viewWay ?? 0]?.role, v.volume.driverCutout_mm, v.ts.sd_cm2 ?? 50);

/** Penetration (mm) of a circle into a rectangle: how far the circle reaches past the rectangle's edge into it; 0 when apart. */
function reach(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number): number {
  const dx = Math.max(x - cx, 0, cx - (x + w));
  const dy = Math.max(y - cy, 0, cy - (y + h));
  const d = Math.hypot(dx, dy);
  if (d === 0) return r + Math.min(cx - x, x + w - cx, cy - y, y + h - cy);
  return Math.max(0, r - d);
}

/** Every chamber in the project, worked out on its host's box (only a Box shape can hold one). */
/**
 * How far down a box cabinet's front (cm from the top) its drivers reach: the lowest cutout's bottom
 * edge, or a box chamber's wall round it. A divider closing the woofer's box must sit below this.
 */
export function lowestOnFront_cm(s0: AppState): number {
  const s = canonical(s0);
  const ways = s.speaker.ways ?? [];
  if (!ways.length) return 0;
  const views = ways.map((_, i) => viewOf(s, i));
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  const front = views[0]!.volume;
  const places = placements(s, sd, { width_cm: front.width_cm, height_cm: front.height_cm });
  let low = 0;
  for (const [i, p] of places.entries()) {
    const v = views[i]!;
    const n = v.drivers > 1 ? p.spacing_cm / 2 : 0;
    const x = ways[i]!;
    const walls = x.chamberIn && x.chamberShape !== "shelf" ? (CHAMBER_CLEARANCE + front.wall_mm) / 10 : 0;
    low = Math.max(low, p.y_cm + n + cutoutOf(v) / 20 + walls);
  }
  return low;
}

export function chambersOf(s0: AppState): Chamber[] {
  // One cabinet for every way (sections.ts): each space but the main one, in the cabinet's terms.
  const plan = cabinetPlan(s0);
  if (plan) return plan.spaces.filter((sp) => sp.shape !== "main").map((sp) => fromSpace(s0, plan, sp));
  return legacyChambersOf(s0);
}

/** A space of the one cabinet as a chamber in it (the cabinet is way 0's: `host` 0, whichever way is the main space). */
function fromSpace(s0: AppState, plan: CabinetPlan, sp: Space): Chamber {
  const name = wayName(s0, sp.way);
  const dividers = sp.shape === "section" ? (sp.open.top ? 0 : 1) + (sp.open.bottom ? 0 : 1) : 0;
  return {
    way: sp.way,
    host: 0,
    shape: sp.shape === "section" ? "shelf" : "box",
    auto: sp.auto,
    vb_l: sp.vb_l,
    needs_l: sp.gross_l,
    inside: sp.inside,
    net_l: sp.net_l,
    takes_l: sp.takes_l,
    outer: sp.outer,
    dividers,
    open: { top: sp.open.top, bottom: sp.open.bottom, left: sp.open.left, right: sp.open.right },
    back: sp.open.back,
    ...(sp.board ? { bottomBoard: sp.board } : {}),
    panels: sp.panels.map((p) => ({ ...p, name: `${name} ${sp.shape === "section" ? "section" : "box"}: ${p.name}` })),
    otherNet_l: 0,
    cutout_mm: sp.cutout_mm,
    centre: sp.centres.length > 1 ? { x: sp.centres[0]!.x, y: (sp.centres[0]!.y + sp.centres[1]!.y) / 2 } : sp.centres[0]!,
    overlaps: [],
    warnings: [],
    spare_cm: plan.spare_cm,
  };
}

/** Chambers as they were before the one-cabinet solver: still how a TL or another shape holds a mid. */
export function legacyChambersOf(s0: AppState): Chamber[] {
  const s = canonical(s0);
  const ways = s.speaker.ways;
  if (!ways) return [];
  const out: Chamber[] = [];
  const views = ways.map((_, i) => viewOf(s, i));
  for (const [i, x] of ways.entries()) {
    if (!x.chamberIn) continue;
    const host = ways.findIndex((w) => w.id === x.chamberIn);
    if (host < 0) continue;
    const c = chamberFor(s, views, i, host);
    if (c) out.push(c);
  }
  return out;
}

function chamberFor(s: AppState, views: AppState[], i: number, h: number): Chamber | null {
  const v = views[i]!;
  // The host's box: above the divider when the cabinet has a sealed space below (the front is the whole cabinet's).
  const front = views[h]!.volume;
  const hv = boxVolumeOf(views[h]!);
  const name = wayName(s, i);
  const hostName = wayName(s, h);
  const warnings: string[] = [];
  const design = speakerDesign(v, s.speaker.ways[i]!.inSpeaker);
  if (!design || !("vb_l" in design)) return null;
  const vb = design.vb_l;
  if (design.kind !== "sealed") warnings.push(`The ${name}'s box in the speaker is ${design.kind === "vented" ? "ported" : "not sealed"}: a chamber is a sealed box.`);
  const n = v.drivers;
  const disp = Math.max(0, v.volume.driverDisp_l) * n;
  const needs = vb + disp;
  const cut = cutoutOf(v);
  const t = hv.wall_mm;
  if (hv.shape !== "box") {
    warnings.push(`One cabinet needs the ${hostName}'s box to be a Box shape.`);
    return { way: i, host: h, shape: "box", auto: true, vb_l: vb, needs_l: needs, cutout_mm: cut, centre: { x: 0, y: 0 }, inside: { w: 0, h: 0, d: 0 }, net_l: 0, takes_l: 0, outer: { x: 0, y: 0, w: 0, h: 0, d: 0 }, dividers: 0, open: CLOSED, panels: [], otherNet_l: 0, overlaps: [], warnings };
  }
  const W = hv.width_cm * 10, H = hv.height_cm * 10, D = hv.depth_cm * 10;
  const Wi = W - 2 * t, Hi = H - 2 * t, Di = D - 2 * t;
  // Where the mid sits on the front: its Layout place, the front being the host box's.
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  const places = placements(s, sd, { width_cm: front.width_cm, height_cm: front.height_cm });
  const p = places[i]!;
  const span = n > 1 ? p.spacing_cm * 10 + cut : cut;
  const cx = p.x_cm * 10, cy = p.y_cm * 10;

  // Shelf: across the cabinet, at least the mid's frame tall.
  const shelfH = Math.max(needs * 1e6 / (Wi * Di), span + 2 * CHAMBER_CLEARANCE);
  const shelfNet = litres(shelfH * Wi * Di) - disp;
  // Box inside the box: round the cutout, as deep as it needs (up to the cabinet's back), wider if that's not enough.
  let bw = boxChamberInside(cut);
  const bh = boxChamberInside(span);
  let bd = Math.ceil(needs * 1e6 / (bw * bh));
  const maxD = Di - t;
  if (bd > maxD) {
    bd = maxD;
    bw = round5(needs * 1e6 / (bh * bd));
  }
  const boxNet = litres(bw * bh * bd) - disp;

  const kept = s.speaker.ways[i]!.chamberShape;
  const stored = kept === "main" ? null : kept;
  const shape: ChamberShape = stored ?? (shelfNet > SHELF_LIMIT * vb ? "box" : "shelf");
  const base = { way: i, host: h, shape, auto: stored === null, vb_l: vb, needs_l: needs, cutout_mm: cut, centre: { x: cx, y: cy } };

  if (shape === "shelf") {
    const ih = Math.ceil(shelfH);
    // Centred on the mid, kept inside the cabinet.
    const top = Math.min(Math.max(cy - ih / 2, t), H - t - ih);
    const atTop = top <= t + 0.5, atBottom = top + ih >= H - t - 0.5;
    const dividers = ih >= Hi ? 0 : (atTop || atBottom ? 1 : 2);
    if (ih > Hi) warnings.push(`A shelf for the ${name} needs ${Math.round(ih / 10)} cm inside: taller than the cabinet.`);
    if (shelfNet > SHELF_LIMIT * vb) warnings.push(`A shelf across this cabinet can't be smaller than the ${name}'s frame is tall: ${shelfNet.toFixed(1)} L, where the ${name}'s box is ${vb.toFixed(1)} L.`);
    const y0 = top - (atTop ? 0 : t);
    const oh = ih + dividers * t;
    out(cy - span / 2 < top || cy + span / 2 > top + ih, warnings, `The ${name} sits outside its chamber: move it on the front (Front baffle).`);
    return {
      ...base,
      inside: { w: Wi, h: ih, d: Di },
      net_l: shelfNet,
      takes_l: litres((ih + dividers * t) * Wi * Di),
      outer: { x: t, y: y0, w: Wi, h: oh, d: Di },
      dividers,
      open: CLOSED,
      panels: dividers ? [{ name: `${name} chamber: ${dividers === 1 ? "divider" : "dividers"}`, qty: dividers, a: Math.max(Wi, Di), b: Math.min(Wi, Di) }] : [],
      otherNet_l: boxNet,
      ...withOverlaps(s, views, places, i, { x: t, y: y0, w: Wi, h: oh }, name, warnings, front.height_cm * 10),
    };
  }
  const fullW = bw + 2 * t, fullH = bh + 2 * t, od = bd + t;
  if (fullW > Wi || fullH > Hi) warnings.push(`The ${name} chamber (${Math.round(fullW / 10)} × ${Math.round(fullH / 10)} cm) doesn't fit inside the cabinet.`);
  // Centred on the mid, kept inside the cabinet; a wall that would leave less than a board's gap to
  // the cabinet's goes, and the chamber moves against the cabinet's wall, which closes it (a mid at
  // the top: the cabinet's top is the chamber's). The inside keeps its size.
  const fx = Math.min(Math.max(cx - fullW / 2, t), W - t - fullW);
  const fy = Math.min(Math.max(cy - fullH / 2, t), H - t - fullH);
  const open: ChamberOpen = { left: fx - t < t, right: W - t - (fx + fullW) < t, top: fy - t < t, bottom: H - t - (fy + fullH) < t };
  // Against both walls: the inside runs between them, and is only as deep as it needs.
  if (open.left && open.right) bw = Wi;
  const ih = open.top && open.bottom ? Hi : bh;
  if ((open.left && open.right) || (open.top && open.bottom)) bd = Math.min(bd, Math.ceil(needs * 1e6 / (bw * ih)));
  const ow = bw + (open.left ? 0 : t) + (open.right ? 0 : t), oh = ih + (open.top ? 0 : t) + (open.bottom ? 0 : t);
  const x0 = open.left ? t : open.right ? W - t - ow : fx;
  const y0 = open.top ? t : open.bottom ? H - t - oh : fy;
  // The inside, mm from the cabinet's outside left and top.
  const ix = x0 + (open.left ? 0 : t), iy = y0 + (open.top ? 0 : t);
  out(cx - cut / 2 < ix || cx + cut / 2 > ix + bw || cy - span / 2 < iy || cy + span / 2 > iy + ih, warnings, `The ${name} sits outside its chamber: move it on the front (Front baffle).`);
  const tb = (open.top ? 0 : 1) + (open.bottom ? 0 : 1), sides = (open.left ? 0 : 1) + (open.right ? 0 : 1);
  const sideH = oh - tb * t;
  const panels: ChamberPanel[] = [{ name: `${name} chamber: back`, qty: 1, a: Math.max(ow, oh), b: Math.min(ow, oh) }];
  if (tb) panels.push({ name: `${name} chamber: ${tb === 2 ? "top and bottom" : open.top ? "bottom" : "top"}`, qty: tb, a: Math.max(ow, bd), b: Math.min(ow, bd) });
  if (sides) panels.push({ name: `${name} chamber: ${sides === 2 ? "sides" : "side"}`, qty: sides, a: Math.max(sideH, bd), b: Math.min(sideH, bd) });
  return {
    ...base,
    inside: { w: bw, h: ih, d: bd },
    net_l: litres(bw * ih * bd) - disp,
    takes_l: litres(ow * oh * od),
    outer: { x: x0, y: y0, w: ow, h: oh, d: od },
    dividers: 0,
    open,
    panels,
    otherNet_l: shelfNet,
    ...withOverlaps(s, views, places, i, { x: x0, y: y0, w: ow, h: oh }, name, warnings, front.height_cm * 10),
  };
}

function out(cond: boolean, warnings: string[], text: string) {
  if (cond) warnings.push(text);
}

/** Other ways' drivers reaching into the chamber's walls (a cutout must sit in its own section), with where each would clear it. */
function withOverlaps(s: AppState, views: AppState[], places: { x_cm: number; y_cm: number; spacing_cm: number }[], i: number, r: { x: number; y: number; w: number; h: number }, name: string, warnings: string[], H: number) {
  const overlaps: Chamber["overlaps"] = [];
  const res = [...warnings];
  for (const [j, v] of views.entries()) {
    if (j === i) continue;
    const p = places[j]!;
    const rad = cutoutOf(v) / 2;
    const half = v.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
    const ys = half ? [p.y_cm * 10 - half, p.y_cm * 10 + half] : [p.y_cm * 10];
    const mm = Math.max(...ys.map((y) => reach(p.x_cm * 10, y, rad, r.x, r.y, r.w, r.h)));
    if (mm < 1) continue;
    // Clear of the chamber, 5 mm to spare: on the side the driver's centre is on, else the other side,
    // as long as the whole cutout stays on the front (EDGE_MM from its edge).
    const below = p.y_cm * 10 > r.y + r.h / 2;
    const under = r.y + r.h + rad + half + 5, over = r.y - rad - half - 5;
    const fits = (y: number) => y - rad - half >= EDGE_MM && y + rad + half <= H - EDGE_MM;
    const pick = (below ? [under, over] : [over, under]).find(fits);
    const needH = r.y + r.h + 5 + 2 * (rad + half) + EDGE_MM;
    overlaps.push({ way: j, reach_mm: mm, clearY_cm: pick === undefined ? null : Math.round(pick) / 10, needH_cm: Math.ceil(needH / 10) });
    res.push(`The ${wayName(s, j)}'s cutout reaches ${(mm / 10).toFixed(1)} cm into the ${name} chamber.`);
  }
  return { overlaps, warnings: res };
}

/** What the chambers in this view's way take from its box: deductions for its net volume. */
export function chamberDeductions(view: AppState): { label: string; litres: number }[] {
  const k = view.speaker.viewWay ?? 0;
  if (!view.speaker.ways.some((w) => w.chamberIn)) return [];
  return chambersOf(view)
    .filter((c) => c.host === k && c.takes_l > 0)
    .map((c) => ({ label: `${wayName(view, c.way)} chamber`, litres: c.takes_l }));
}

/** A way's cutout on the cabinet's front. */
export interface FrontHole {
  way: number;
  name: string;
  /** mm; 0 = not known (a tweeter's comes from its datasheet, never from its dome's size). */
  cutout_mm: number;
  /** Centres (mm from the cabinet's outside left and top): two for an MTM pair. */
  at: { x: number; y: number }[];
  /** Built into a chamber (its cutout opens into it). */
  chamber: boolean;
}

/**
 * What the cabinet of this view's way carries besides its own driver: the chambers built in it
 * (their panels) and the cutouts of the ways on its front (the chambers' drivers, and on the lowest
 * way's cabinet the ways with no box of their own, such as a dome tweeter). On the lowest way's
 * cabinet `own` is always where Layout puts its driver(s), even when it carries nothing else (a
 * 1-way speaker); empty for a higher way's own box that carries nothing.
 */
export function cabinetFront(view: AppState): { own: { x: number; y: number }[]; holes: FrontHole[]; panels: ChamberPanel[]; chambers: Chamber[] } {
  const none = { own: [], holes: [], panels: [], chambers: [] };
  const s = canonical(view);
  const ways = s.speaker.ways;
  const k = view.speaker.viewWay ?? 0;
  if (!ways || view.volume.shape !== "box") return none;
  const views = ways.map((_, i) => viewOf(s, i));
  const chambers = chambersOf(s).filter((c) => c.host === k);
  const plan = k === 0 ? cabinetPlan(s) : null;
  const onFront = (i: number) => {
    if (i === k) return false;
    // One cabinet: every way's driver is on its front, but one the cabinet can't hold.
    if (plan) return !plan.left.includes(i);
    if (chambers.some((c) => c.way === i)) return true;
    // No box of its own (a dome, a compression driver): on the lowest way's cabinet.
    const d = speakerDesign(views[i]!, ways[i]!.inSpeaker);
    return k === 0 && !ways[i]!.chamberIn && !ways[i]!.sharesBoxWith && (!d || d.kind === "ib");
  };
  const front = ways.map((_, i) => i).filter(onFront);
  // A sealed space below the woofer's box: one more panel, the divider that closes the box.
  const below = k === 0 ? (s.speaker.cabinet?.below_cm ?? 0) : 0;
  const t = view.volume.wall_mm;
  const Wi = view.volume.width_cm * 10 - 2 * t, Di = view.volume.depth_cm * 10 - 2 * t;
  const divider: ChamberPanel[] = below > 0 ? [{ name: `Divider: closes the woofer's box, ${Math.round(boxVolumeOf(view).height_cm * 10 - t)} mm from the top`, qty: 1, a: Math.max(Wi, Di), b: Math.min(Wi, Di) }] : [];
  // Room no box needs, closed off under the spaces (#1190): its divider.
  const spare = plan?.spare_cm ?? 0;
  if (spare > 0) divider.push({ name: `Divider: closes the room no box needs, ${Math.round(view.volume.height_cm * 10 - t - (below > 0 ? below * 10 + t : 0) - spare * 10 - t)} mm from the top`, qty: 1, a: Math.max(Wi, Di), b: Math.min(Wi, Di) });
  // Nothing else on the lowest way's front: its own driver(s) still go where Layout puts them.
  if (front.length === 0 && chambers.length === 0 && divider.length === 0 && k !== 0) return none;
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  const places = placements(s, sd, { width_cm: view.volume.width_cm, height_cm: view.volume.height_cm });
  const centres = (i: number) => {
    const p = places[i]!;
    const n = views[i]!.drivers;
    return (n > 1 ? [p.y_cm - p.spacing_cm / 2, p.y_cm + p.spacing_cm / 2] : [p.y_cm]).map((y) => ({ x: Math.round(p.x_cm * 10), y: Math.round(y * 10) }));
  };
  const tweeterLike = (i: number) => ways[i]!.role === "tweeter" || ways[i]!.role === "supertweeter";
  const holes: FrontHole[] = front.map((i) => {
    const v = views[i]!;
    const typed = v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : 0;
    return { way: i, name: wayName(s, i), cutout_mm: typed || (tweeterLike(i) ? 0 : cutoutFromSd(sd[i]!)), at: centres(i), chamber: chambers.some((c) => c.way === i) };
  });
  return { own: centres(k), holes, panels: [...divider, ...chambers.flatMap((c) => c.panels)], chambers };
}

/** A hole on the cabinet: its centre on the front (or the back), mm from the outside left and top. */
export interface PlacedHole {
  kind: "driver" | "pr" | "port";
  diameter: number;
  slot?: { width: number; height: number };
  on: "front" | "back";
  x: number;
  y: number;
}

/** Space left round holes and between them (mm), as the cut list leaves. */
const HOLE_MARGIN = 15;
/** Space between two passive radiators' frames on a wall (mm). */
const FRAME_GAP = 5;

/** A passive radiator's frame (mm) from its cutout: the estimate the views draw (`prShape`), as no data gives it. */
export const prFrameMm = (cutout_mm: number) => frameFromCutoutCm(cutout_mm) * 10;

/**
 * A row (or column) of holes centred on `mid`: each centre, and where its first cutout starts and its
 * last ends. Cutouts keep HOLE_MARGIN between them; a passive radiator's frame clears its neighbour
 * too (#1967), unless `framed` is false.
 */
function lineOf(list: { kind: "pr" | "port"; diameter: number }[], size: (n: number) => number, mid: number, framed: boolean): { at: number[]; from: number; to: number } {
  const half = (n: number) => size(n) / 2;
  const frame = (n: number) => (list[n]!.kind === "pr" ? prFrameMm(list[n]!.diameter) / 2 : half(n));
  const at: number[] = [];
  let x = half(0);
  list.forEach((h, n) => {
    if (n > 0) {
      const cut = half(n - 1) + half(n) + HOLE_MARGIN;
      x += framed && (h.kind === "pr" || list[n - 1]!.kind === "pr") ? Math.max(cut, frame(n - 1) + frame(n) + FRAME_GAP) : cut;
    }
    at.push(x);
  });
  const start = mid - (x + half(list.length - 1)) / 2;
  return { at: at.map((v) => start + v), from: start, to: 2 * mid - start };
}

/**
 * Every hole on the lowest way's cabinet (or one that carries other ways): its own driver(s) and
 * the other ways' cutouts where Layout puts them, then its ports or passive radiators in a row below
 * the lowest driver or chamber, centred in the room left; on the back when they don't fit there or
 * `on: "back"` asks for it. Null for a box that isn't the speaker's front (the usual line of holes).
 */
export function frontLayout(view: AppState, ownCutout: number, others: { kind: "pr" | "port"; diameter: number; slot?: { width: number; height: number }; on?: "back"; /** The row it is in, whose centre on the back is typed this far from the top (mm). */ row?: number; rowY?: number }[]): { holes: PlacedHole[]; notes: string[] } | null {
  const f = cabinetFront(view);
  if (f.own.length === 0 && f.holes.length === 0 && f.chambers.length === 0) return null;
  const v = view.volume;
  const W = v.width_cm * 10, T = v.wall_mm;
  // Ports and passive radiators go in the woofer's box: above the divider when there's a sealed space below.
  const H = boxVolumeOf(view).height_cm * 10;
  const holes: PlacedHole[] = [];
  if (ownCutout > 0) for (const p of f.own) holes.push({ kind: "driver", diameter: ownCutout, on: "front", x: p.x, y: p.y });
  for (const h of f.holes) if (h.cutout_mm > 0) for (const p of h.at) holes.push({ kind: "driver", diameter: h.cutout_mm, on: "front", x: p.x, y: p.y });
  const notes: string[] = [];
  if (others.length === 0) return { holes, notes };
  // One cabinet (#1052, D5): the lowest way's port or PRs open from its own space only.
  const plan = cabinetPlan(view);
  const own = plan?.spaces.find((x) => x.way === 0);
  if (plan && own) {
    const vs = ventsOf(view, own, T, plan);
    for (const [n, h] of others.entries()) {
      const at = vs[n];
      if (!at) continue;
      holes.push({ kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), on: at.on, x: at.x, y: at.y });
    }
    if (vs.some((x) => x.tight)) notes.push(`No room for the ${others[0]!.kind === "port" ? "port" : "passive radiators"} in the ${wayName(view, 0).toLowerCase()}'s own space: make its box bigger, or the cabinet wider.`);
    return { holes, notes };
  }
  // Room below everything placed: drivers (with the frames' margin) and chambers.
  const used = Math.max(T, ...holes.map((h) => h.y + h.diameter / 2), ...f.chambers.map((c) => c.outer.y + c.outer.h));
  // A slot that folds along the walls opens against the floor (#776).
  const folds = linkedSlotFold(view) !== null;
  const yOf = (h: (typeof others)[number], y: number) => (folds && h.slot ? H - T - h.slot.height / 2 : y);
  const top = used + HOLE_MARGIN, bottom = H - T - HOLE_MARGIN;
  const across = (h: (typeof others)[number]) => (h.slot ? h.slot.width : h.diameter);
  const up = (h: (typeof others)[number]) => (h.slot ? h.slot.height : h.diameter);
  /** A row across: apart by their frames where the wall has the room, else by their cutouts. */
  const rowIn = (list: typeof others) => {
    const row = lineOf(list, (n) => across(list[n]!), W / 2, true);
    const framed = row.from >= T + HOLE_MARGIN;
    return { ...(framed ? row : lineOf(list, (n) => across(list[n]!), W / 2, false)), framed };
  };
  const rowOf = (list: typeof others) => list.reduce((s, h) => s + across(h) + HOLE_MARGIN, HOLE_MARGIN);
  // Those asked for (or put by the cut list) on the back go there; the rest below the drivers when they fit.
  const wantFront = others.filter((h) => h.on !== "back");
  const back = others.filter((h) => h.on === "back");
  const row = rowOf(wantFront);
  const tall = Math.max(0, ...wantFront.map(up));
  // Kept in the order asked for: the callers hand each group its holes by it.
  const put = new Map<(typeof others)[number], PlacedHole>();
  if (wantFront.length && bottom - top >= tall && row <= W - 2 * T) {
    const y = (top + bottom) / 2;
    const { at } = rowIn(wantFront);
    wantFront.forEach((h, n) => put.set(h, { kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), on: "front", x: at[n]!, y: yOf(h, y) }));
  } else if (wantFront.length) {
    back.unshift(...wantFront);
    const what = wantFront.every((h) => h.kind === "port") ? (wantFront.length > 1 ? "ports" : "port") : "passive radiators";
    notes.push(`No room for the ${what} below the drivers${f.chambers.length ? " and the chamber" : ""}: on the back.`);
  }
  if (back.length) {
    // Passive radiators too wide for a row across the back go one above the other where that fits (#1967).
    const wide = rowIn(back);
    const tallOk = back.some((h) => h.kind === "pr") && back.every((h) => !h.slot && h.diameter + 2 * HOLE_MARGIN <= W - 2 * T);
    const tallest = [true, false].map((framed) => lineOf(back, (n) => up(back[n]!), H / 2, framed)).find((c) => c.from >= T + HOLE_MARGIN);
    // A row typed so near the top or bottom that a column would leave the back stays across, where its cutouts fit so.
    const offTyped = (c: NonNullable<typeof tallest>) =>
      back.some((h, n) => {
        if (h.rowY === undefined) return false;
        const mine = back.flatMap((x, k) => (x.row === h.row ? [c.at[k]!] : []));
        const y = c.at[n]! + h.rowY - mine.reduce((a, b) => a + b, 0) / mine.length;
        return y - up(h) / 2 < T || y + up(h) / 2 > H - T;
      });
    const column = !wide.framed && tallOk && tallest && !(wide.from >= T + HOLE_MARGIN && offTyped(tallest)) ? tallest : undefined;
    back.forEach((h, n) => put.set(h, { kind: h.kind, diameter: h.diameter, ...(h.slot ? { slot: h.slot } : {}), on: "back", x: column ? W / 2 : wide.at[n]!, y: column ? column.at[n]! : yOf(h, H / 2) }));
  }
  for (const h of others) holes.push(put.get(h)!);
  return { holes, notes };
}

/**
 * The ways Build leaves off the cabinet (a way whose cutout is on the lowest way's front, a chamber's
 * or one with no box of its own, or that shares a box is in it): `own`, those with a box of their own
 * (#1000 builds that box); `unplaced`, those
 * with no box (a dome on an infinite baffle) on a cabinet that isn't a Box, whose front holds only
 * the lowest way's driver (they were called "its own box" there, wrongly).
 */
export function offCabinetWays(project: AppState): { own: Set<number>; unplaced: Set<number> } {
  const s = canonical(project);
  const onFront = new Set(cabinetFront(s).holes.map((h) => h.way));
  const own = new Set<number>();
  const unplaced = new Set<number>();
  s.speaker.ways.forEach((x, i) => {
    if (i === 0 || onFront.has(i) || x.sharesBoxWith || x.chamberIn) return;
    if (wayHasBox(viewOf(s, i))) own.add(i);
    else unplaced.add(i);
  });
  return { own, unplaced };
}
