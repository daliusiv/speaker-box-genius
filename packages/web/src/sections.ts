/**
 * One cabinet for every way (#1052): each way with a box (sealed, ported or PR) gets a space of its
 * own in the lowest way's Box-shaped cabinet, sized for its box's Vb; the cabinet's worked-out side
 * (depth by default) closes it.
 *
 * One way's space is the cabinet's main space: everything the others leave, so it may run behind
 * and beside their boxes. Every other boxed way gets a box inside it, built round its driver and as
 * deep as its volume needs; a box that needs the whole depth becomes a section across the cabinet
 * (it reaches both sides and the back, two dividers close it). A way with no box (a dome tweeter)
 * gets no space: its cutout opens into the space behind it, which grows by the driver. A way that
 * shares another's box (2.5-way) is in that way's space.
 *
 * Pure: geometry in mm (x and y from the cabinet's outside left and top, depth from the front's
 * inner face), volumes in litres. Deterministic, and independent of the order the ways were added
 * in beyond their rank on the front.
 */
import { frontRowAt } from "./ventCut.ts";
import { clearanceNeeded, netVolume, reachBehindBaffle, shapeSections, type VolumeResult } from "@sbg/engine";
import { cachedMechanics, mountOf, shapeOfWay } from "./driverMechanics.ts";
import { boxChamberInside, CHAMBER_CLEARANCE, cutoutFromSd, placements, wayCutoutMm, type Placement } from "./placement.ts";
import { prTotal, volumeInputOf } from "./volumeInput.ts";
import { prCutoutOf, prGroupsOf } from "./prMounting.ts";
import { canonical, speakerDesign, viewOf, wayName, type ChamberShape } from "./speaker.ts";
import type { AppState, DesignState } from "./state.ts";

/** Which side of the cabinet is worked out: the other two are typed. "none": all three typed. */
export type Solve = "depth" | "height" | "none";

export interface SpaceOpen {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
  back: boolean;
}

export interface SpacePanel {
  name: string;
  qty: number;
  /** Long and short side (mm). */
  a: number;
  b: number;
}

export interface Space {
  /** Index in speaker.ways. */
  way: number;
  /** The cabinet's main space; a box inside it; a section across the cabinet (a box that reaches both sides and the back). */
  shape: "main" | "box" | "section";
  /** Picked by the solver (no Built as stored). */
  auto: boolean;
  /** Ways with no box of their own, and ways sharing this way's box, whose drivers sit in this space. */
  holds: number[];
  /** The box's Vb: what the way is simulated in. */
  vb_l: number;
  /** Inside volume this Vb needs (the volume calculator's deductions added back). */
  gross_l: number;
  /** What it gets as built. */
  net_l: number;
  /** The Vb can't be built behind the driver (or round its port): the least that can. */
  least_l: number | null;
  /** Inside size (mm); the main space: the cabinet's inside. */
  inside: { w: number; h: number; d: number };
  /** Outside of a box or section (mm); the main space: its inside. */
  outer: { x: number; y: number; w: number; h: number; d: number };
  /** Sides closed by the cabinet's own walls. */
  open: SpaceOpen;
  /** What it takes from the main space (boards included); 0 for the main space. */
  takes_l: number;
  /** The way's cutout (mm) and its centre(s) on the front. */
  cutout_mm: number;
  centres: { x: number; y: number }[];
  /** How far up and down the front the cutouts in it reach (mm): its way's, and those of the ways that share its box. */
  reach: { y0: number; y1: number };
  /** A section: the boxes standing in it (their ways). The main space: absent (every box not in a section stands in it). */
  within?: number[];
  /** Its port or passive radiators (a higher way's; the lowest way's go through the cut list's own layout): each hole's centre, mm. */
  vents: SpaceVent[];
  /** A box that runs wall to wall in front of the main space: the passage it leaves behind it (cm²), and the main way's cone area. */
  passage: { area_cm2: number; cone_cm2: number } | null;
  /**
   * A box in the main space's narrowest place, where what stands at one height leaves less than the main way's
   * cone area together (boxes side by side, or one board over two) and no box's own `passage` says so (#1867).
   */
  neck?: { area_cm2: number; cone_cm2: number };
  /** A box that ends on the one it stands on, though another further down is within reach (#1231). Only for picking a plan. */
  stops?: true;
  panels: SpacePanel[];
  /** A box: the room it keeps below its driver for its port or PRs (mm); 0 when they go beside the driver. */
  ventRow?: number;
  /**
   * Built as says a box inside, and the cabinet's typed sides leave it no room for a back of its own
   * (#1969): it is a section instead. The least outside depth (mm) it would be a box at, null when none is.
   */
  noBox?: { depth_mm: number | null };
  /** A box whose bottom board is shared with the box below and made to cover it too (#1185): across and depth (mm, as `outer`). */
  board?: { x: number; w: number; d: number };
}

export interface SpaceVent {
  kind: "port" | "pr";
  /** Round: its diameter; a slot: its width and height (mm). */
  diameter: number;
  slot?: { width: number; height: number };
  on: "front" | "back";
  x: number;
  y: number;
  /** It doesn't fit its space's wall: placed anyway (a Checks row says so). */
  tight: boolean;
}

export interface CabinetPlan {
  /** Outside size (cm), the worked-out side included. */
  size: { width_cm: number; height_cm: number; depth_cm: number };
  solved: Solve;
  /** The worked-out side is held up by a driver, a box or a port: its least value (mm) and why. */
  floor: { mm: number; why: string } | null;
  /** Inside height (cm) no space needs: closed off below the lowest space by a divider. */
  spare_cm: number;
  /** The user's own sealed space below (cm). */
  below_cm: number;
  /** The front stack's least inside height (mm): every driver with its box. */
  frontNeed_mm: number;
  spaces: Space[];
  /** Ways the cabinet can't hold (a higher way whose box is a bandpass or a line). */
  left: number[];
  /** Ways with no box (and not a tweeter) whose cone shares another way's air. */
  sharing: number[];
  places: Placement[];
  /**
   * Two ways' boxes that still overlap after sharing a panel and the least clearance (#1185): the
   * upper and lower way, by how much (mm), and where the lower way's driver would clear it (cm from the top).
   */
  overlaps: { upper: number; lower: number; mm: number; moveTo_cm: number; cutout?: boolean; space?: number }[];
}

/** A round port's hole (mm): the tube's outside diameter, its flare included, as the cut list cuts the lowest way's. */
const portHole = (d: Extract<DesignState, { kind: "vented" }>, view: AppState) => (d.diameter_cm + 2 * (d.flare_cm ?? 0)) * 10 + 2 * view.volume.portWall_mm;

/** Box kinds a way's space is sized for. */
const BOXED = new Set<DesignState["kind"]>(["sealed", "vented", "pr"]);

/** Room behind a port's inner end (mm): about its diameter, at least 5 cm. */
const portEnd = (dia_mm: number) => Math.max(50, dia_mm);
/** Space round holes on the front (mm), as the cut list leaves. */
const HOLE_MARGIN = 15;

/** A way's basket and motor deeper than z (mm behind the front's inner face): the widest radius there, 0 when none of it is. */
function motorPast(view: AppState, z: number, t: number): number {
  const shape = shapeOfWay(view, cachedMechanics(view.driverOrigin));
  let r = 0;
  for (const q of shapeSections(shape, mountOf(view, t))) {
    if (q.part === "cone" || q.part === "flange") continue;
    const z0 = q.z0 - t, z1 = q.z1 - t;
    if (z1 > z) r = Math.max(r, q.r1, q.r0 + ((q.r1 - q.r0) * Math.max(0, z - z0)) / (z1 - z0));
    // An isobaric pair's second driver stands behind the first.
    if (view.isobaric && z1 + shape.depth > z) r = Math.max(r, q.r0, q.r1);
  }
  return r;
}
/** The least room (mm) between a cutout and a box wall when two boxes are squeezed between their drivers (#1185). */
const MIN_CLEARANCE = 10;
/** The tallest the solver goes (mm). */
const MAX_MM = 3000;
const round5 = (mm: number) => Math.ceil(mm / 5) * 5;

interface WayIn {
  i: number;
  kind: "boxed" | "nobox" | "shared" | "left";
  design: DesignState | null;
  view: AppState;
  vb: number;
  /** Deductions as litres, the bracing's share apart. */
  fixed_l: number;
  brace: number;
  disp_l: number;
  cut: number;
  /** A dome with no size in the database (#1693): the cutout its boards must clear at least; they keep clear of `cut` where there is room. Else `cut`. */
  cutLeast: number;
  span: number;
  /** Least depth behind the front's inner face (mm), and why. */
  floor: number;
  floorWhy: string;
  /** Front room below the driver its vents need (mm), and how wide their row is. */
  ventH: number;
  ventW: number;
  /** A straight port's least depth (mm): its length and room behind its end. */
  portFloor: number;
  shape: ChamberShape | "main" | null;
  sd: number;
  /** The ways that share its box (a 2.5-way's other woofer): the box is built round their drivers too. */
  sharers: number[];
}

/** A way's cutouts on the front (mm): centres and radius. */
function cutoutsOf(w: WayIn, place: Placement): { x: number; y: number; r: number }[] {
  const half = w.view.drivers > 1 ? (place.spacing_cm * 10) / 2 : 0;
  return (half ? [-half, half] : [0]).map((dy) => ({ x: place.x_cm * 10, y: place.y_cm * 10 + dy, r: w.cut / 2 }));
}

/** True when the project is a one-cabinet speaker the solver sizes (§3.1 of the plan). */
export function isCovered(s0: AppState): boolean {
  const s = canonical(s0);
  const ways = s.speaker?.ways ?? [];
  if (ways.length < 2 || s.volume.shape !== "box" || !s.speaker.cabinet?.solve) return false;
  const d = speakerDesign(viewOf(s, 0), ways[0]!.inSpeaker);
  return !!d && BOXED.has(d.kind);
}

/** The gross a net volume needs, given what the calculator takes off. */
const grossFor = (net: number, fixed: number, brace: number) => (net + fixed) / Math.max(0.05, 1 - brace / 100);
/** The net a gross gives. */
const netOf = (gross: number, fixed: number, brace: number) => gross * (1 - brace / 100) - fixed;

function wayInputs(s: AppState): WayIn[] {
  const ways = s.speaker.ways;
  const t = s.volume.wall_mm;
  const ins = ways.map((x, i): WayIn => {
    const view = viewOf(s, i);
    const d = speakerDesign(view, x.inSpeaker);
    const kind: WayIn["kind"] = x.sharesBoxWith && i > 0 ? "shared" : !d || d.kind === "ib" ? "nobox" : BOXED.has(d.kind) ? "boxed" : i === 0 ? "boxed" : "left";
    const sd = view.ts.sd_cm2 ?? 50;
    const cut = wayCutoutMm(x.role, view.volume.driverCutout_mm, sd);
    const n = view.drivers;
    const disp = Math.max(0, view.volume.driverDisp_l) * n * (view.isobaric ? 2 : 1);
    const base: WayIn = { i, kind, design: d, view, vb: 0, fixed_l: 0, brace: 0, disp_l: disp, cut, cutLeast: view.volume.driverCutout_mm > 0 ? cut : cutoutFromSd(sd), span: cut, floor: 0, floorWhy: "", ventH: 0, ventW: 0, portFloor: 0, shape: x.chamberShape, sd: sd * n, sharers: [] };
    // Least depth behind the driver: its reach behind the front and the clearance its motor needs.
    const shape = shapeOfWay(view, cachedMechanics(view.driverOrigin));
    // Measured from the front's inner face, as Checks' clearance is (#1301: a board less left the motor 3 mm from its box's back).
    base.floor = Math.ceil(reachBehindBaffle(shape, mountOf(view, t)) + clearanceNeeded(shape)) + (view.isobaric ? Math.ceil(shape.depth) : 0);
    base.floorWhy = `the ${wayName(s, i).toLowerCase()}'s driver`;
    if (kind !== "boxed" || !d || !("vb_l" in d)) return base;
    const inp = volumeInputOf(view, d);
    // What the calculator takes off, bracing apart (it is a share of the gross).
    const big = netVolume({ ...inp, shape: { kind: "box", width_cm: 1000, height_cm: 100, depth_cm: 100 }, wall_mm: 0, bracing_pct: 0, other_l: inp.other_l });
    base.fixed_l = big.gross_l - big.net_l;
    base.brace = inp.bracing_pct ?? 0;
    base.vb = d.vb_l;
    if (n > 1) base.span = (s.speaker.ways[i]!.spacing_cm ?? 0) * 10 + cut;
    if (d.kind === "vented") {
      const hole = portHole(d, view);
      const across = d.shape === "slot" ? d.slotWidth_cm * 10 : hole;
      const up = d.shape === "slot" ? d.slotHeight_cm * 10 : hole;
      if (d.vent?.wall !== "back") {
        base.ventH = up + HOLE_MARGIN;
        base.ventW = d.count * (across + HOLE_MARGIN) + HOLE_MARGIN;
      }
      // Room behind the tube's inner end: about its own (inside) diameter.
      base.portFloor = Math.ceil(d.length_cm * 10 + portEnd(d.shape === "slot" ? up : d.diameter_cm * 10));
    } else if (d.kind === "pr") {
      const prCut = Math.max(0, view.volume.prCutout_mm) || cut;
      const count = prTotal(d);
      if (d.vent?.wall !== "back") {
        base.ventH = prCut + HOLE_MARGIN;
        base.ventW = count * (prCut + HOLE_MARGIN) + HOLE_MARGIN;
      }
    }
    return base;
  });
  // A shared box holds the other way's drivers too (#1687): their volume comes off its air, and it is deep enough for them.
  for (const w of ins) {
    if (w.kind !== "shared") continue;
    const host = ins.find((h) => h.kind === "boxed" && ways[h.i]!.id === ways[w.i]!.sharesBoxWith);
    if (!host) continue;
    host.sharers.push(w.i);
    host.fixed_l += w.disp_l;
    if (w.floor > host.floor) {
      host.floor = w.floor;
      host.floorWhy = w.floorWhy;
    }
  }
  return ins;
}

/** A box inside the cabinet round way w's driver (and those of the ways sharing its box, at `places`), for these inside sizes. */
function boxFor(w: WayIn, need_l: number, ins: WayIn[], places: Placement[], W: number, top: number, bottom: number, Di: number, t: number, forced: "box" | "section" | null, roomBelow = Infinity): Space {
  const Wi = W - 2 * t;
  const own = cutoutsOf(w, places[w.i]!);
  const all = [...own, ...w.sharers.flatMap((j) => cutoutsOf(ins[j]!, places[j]!))];
  const x0 = Math.min(...all.map((c) => c.x - c.r)), x1 = Math.max(...all.map((c) => c.x + c.r));
  const y0 = Math.min(...all.map((c) => c.y - c.r)), y1 = Math.max(...all.map((c) => c.y + c.r));
  const cx = (x0 + x1) / 2, wide = x1 - x0;
  const span = w.sharers.length ? y1 - y0 : w.span;
  const centres = own.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y) }));
  const vol = need_l * 1e6;
  const floor = Math.max(w.floor, w.portFloor);
  const open: SpaceOpen = { top: false, bottom: false, left: false, right: false, back: false };
  // Round its driver (and its vents below it on the front), as deep as its volume needs.
  let h = boxChamberInside(span) + w.ventH;
  let bw = Math.max(boxChamberInside(wide), round5(w.ventW));
  // No room for the vents' row above the next driver down (#1190): beside its driver instead, when the cabinet is wide enough.
  let beside = 0;
  if (w.ventH > 0 && w.ventH + CHAMBER_CLEARANCE + t + MIN_CLEARANCE > roomBelow && boxChamberInside(wide) + round5(w.ventW) + 2 * t <= Wi) {
    beside = round5(w.ventW);
    h = Math.max(boxChamberInside(span), w.ventH + 2 * HOLE_MARGIN);
    bw = boxChamberInside(wide) + beside;
  }
  let d = Math.max(vol / (bw * h), floor);
  let section = forced === "section";
  if (!section && d + 2 * t > Di) {
    // Too deep for the cabinet: wider, then wall to wall, then a section.
    d = Di - t;
    // Never narrower than round its driver (#1593: a 12" woofer's 4 L box came out 145 mm wide, its cutout 70 mm past it).
    bw = Math.max(bw, round5(vol / (h * d)));
    if (bw + 4 * t > Wi) {
      bw = Wi;
      open.left = open.right = true;
      d = Math.max(vol / (bw * h), floor);
      if (d + 2 * t > Di) section = true;
    }
  }
  if (section) {
    bw = Wi;
    open.left = open.right = open.back = true;
    d = Di;
    h = Math.max(h, vol / (Wi * Di));
  }
  // Across: centred on the driver, kept inside; a wall within a board of the cabinet's uses that wall (#1035).
  if (!open.left || !open.right) {
    const ow = bw + 2 * t;
    const x = Math.min(Math.max(cx + beside / 2 - ow / 2, t), W - t - ow);
    open.left = x - t < t;
    open.right = W - t - (x + ow) < t;
    if (open.left && open.right) bw = Wi;
  }
  // Up and down: the driver at the top of its box, kept inside the spaces.
  let oh = h + 2 * t;
  let oy = Math.min(Math.max(y0 - CHAMBER_CLEARANCE - t, top), bottom - oh);
  oy = Math.max(oy, top);
  if (oy - top < t) {
    open.top = true;
    oy = top;
  }
  if (bottom - (oy + oh) < t) {
    open.bottom = true;
    h = bottom - oy - (open.top ? 0 : t);
  }
  oh = h + (open.top ? 0 : t) + (open.bottom ? 0 : t);
  // Keep the volume: the depth follows the final width and height; a section stays full depth and grows taller.
  if (!section) {
    d = Math.max(vol / (bw * h), floor);
    if (d + 2 * t > Di) {
      open.back = true;
      d = Di;
    }
  } else if (!open.bottom) {
    const want = vol / (bw * d);
    if (want > h) {
      h = Math.min(want, bottom - oy - (open.top ? 0 : t));
      oh = h + (open.top ? 0 : t) + (open.bottom ? 0 : t);
    }
  }
  const ow = bw + (open.left ? 0 : t) + (open.right ? 0 : t);
  const ox = open.left ? t : open.right ? W - t - ow : Math.min(Math.max(cx + beside / 2 - ow / 2, t), W - t - ow);
  const od = d + (open.back ? 0 : t);
  const built = (bw * h * d) / 1e6;
  const net = netOf(built, w.fixed_l, w.brace);
  const least = built > need_l * 1.005 + 0.05 ? Math.round(net * 10) / 10 : null;
  const shape: Space["shape"] = open.left && open.right && open.back ? "section" : "box";
  const passage = open.left && open.right && !open.back ? { area_cm2: Math.round((Wi * (Di - od)) / 100), cone_cm2: 0 } : null;
  const panels: SpacePanel[] = [];
  const tb = (open.top ? 0 : 1) + (open.bottom ? 0 : 1);
  const sides = (open.left ? 0 : 1) + (open.right ? 0 : 1);
  if (shape === "section") {
    if (tb) panels.push({ name: tb === 2 ? "dividers" : "divider", qty: tb, a: Math.max(Wi, Di), b: Math.min(Wi, Di) });
  } else {
    if (!open.back) panels.push({ name: "back", qty: 1, a: Math.max(ow, oh), b: Math.min(ow, oh) });
    if (tb) panels.push({ name: tb === 2 ? "top and bottom" : open.top ? "bottom" : "top", qty: tb, a: Math.max(ow, d), b: Math.min(ow, d) });
    if (sides) panels.push({ name: sides === 2 ? "sides" : "side", qty: sides, a: Math.max(h, d), b: Math.min(h, d) });
  }
  return {
    way: w.i,
    shape,
    auto: forced === null,
    holds: [],
    vb_l: w.vb,
    gross_l: need_l,
    net_l: net,
    least_l: least,
    inside: { w: Math.round(bw), h: Math.round(h), d: Math.round(d) },
    outer: { x: Math.round(ox), y: Math.round(oy), w: Math.round(ow), h: Math.round(oh), d: Math.round(od) },
    open,
    takes_l: (ow * oh * od) / 1e6,
    cutout_mm: w.cut,
    centres,
    reach: { y0: Math.min(...all.map((c) => Math.round(c.y) - c.r)), y1: Math.max(...all.map((c) => Math.round(c.y) + c.r)) },
    passage,
    vents: [],
    panels,
    ventRow: beside ? 0 : w.ventH,
  };
}

/** A box's boards, as boxFor lists them (inside height h, depth d). */
function boxPanels(open: SpaceOpen, ow: number, oh: number, h: number, d: number): SpacePanel[] {
  const panels: SpacePanel[] = [];
  const tb = (open.top ? 0 : 1) + (open.bottom ? 0 : 1);
  const sides = (open.left ? 0 : 1) + (open.right ? 0 : 1);
  if (!open.back) panels.push({ name: "back", qty: 1, a: Math.max(ow, oh), b: Math.min(ow, oh) });
  if (tb) panels.push({ name: tb === 2 ? "top and bottom" : open.top ? "bottom" : "top", qty: tb, a: Math.max(ow, d), b: Math.min(ow, d) });
  if (sides) panels.push({ name: sides === 2 ? "sides" : "side", qty: sides, a: Math.max(h, d), b: Math.min(h, d) });
  return panels;
}

/**
 * Two ways' boxes one above the other that overlap (their drivers too close for 25 mm clearance and
 * a board each, #1185, Dalius 7 Dec option 1): they share one board (the bigger box's top or bottom,
 * when it covers the other box), else each keeps its own; the clearance from each cutout shrinks
 * as far as 10 mm. Each box keeps its volume (deeper when shorter). Pairs that still overlap are
 * returned, with where the lower driver would clear them.
 */
function fitNeighbours(s: AppState, spaces: Space[], ins: WayIn[], t: number, Di: number, W: number): CabinetPlan["overlaps"] {
  const out: CabinetPlan["overlaps"] = [];
  const boxes = spaces.filter((sp) => sp.shape === "box").sort((a, b) => a.outer.y - b.outer.y);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i]!, B = boxes[j]!;
      const across = A.outer.x < B.outer.x + B.outer.w - 0.5 && B.outer.x < A.outer.x + A.outer.w - 0.5;
      // Overlapping, or closer than a board: one board between them does.
      if (!across || A.outer.y + A.outer.h <= B.outer.y - t + 0.5) continue;
      // A already stands on a box between the two (#1231): that one and B are the neighbours, next.
      // Not when that box overlaps B itself: A can then reach into B too, and nothing else would part them.
      // Nor when A stands on B as well: it shares its board with B then, or there would be two.
      if (boxes.slice(i + 1, j).some((C) => Math.abs(A.outer.y + A.outer.h - C.outer.y) <= 1.5 && C.open.top !== A.open.bottom && C.reach.y1 < B.reach.y0) && A.outer.y + A.outer.h < B.outer.y - 1.5) {
        A.stops = true;
        continue;
      }
      const wa = ins[A.way]!;
      // What each box must keep: A's driver and the vents below it; B's driver.
      const aLow = A.reach.y1 + (A.ventRow ?? wa.ventH);
      const bHigh = B.reach.y0;
      // A's port row reaching past B's cutout is an overlap too (#1190): no room at all between them.
      const covers = (X: Space, Y: Space) => Y.outer.x >= X.outer.x - 0.5 && Y.outer.x + Y.outer.w <= X.outer.x + X.outer.w + 0.5 && Y.outer.d <= X.outer.d + 0.5;
      // The board between them is the bigger box's own, or A's bottom made to cover both (Dalius 7 Dec).
      const owner = covers(B, A) ? "B" : "A";
      const gap = bHigh - aLow;
      const boards = 1;
      if (gap < boards * t + 2 * MIN_CLEARANCE) {
        const by = boards * t + 2 * MIN_CLEARANCE - gap;
        const at = B.centres.reduce((a, c) => a + c.y, 0) / B.centres.length;
        out.push({ upper: A.way, lower: B.way, mm: Math.round(A.outer.y + A.outer.h - B.outer.y), moveTo_cm: Math.ceil(at + by) / 10 });
        continue;
      }
      // One board over both that would run wall to wall and front to back cuts the main space's air in
      // two (#1190): the wall-to-wall box takes the whole depth instead, and is sized as a section.
      if (owner === "A" && !covers(A, B)) {
        const x0 = Math.min(A.outer.x, B.outer.x), x1 = Math.max(A.outer.x + A.outer.w, B.outer.x + B.outer.w);
        if (x1 - x0 >= W - 2 * t - 1 && Math.max(A.outer.d, B.outer.d) >= Di - 1) {
          const wide = B.open.left && B.open.right ? B : A;
          wide.open = { ...wide.open, left: true, right: true, back: true };
          continue;
        }
      }
      // The board's top: where its owner had it when that keeps 25 mm from both cutouts, else
      // midway between them (down to 10 mm each side).
      const was = owner === "A" ? A.outer.y + A.outer.h - t : B.outer.y;
      const lo = aLow + CHAMBER_CLEARANCE, hi = bHigh - CHAMBER_CLEARANCE - t;
      const top = lo <= hi ? Math.min(Math.max(was, lo), hi) : aLow + (gap - boards * t) / 2;
      // A ends at its bottom board (or on B's top board when B owns it); B starts below the board.
      reshape(A, ins, t, Di, { end: top + (owner === "B" ? 0 : t), open: owner === "B" ? "bottom" : null }, W);
      reshape(B, ins, t, Di, { start: top + (owner === "A" ? t : 0), open: owner === "A" ? "top" : null }, W);
      if (owner === "A" && !covers(A, B)) {
        // A's bottom made to cover B's top: one board across both boxes.
        const x0 = Math.min(A.outer.x, B.outer.x), x1 = Math.max(A.outer.x + A.outer.w, B.outer.x + B.outer.w);
        A.board = { x: x0, w: x1 - x0, d: Math.max(A.outer.d, B.outer.d) };
        // What the board takes beyond A's own footprint comes out of the air round the boxes.
        A.takes_l += ((A.board.w * A.board.d - A.outer.w * A.outer.d) * t) / 1e6;
        sharedBottom(s, A, B, t);
      }
    }
  }
  return out;
}

/**
 * A box next to the cutout of a way that isn't in it and has no box of its own (the main space's
 * driver, a dome): its board keeps at least 10 mm from that cutout, the box made shorter (and
 * deeper) for it (#1190, as #1185 does between two boxes). A box that can't (its own driver, or its
 * port row, is in the way) is returned as an overlap, with where the lower driver would clear it.
 * An estimated dome (cutLeast) is cleared as far as there is room, and is an overlap only past its least.
 */
function clearCutouts(spaces: Space[], ins: WayIn[], places: Placement[], t: number, Di: number, W: number): CabinetPlan["overlaps"] {
  const out: CabinetPlan["overlaps"] = [];
  for (const B of spaces.filter((sp) => sp.shape === "box")) {
    const wb = ins[B.way]!;
    for (const w of ins) {
      if (w.i === B.way || B.holds.includes(w.i) || w.kind === "left" || spaces.some((sp) => sp.way === w.i)) continue;
      const p = places[w.i]!;
      const half = w.view.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
      const cx = p.x_cm * 10, cy = p.y_cm * 10, r = w.cut / 2;
      if (cx + r <= B.outer.x || cx - r >= B.outer.x + B.outer.w) continue;
      const cTop = cy - half - r, cLow = cy + half + r, spare = (w.cut - w.cutLeast) / 2;
      if (cLow + MIN_CLEARANCE <= B.outer.y || cTop - MIN_CLEARANCE >= B.outer.y + B.outer.h) continue;
      const ownTop = B.reach.y0;
      const ownLow = B.reach.y1 + (B.ventRow ?? wb.ventH);
      const ownUp = B.centres.reduce((a, c) => a + c.y, 0) / B.centres.length - ownTop;
      if (cy > (ownTop + ownLow) / 2) {
        // The cutout is below the box's driver: the box ends above it.
        const end = Math.max(cTop - MIN_CLEARANCE, Math.min(cTop + spare - MIN_CLEARANCE, ownLow + MIN_CLEARANCE + t));
        if (end >= B.outer.y + B.outer.h) continue;
        if (end - t >= ownLow + MIN_CLEARANCE) {
          B.open = { ...B.open, bottom: false };
          partFrom(spaces, B, "bottom", B.outer.y + B.outer.h - end, t);
          reshape(B, ins, t, Di, { end, open: null }, W);
        } else out.push({ upper: B.way, lower: w.i, mm: Math.round(B.outer.y + B.outer.h - cTop - spare), moveTo_cm: Math.ceil(ownLow + 2 * MIN_CLEARANCE + t + r + half) / 10, cutout: true, space: B.way });
      } else {
        const start = Math.min(cLow + MIN_CLEARANCE, Math.max(cLow - spare + MIN_CLEARANCE, ownTop - MIN_CLEARANCE - t));
        if (start <= B.outer.y) continue;
        if (start + t <= ownTop - MIN_CLEARANCE) {
          B.open = { ...B.open, top: false };
          partFrom(spaces, B, "top", start - B.outer.y, t);
          reshape(B, ins, t, Di, { start, open: null }, W);
        } else out.push({ upper: w.i, lower: B.way, mm: Math.round(cLow - spare - B.outer.y), moveTo_cm: Math.ceil(cLow + 2 * MIN_CLEARANCE + t + ownUp) / 10, cutout: true, space: B.way });
      }
    }
  }
  return out;
}

/**
 * What is still in the wrong place once every space is sized (#1190): a cutout that a box's or
 * section's board crosses (its own, pinned too close to the next driver, or another way's). Each is an
 * overlap Checks shows, with the lower driver moved down by what is in the way.
 */
function clashes(spaces: Space[], ins: WayIn[], places: Placement[], t: number, known: CabinetPlan["overlaps"]): CabinetPlan["overlaps"] {
  const out: CabinetPlan["overlaps"] = [];
  const main = spaces[0]!;
  const seen = (a: number, b: number) => [...known, ...out].some((o) => (o.upper === a && o.lower === b) || (o.upper === b && o.lower === a));
  const yOf = (i: number) => places[i]!.y_cm * 10;
  const add = (space: Space, other: number, mm: number) => {
    if (space.way === other || seen(space.way, other) || !(mm > 1.5)) return;
    const [upper, lower] = yOf(space.way) <= yOf(other) ? [space.way, other] : [other, space.way];
    out.push({ upper, lower, mm: Math.round(mm), moveTo_cm: Math.ceil(yOf(lower) + mm + MIN_CLEARANCE) / 10, cutout: true, space: space.way });
  };
  for (const w of ins) {
    if (w.kind === "left") continue;
    const p = places[w.i]!;
    const half = w.view.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
    const r = w.cutLeast / 2, cx = p.x_cm * 10;
    const own = spaces.find((sp) => sp.way === w.i) ?? spaces.find((sp) => sp.holds.includes(w.i));
    for (const cy of half ? [yOf(w.i) - half, yOf(w.i) + half] : [yOf(w.i)]) {
      if (own && own.shape !== "main" && (own.way === w.i || w.kind === "shared")) {
        // Its own space's boards (a shared box is its space too).
        const y0 = own.outer.y + (own.open.top ? 0 : t), y1 = own.outer.y + own.outer.h - (own.open.bottom ? 0 : t);
        const by = Math.max(y0 - (cy - r), cy + r - y1);
        // What it runs into: the driver on that side, else the main space's.
        const next = ins.filter((x) => x.i !== w.i && x.kind !== "left" && (cy + r > y1 ? yOf(x.i) > cy : yOf(x.i) < cy)).sort((a, b) => Math.abs(yOf(a.i) - cy) - Math.abs(yOf(b.i) - cy))[0];
        if (by > 1.5) add(own, next?.i ?? main.way, by);
      }
      for (const sp of spaces) {
        if (sp === own || sp.shape === "main" || sp.holds.includes(w.i)) continue;
        if (sp.shape === "section" && own && (sp.within?.includes(own.way) || sp.within?.includes(w.i))) continue;
        if (cx + r <= sp.outer.x || cx - r >= sp.outer.x + sp.outer.w) continue;
        const into = Math.min(cy + r - sp.outer.y, sp.outer.y + sp.outer.h - (cy - r));
        add(sp, w.i, into);
      }
    }
  }
  return out;
}

/** A box given a new top or bottom (mm from the outside top), keeping its built volume. */
function reshape(sp: Space, ins: WayIn[], t: number, Di: number, to: { start?: number; end?: number; open: "top" | "bottom" | null }, W?: number) {
  const w = ins[sp.way]!;
  const builtOld = (sp.inside.w * sp.inside.h * sp.inside.d) / 1e6;
  const y0 = to.start ?? sp.outer.y, y1 = to.end ?? sp.outer.y + sp.outer.h;
  const open = { ...sp.open, ...(to.open ? { [to.open]: true } : {}) };
  const h = y1 - y0 - (open.top ? 0 : t) - (open.bottom ? 0 : t);
  if (!(h > 0)) return;
  let d = Math.max((builtOld * 1e6) / (sp.inside.w * h), w.floor, w.portFloor);
  // Deeper than the cabinet leaves behind it, or less than a board short of it (#1688: its back would stand
  // against the cabinet's, with a sealed pocket between), as boxFor: it reaches the back (its own back board goes).
  let iw = sp.inside.w, ox = sp.outer.x;
  open.back = false;
  // Only the last board's depth short: a little wider leaves its back its own, with air behind it.
  if (W !== undefined && d + 2 * t > Di && d + t <= Di && !open.left && !open.right) {
    const most = Di - 2 * t, wider = round5((builtOld * 1e6) / (h * most));
    if (Math.max(w.floor, w.portFloor) <= most && wider + 4 * t <= W - 2 * t) {
      iw = Math.max(iw, wider);
      d = Math.max((builtOld * 1e6) / (iw * h), w.floor, w.portFloor);
      const ow = iw + 2 * t;
      ox = Math.min(Math.max(sp.outer.x + sp.outer.w / 2 - ow / 2, t), W - t - ow);
    }
  }
  if (d + 2 * t > Di) {
    d = Di;
    open.back = true;
    // Still short of its volume at the full depth (#1190): wider, as far as wall to wall.
    const want = (builtOld * 1e6) / (h * d);
    if (W !== undefined && want > iw + 0.5 && !(open.left && open.right)) {
      const Wi = W - 2 * t;
      iw = Math.min(Wi, round5(want));
      let ow = iw + (open.left ? 0 : t) + (open.right ? 0 : t);
      if (ow + 2 * t > Wi) {
        iw = Wi;
        ow = Wi;
        open.left = open.right = true;
      }
      const cx = sp.centres[0]!.x;
      ox = open.left ? t : open.right ? W - t - ow : Math.min(Math.max(cx - ow / 2, t), W - t - ow);
    }
  }
  const built = (iw * h * d) / 1e6;
  const od = d + (open.back ? 0 : t);
  sp.net_l += (built - builtOld) * (1 - w.brace / 100);
  // Held bigger than its Vb (its driver's depth, its port): the least that can be built, as boxFor says it.
  sp.least_l = sp.net_l > sp.vb_l * 1.005 + 0.05 ? Math.round(sp.net_l * 10) / 10 : null;
  sp.open = open;
  sp.inside = { w: Math.round(iw), h: Math.round(h), d: Math.round(d) };
  sp.outer = { ...sp.outer, x: Math.round(ox), w: Math.round(iw + (open.left ? 0 : t) + (open.right ? 0 : t)), y: Math.round(y0), h: Math.round(y1 - y0), d: Math.round(od) };
  sp.takes_l = (sp.outer.w * sp.outer.h * od) / 1e6;
  if (sp.passage) sp.passage = open.back ? null : { ...sp.passage, area_cm2: Math.round((sp.inside.w * (Di - od)) / 100) };
  const sharedName = sp.board ? sp.panels.find((p) => p.name.startsWith("bottom, shared"))?.name : undefined;
  sp.panels = boxPanels(open, sp.outer.w, sp.outer.h, h, d);
  // A bottom shared with the box below (fitNeighbours) stays shared, across both boxes as they are now:
  // a later reshape (clear of a cutout) gave the box its own bottom again in the cut list while the
  // 3D view drew the shared board (#1594).
  if (sp.board && sharedName && !open.bottom) {
    const x0 = Math.min(sp.board.x, sp.outer.x), x1 = Math.max(sp.board.x + sp.board.w, sp.outer.x + sp.outer.w);
    sp.board = { x: x0, w: x1 - x0, d: Math.max(sp.board.d, od) };
    const shared: SpacePanel = { name: sharedName, qty: 1, a: Math.max(sp.board.w, sp.board.d), b: Math.min(sp.board.w, sp.board.d) };
    sp.panels = sp.panels.map((p) => (p.name === "back" ? { ...p, a: Math.max(sp.outer.w, sp.outer.h - t), b: Math.min(sp.outer.w, sp.outer.h - t) } : p));
    sp.panels = sp.panels.flatMap((p) => (p.name === "top and bottom" ? [{ ...p, name: "top", qty: 1 }, shared] : p.name === "bottom" ? [shared] : [p]));
  } else if (open.bottom) delete sp.board;
}

/**
 * Box `sp` is about to leave its neighbour on one side (its board there moves by `by` mm, or it becomes a
 * section, whose divider goes elsewhere): a board the two shared becomes the neighbour's own (its inside
 * stays as it is), and a board made to cover both is cut back to the box that has it (#1688).
 */
function partFrom(spaces: Space[], sp: Space, side: "top" | "bottom", by: number, t: number) {
  // Less than a board: the neighbour's own one would stand in this one's way.
  if (by < t) return;
  const at = side === "top" ? sp.outer.y : sp.outer.y + sp.outer.h;
  for (const x of spaces) {
    if (x === sp || x.shape !== "box") continue;
    const meets = Math.abs((side === "top" ? x.outer.y + x.outer.h : x.outer.y) - at) <= 1.5;
    if (!meets || x.outer.x >= sp.outer.x + sp.outer.w || sp.outer.x >= x.outer.x + x.outer.w) continue;
    if (side === "top" && x.board) delete x.board;
    else if (side === "bottom" && x.open.top) {
      x.open = { ...x.open, top: false };
      x.outer = { ...x.outer, y: x.outer.y - t, h: x.outer.h + t };
      delete sp.board;
    } else if (side === "top" && x.open.bottom) {
      x.open = { ...x.open, bottom: false };
      x.outer = { ...x.outer, h: x.outer.h + t };
    } else continue;
    x.takes_l = (x.outer.w * x.outer.h * x.outer.d) / 1e6;
    x.panels = boxPanels(x.open, x.outer.w, x.outer.h, x.inside.h, x.inside.d);
  }
}

/**
 * Boxes made shorter come out deeper (and wider), so a board two of them share may no longer reach over
 * both (#1688): it becomes the upper box's bottom, as wide and deep as both need. Their insides stay as they are.
 */
function coverShared(s: AppState, spaces: Space[], t: number) {
  const boxes = spaces.filter((sp) => sp.shape === "box");
  for (const A of boxes) {
    const under = boxes.filter((B) => B !== A && Math.abs(A.outer.y + A.outer.h - B.outer.y) <= 1.5 && A.outer.x < B.outer.x + B.outer.w && B.outer.x < A.outer.x + A.outer.w);
    for (const B of under) {
      const o = A.open.bottom ? B.outer : (A.board ?? A.outer), need = A.open.bottom ? A.outer : B.outer;
      if (A.open.bottom === B.open.top || (o.x <= need.x + 1.5 && o.x + o.w >= need.x + need.w - 1.5 && o.d >= need.d - 1.5)) continue;
      if (A.open.bottom) {
        A.open = { ...A.open, bottom: false };
        A.outer = { ...A.outer, h: A.outer.h + t };
        B.open = { ...B.open, top: true };
        B.outer = { ...B.outer, y: B.outer.y + t, h: B.outer.h - t };
        B.panels = boxPanels(B.open, B.outer.w, B.outer.h, B.inside.h, B.inside.d);
        B.takes_l = (B.outer.w * B.outer.h * B.outer.d) / 1e6;
      }
      const x0 = Math.min(A.board?.x ?? A.outer.x, A.outer.x, B.outer.x), x1 = Math.max(A.board ? A.board.x + A.board.w : 0, A.outer.x + A.outer.w, B.outer.x + B.outer.w);
      A.board = { x: x0, w: x1 - x0, d: Math.max(A.outer.d, B.outer.d) };
      sharedBottom(s, A, B, t);
    }
    if (A.board) A.takes_l = (A.outer.w * A.outer.h * A.outer.d + (A.board.w * A.board.d - A.outer.w * A.outer.d) * t) / 1e6;
  }
}

/** A's boards in the cut list when its bottom (`A.board`) covers the box below it, B, as well: its back stands on that board. */
function sharedBottom(s: AppState, A: Space, B: Space, t: number) {
  const bottom: SpacePanel = { name: `bottom, shared with the ${wayName(s, B.way).toLowerCase()}'s box`, qty: 1, a: Math.max(A.board!.w, A.board!.d), b: Math.min(A.board!.w, A.board!.d) };
  A.panels = boxPanels(A.open, A.outer.w, A.outer.h, A.inside.h, A.inside.d).flatMap((p) =>
    p.name === "back" ? [{ ...p, a: Math.max(A.outer.w, A.outer.h - t), b: Math.min(A.outer.w, A.outer.h - t) }] : p.name === "top and bottom" ? [{ ...p, name: "top", qty: 1 }, bottom] : p.name === "bottom" ? [bottom] : [p],
  );
}

interface Layout {
  spaces: Space[];
  overlaps: CabinetPlan["overlaps"];
  mainNet: number;
  mainGross: number;
  /** Lowest point a space or driver reaches (mm from the outside top). */
  low: number;
  frontNeed: number;
}

/** A box whose board, shared with the box below, runs wall to wall and front to back: it shuts the main space in two (#1231). */
const shutsOff = (sp: Space, Wi: number, Di: number) => sp.shape === "box" && !!sp.board && sp.board.w >= Wi - 1 && sp.board.d >= Di - 1;

type Unseal = "upper" | "lower" | null;

/** Lay out every space for these outside sizes (mm). `unseal`: no board shared by two boxes may shut the main space in two; the upper or the lower box gets its height as a section. */
function layout(s: AppState, ins: WayIn[], main: number, places: Placement[], W: number, H: number, D: number, belowMm: number, spareMm: number, unseal: Unseal): Layout {
  const t = s.volume.wall_mm;
  const Di = D - 2 * t;
  const top = t;
  // The spaces end above the user's sealed space and the spare room (each closed by a divider).
  const bottom = H - t - (belowMm > 0 ? belowMm + t : 0) - (spareMm > 0 ? spareMm + t : 0);
  const spaces: Space[] = [];
  // From a way's cutout down to the next cutout below it (mm).
  const roomBelowOf = (i: number) => {
    const edge = (j: number, side: 1 | -1) => places[j]!.y_cm * 10 + side * ((ins[j]!.view.drivers > 1 ? (places[j]!.spacing_cm * 10) / 2 : 0) + ins[j]!.cut / 2);
    const low = Math.max(edge(i, 1), ...ins[i]!.sharers.map((j) => edge(j, 1)));
    return Math.min(Infinity, ...ins.filter((x) => x.i !== i && !ins[i]!.sharers.includes(x.i) && x.kind !== "left" && edge(x.i, -1) >= low - 0.5).map((x) => edge(x.i, -1) - low));
  };
  const holdsOf = (way: number) => [...ins[way]!.sharers];
  for (const w of ins) {
    if (w.kind !== "boxed" || w.i === main) continue;
    const need = grossFor(w.vb, w.fixed_l, w.brace);
    const forced = w.shape === "shelf" ? "section" : w.shape === "box" ? "box" : null;
    const sp = boxFor(w, need, ins, places, W, top, bottom, Di, t, forced, roomBelowOf(w.i));
    sp.holds = holdsOf(w.i);
    spaces.push(sp);
  }
  // No-box ways: in the box their centre falls in, else the main space.
  const nobox = ins.filter((w) => w.kind === "nobox");
  const extraIn = new Map<number, number>();
  const boxAt = (w: WayIn) => {
    const p = places[w.i]!;
    return spaces.find((sp) => p.x_cm * 10 >= sp.outer.x && p.x_cm * 10 <= sp.outer.x + sp.outer.w && p.y_cm * 10 >= sp.outer.y && p.y_cm * 10 <= sp.outer.y + sp.outer.h);
  };
  for (const w of nobox) {
    const at = boxAt(w);
    const host = at ? at.way : main;
    extraIn.set(host, (extraIn.get(host) ?? 0) + w.disp_l);
    if (at) {
      at.holds.push(w.i);
      at.net_l -= w.disp_l;
    }
  }
  // Boxes grow by what sits in them: once more with the drivers' displacement.
  for (const [k, sp] of spaces.entries()) {
    const add = extraIn.get(sp.way) ?? 0;
    if (add <= 0) continue;
    const w = ins[sp.way]!;
    const need = grossFor(w.vb, w.fixed_l + add, w.brace);
    const forced = w.shape === "shelf" ? "section" : w.shape === "box" ? "box" : null;
    const again = boxFor(w, need, ins, places, W, top, bottom, Di, t, forced, roomBelowOf(w.i));
    again.holds = sp.holds;
    again.net_l -= add;
    spaces[k] = again;
  }
  const overlaps = fitNeighbours(s, spaces, ins, t, Di, W);
  overlaps.push(...clearCutouts(spaces, ins, places, t, Di, W));
  // Moved apart, a box may have left a no-box way's driver behind, or taken one in (#1689): it counts
  // where it is now, and a box it isn't in any more keeps clear of its cutout.
  let left = false;
  for (const w of nobox) {
    const was = spaces.find((sp) => sp.holds.includes(w.i)), now = boxAt(w);
    if (was === now) continue;
    if (was) {
      was.holds = was.holds.filter((i) => i !== w.i);
      was.net_l += w.disp_l;
      left = true;
    }
    if (now) {
      now.holds.push(w.i);
      now.net_l -= w.disp_l;
    }
    for (const [way, by] of [[was?.way ?? main, -w.disp_l], [now?.way ?? main, w.disp_l]] as const) extraIn.set(way, (extraIn.get(way) ?? 0) + by);
  }
  if (left) overlaps.push(...clearCutouts(spaces, ins, places, t, Di, W).filter((o) => !overlaps.some((x) => x.upper === o.upper && x.lower === o.lower)));
  coverShared(s, spaces, t);
  // One of the two boxes on a board that would shut the air off (`unsealed`) is a section, as fitNeighbours makes it when it sees one coming.
  for (const A of unseal ? spaces : []) {
    if (!shutsOff(A, W - 2 * t, Di)) continue;
    const B = spaces.find((sp) => sp !== A && sp.shape === "box" && sp.open.top && Math.abs(A.outer.y + A.outer.h - sp.outer.y) <= 1.5);
    const one = unseal === "lower" && B ? B : A;
    one.open = { ...one.open, left: true, right: true, back: true };
  }
  // A box made full depth and wall to wall for its volume is a section: it is sized as one below.
  for (const sp of spaces) {
    if (sp.shape !== "box" || !(sp.open.left && sp.open.right && sp.open.back)) continue;
    // A box that stood on its board, or under it, keeps that board as its own: the section ends at its divider (#1688).
    for (const side of ["top", "bottom"] as const) partFrom(spaces, sp, side, t, t);
    sp.shape = "section";
    sp.passage = null;
    delete sp.board;
  }
  // A section cuts the cabinet in two: the side away from the main space's driver is its way's (the
  // boxes standing there in it), so it reaches the cabinet's top (above the main driver) or the bottom.
  const mainY = places[main]!.y_cm * 10;
  const mainCuts = [main, ...ins[main]!.sharers].flatMap((j) => cutoutsOf(ins[j]!, places[j]!));
  const mainReach = { y0: Math.min(...mainCuts.map((c) => c.y - c.r)), y1: Math.max(...mainCuts.map((c) => c.y + c.r)) };
  const Wi0 = W - 2 * t;
  // Sections stack from the cabinet's ends (#1190): the one nearest the top first, the next one under
  // its divider, so no section runs through another; the same from the bottom up.
  const driverY = (sp: Space) => sp.centres.reduce((a, c) => a + c.y, 0) / sp.centres.length;
  const isAbove = (sp: Space) => driverY(sp) < mainY;
  const order = spaces
    .map((sp, k) => ({ sp, k }))
    .filter((x) => x.sp.shape === "section")
    .sort((a, b) => (isAbove(a.sp) !== isAbove(b.sp) ? (isAbove(a.sp) ? -1 : 1) : isAbove(a.sp) ? driverY(a.sp) - driverY(b.sp) : driverY(b.sp) - driverY(a.sp)));
  let fromTop = t, fromBottom = bottom;
  const taken = new Set<number>();
  for (const { sp, k } of order) {
    const w = ins[sp.way]!;
    const above = isAbove(sp);
    const top = fromTop, bottom = fromBottom;
    // A dome it held as a box is placed again once the sections are sized.
    for (const j of sp.holds.filter((i) => ins[i]!.kind === "nobox")) {
      extraIn.set(sp.way, (extraIn.get(sp.way) ?? 0) - ins[j]!.disp_l);
      extraIn.set(main, (extraIn.get(main) ?? 0) + ins[j]!.disp_l);
    }
    sp.holds = sp.holds.filter((i) => ins[i]!.kind !== "nobox");
    const others = spaces.filter((x) => x !== sp && x.shape === "box" && !taken.has(x.way));
    const need = sp.gross_l * 1e6;
    const driverTop = sp.reach.y0 - CHAMBER_CLEARANCE;
    const driverLow = sp.reach.y1 + CHAMBER_CLEARANCE;
    // Its divider stays clear of the main space's driver (#1181): past it, that driver would sit in
    // this section's air with no box of its own.
    const hCap = above ? mainReach.y0 - CHAMBER_CLEARANCE - t - top : bottom - t - (mainReach.y1 + CHAMBER_CLEARANCE);
    // The divider's face inside the cabinet for a section h tall.
    const edge = (hh: number) => (above ? top + hh : bottom - hh);
    // The other boxes' heights, merged where they overlap or leave less than a board between them,
    // in the order the divider meets them.
    const runs: [number, number][] = [];
    for (const x of [...others].sort((a, b) => a.outer.y - b.outer.y)) {
      const last = runs[runs.length - 1];
      if (last && x.outer.y < last[1] + t) last[1] = Math.max(last[1], x.outer.y + x.outer.h);
      else runs.push([x.outer.y, x.outer.y + x.outer.h]);
    }
    if (!above) runs.reverse();
    let h = sp.inside.h;
    let within: Space[] = [];
    for (let n = 0; n < 4; n++) {
      within = others.filter((x) => (above ? x.outer.y + x.outer.h <= top + h + 0.5 : x.outer.y >= bottom - h - 0.5));
      // As the volume calculator: bracing is a share of the whole inside, the boxes standing in it taken off after.
      const add = within.reduce((a, x) => a + x.takes_l * 1e6, 0) / Math.max(0.05, 1 - w.brace / 100);
      h = Math.min(Math.max((need + add) / (Wi0 * Di), above ? driverLow - top : bottom - driverTop), Math.max(0, hCap));
      // Boxes the divider would cut through (#1181), as runs of boxes with no room for a divider
      // between them: taken in whole when that stays clear of the main driver, else the section
      // stops short of them.
      for (const [lo, hi] of runs) {
        const e = edge(h);
        const cut = above ? lo < e + t - 0.5 && hi > e + 0.5 : lo < e - 0.5 && hi > e - t + 0.5;
        if (!cut) continue;
        const take = above ? hi - top : bottom - lo;
        h = take <= hCap ? Math.max(h, take) : Math.min(h, above ? lo - t - top : bottom - t - hi);
      }
    }
    h = Math.max(0, Math.min(h, bottom - top - t));
    within = others.filter((x) => (above ? x.outer.y + x.outer.h <= top + h + 0.5 : x.outer.y >= bottom - h - 0.5));
    const oh = h + t;
    const oy = above ? top : bottom - oh;
    // Wall to wall and front to back, whatever it was as a box (#1688).
    const ins2 = { w: Wi0, h: Math.round(h), d: Di };
    const built = (Wi0 * h * Di) / 1e6;
    const net = netOf(built, w.fixed_l + within.reduce((a, x) => a + x.takes_l, 0) + (extraIn.get(sp.way) ?? 0), w.brace);
    spaces[k] = {
      ...sp,
      inside: ins2,
      outer: { x: t, y: Math.round(oy), w: Wi0, h: Math.round(oh), d: Di },
      open: { left: true, right: true, back: true, top: above, bottom: !above },
      takes_l: (Wi0 * oh * Di) / 1e6,
      net_l: net,
      least_l: net > w.vb + 0.05 + 0.005 * w.vb ? Math.round(net * 10) / 10 : null,
      within: within.map((x) => x.way),
      panels: [{ name: "divider", qty: 1, a: Math.max(Wi0, Di), b: Math.min(Wi0, Di) }],
    };
    for (const x of within) taken.add(x.way);
    if (above) fromTop = oy + oh;
    else fromBottom = oy;
  }
  // A way with no box whose cutout ends up in a section (sized after the boxes) opens into that section (#1190).
  for (const w of nobox) {
    if (spaces.some((sp) => sp.holds.includes(w.i))) continue;
    const y = places[w.i]!.y_cm * 10;
    const sec = spaces.find((sp) => sp.shape === "section" && y >= sp.outer.y && y <= sp.outer.y + sp.outer.h);
    if (!sec) continue;
    sec.holds.push(w.i);
    sec.net_l -= w.disp_l;
    extraIn.set(main, (extraIn.get(main) ?? 0) - w.disp_l);
  }
  const inSection = new Set(spaces.flatMap((x) => x.within ?? []));
  const m = ins[main]!;
  const mainHolds = [...holdsOf(main), ...nobox.filter((w) => !spaces.some((sp) => sp.holds.includes(w.i))).map((w) => w.i)];
  const Wi = W - 2 * t;
  // As the volume calculator works it out: bracing a share of the whole inside, the boxes standing in it taken off.
  const gross = (Wi * (bottom - top) * Di) / 1e6;
  const fixed = m.fixed_l + (extraIn.get(main) ?? 0) + spaces.filter((sp) => !inSection.has(sp.way)).reduce((a, sp) => a + sp.takes_l, 0);
  const mainNet = netOf(gross, fixed, m.brace);
  const place = places[main]!;
  const half = m.view.drivers > 1 ? (place.spacing_cm * 10) / 2 : 0;
  const cy = place.y_cm * 10;
  // The air that has to get past a wall-to-wall box is its host's: a section's way when it stands in one (#1181).
  for (const sp of spaces) {
    const cone = Math.round(ins[spaces.find((x) => x.within?.includes(sp.way))?.way ?? main]!.sd);
    if (sp.passage) sp.passage.cone_cm2 = cone;
    // A box that isn't wall to wall but leaves less than the cone's area round it, with air beyond it, is a neck too (#1190).
    else if (sp.shape === "box" && sp.outer.y > top + 0.5 && sp.outer.y + sp.outer.h < bottom - 0.5) {
      const area = Math.round((Wi * Di - sp.outer.w * sp.outer.d) / 100);
      if (area < cone) sp.passage = { area_cm2: Math.max(0, area), cone_cm2: cone };
    }
  }
  spaces.unshift({
    way: main,
    shape: "main",
    auto: m.shape !== "main",
    holds: mainHolds,
    vb_l: m.vb,
    gross_l: gross,
    net_l: mainNet,
    least_l: null,
    inside: { w: Wi, h: bottom - top, d: Di },
    outer: { x: t, y: top, w: Wi, h: bottom - top, d: Di },
    open: { top: true, bottom: true, left: true, right: true, back: true },
    takes_l: 0,
    cutout_mm: m.cut,
    centres: (half ? [cy - half, cy + half] : [cy]).map((y) => ({ x: Math.round(place.x_cm * 10), y: Math.round(y) })),
    reach: mainReach,
    passage: null,
    vents: [],
    panels: [],
  });
  // How far down the front the drivers and boxes reach.
  const low = Math.max(
    // A space down to the bottom moves up with the spare room; the others and every driver stay above it.
    ...spaces.slice(1).filter((sp) => !sp.open.bottom).map((sp) => sp.outer.y + sp.outer.h),
    ...ins.map((w) => {
      const p = places[w.i]!;
      const n = w.view.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
      return p.y_cm * 10 + n + w.cut / 2 + CHAMBER_CLEARANCE;
    }),
  );
  overlaps.push(...clashes(spaces, ins, places, t, overlaps));
  return { spaces, overlaps, mainNet, mainGross: gross, low, frontNeed: low - t };
}

/**
 * Where the main space's air squeezes through less than its cone area at some height, counting everything that
 * stands there (#1867): `passage` is worked out box by box, so two boxes side by side, or the board two boxes share,
 * could leave a neck nothing named. The widest box there gets it as its `neck`, unless a box there has a row already.
 */
function markNecks(spaces: Space[], cone: number, t: number) {
  const main = spaces[0]!;
  const inSection = new Set(spaces.flatMap((sp) => sp.within ?? []));
  const solids = spaces.slice(1).filter((sp) => !inSection.has(sp.way)).flatMap((sp) => {
    const o = sp.outer, low = o.y + o.h;
    const box = { sp, x0: o.x, x1: o.x + o.w, y0: o.y, y1: low, d: o.d };
    return sp.board ? [box, { sp, x0: sp.board.x, x1: sp.board.x + sp.board.w, y0: low - t, y1: low, d: sp.board.d }] : [box];
  });
  const top = main.outer.y, bottom = top + main.outer.h;
  const ys = [...new Set([top, bottom, ...solids.flatMap((q) => [q.y0, q.y1])])].filter((y) => y >= top && y <= bottom).sort((a, b) => a - b);
  const layers = ys.slice(1).map((y1, k) => {
    const y0 = ys[k]!;
    const here = solids.filter((q) => q.y0 < y1 - 0.01 && q.y1 > y0 + 0.01);
    // Every solid starts at the front, so at each place across the deepest one there counts.
    const xs = [...new Set(here.flatMap((q) => [q.x0, q.x1]))].sort((a, b) => a - b);
    const taken = xs.slice(1).reduce((a, x1, n) => a + (x1 - xs[n]!) * Math.max(0, ...here.filter((q) => q.x0 < x1 && q.x1 > xs[n]!).map((q) => q.d)), 0);
    return { y0, y1, here, area: Math.max(0, main.inside.w * main.inside.d - taken) / 100 };
  });
  const y = main.centres[0]!.y;
  const home = layers.findIndex((l) => y >= l.y0 && y <= l.y1);
  const litres = (from: typeof layers) => from.reduce((a, l) => a + (l.area * (l.y1 - l.y0)) / 1e4, 0);
  for (const [k, l] of layers.entries()) {
    // Air worth reaching past it: more than a litre.
    if (k === home || l.area >= cone - 0.5 || litres(k < home ? layers.slice(0, k) : layers.slice(k + 1)) <= 1) continue;
    const boxes = l.here.filter((q) => q.sp.shape === "box");
    // A box there, or one standing right against it (on the shared board), has its row already: one row for one passage.
    if (!boxes.length || solids.some(({ sp, y0, y1 }) => y0 < l.y1 + 1.5 && y1 > l.y0 - 1.5 && sp.passage && sp.passage.area_cm2 < sp.passage.cone_cm2)) continue;
    const { sp } = boxes.reduce((a, q) => ((q.x1 - q.x0) * q.d > (a.x1 - a.x0) * a.d ? q : a));
    const area_cm2 = Math.floor(l.area);
    if (!sp.neck || area_cm2 < sp.neck.area_cm2) sp.neck = { area_cm2, cone_cm2: Math.round(cone) };
  }
}

/**
 * The least x in [lo, hi] where f(x) reaches target. f mostly grows with x but can step down (a box
 * that turns into a section takes the air on its side), so it is scanned in 10 mm steps first.
 */
function bisect(f: (x: number) => number, target: number, lo: number, hi: number): number {
  if (f(lo) >= target) return lo;
  let x = lo;
  while (x < hi && f(Math.min(x + 10, hi)) < target) x += 10;
  if (x >= hi) return hi;
  lo = x;
  hi = Math.min(x + 10, hi);
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2;
    if (f(m) >= target) hi = m;
    else lo = m;
  }
  return hi;
}

/** Which boxed way is the main space: the one Built as says, else the largest need (a tie: the lower way). */
function mainOf(ins: WayIn[]): number {
  const boxed = ins.filter((w) => w.kind === "boxed");
  const chosen = boxed.find((w) => w.shape === "main");
  if (chosen) return chosen.i;
  let best = boxed[0]!;
  for (const w of boxed) if (grossFor(w.vb, w.fixed_l, w.brace) > grossFor(best.vb, best.fixed_l, best.brace) + 1e-9) best = w;
  return best.i;
}

/**
 * The cabinet's main space against its box's Vb (#1120): "short" past max(0.3 L, 1 %) under it
 * (Checks: cabinet_short), "spare" past max(0.5 L, 2 %) over it (Checks: cabinet_spare), else at
 * volume. Build › Ways counts either as a space to check.
 */
export function mainSpaceOff(sp: Pick<Space, "net_l" | "vb_l">): "short" | "spare" | null {
  if (sp.net_l < sp.vb_l - Math.max(0.3, 0.01 * sp.vb_l)) return "short";
  if (sp.net_l > sp.vb_l + Math.max(0.5, 0.02 * sp.vb_l)) return "spare";
  return null;
}

const memo = new WeakMap<AppState, CabinetPlan | null>();
/** Recent plans by what they depend on: a view of any way (a new object each time) finds its project's plan. */
const recent: { key: unknown[]; plan: CabinetPlan | null }[] = [];

function keyOf(s0: AppState): unknown[] {
  const c = canonical(s0);
  const sp = c.speaker;
  const ways = [c, ...(sp?.others ?? [])] as Partial<AppState>[];
  return [sp?.ways, sp?.cabinet, c.settings, ...ways.flatMap((w) => [w.designs, w.volume, w.ts, w.drivers, w.isobaric, w.driverOrigin])];
}

/** The one cabinet's plan, or null when the project isn't one the solver sizes (§3.1). */
export function cabinetPlan(s0: AppState): CabinetPlan | null {
  const hit = memo.get(s0);
  if (hit !== undefined) return hit;
  if (!s0.speaker || s0.speaker.ways.length < 2) {
    memo.set(s0, null);
    return null;
  }
  const key = keyOf(s0);
  const near = recent.find((r) => r.key.length === key.length && r.key.every((x, i) => x === key[i]));
  const out = near ? near.plan : planOf(s0);
  // A section squeezed to nothing between pinned drivers (never the main space, the first one) holds nothing, not less (#1231): Build's readout and Checks say 0 L.
  // Only in the plan that was picked: how far below nothing a try came out counts in picking it.
  if (!near && out) for (const sp of out.spaces.slice(1)) sp.net_l = Math.max(0, sp.net_l);
  if (!near) {
    recent.unshift({ key, plan: out });
    recent.length = Math.min(recent.length, 8);
  }
  memo.set(s0, out);
  return out;
}

/**
 * Way k's volume as built in the one cabinet (Build's readouts, the cut list, Checks): its space's
 * inside, less what the calculator takes off and what stands in it. Null when not covered or the
 * way has no space of its own.
 */
export function spaceVolume(view: AppState, d: DesignState | undefined): VolumeResult | null {
  const plan = cabinetPlan(view);
  if (!plan) return null;
  const k = view.speaker?.viewWay ?? 0;
  const sp = plan.spaces.find((x) => x.way === k);
  if (!sp) return null;
  const t = canonical(view).volume.wall_mm;
  const inp = volumeInputOf(view, d);
  const inSection = new Set(plan.spaces.flatMap((x) => x.within ?? []));
  const standingIn = sp.shape === "main" ? plan.spaces.filter((x) => x !== sp && !inSection.has(x.way)) : plan.spaces.filter((x) => sp.within?.includes(x.way));
  const standing = standingIn.map((x) => ({ label: `${wayName(view, x.way)} ${x.shape === "section" ? "section" : "box"}`, litres: x.takes_l }));
  const held = sp.holds
    .filter((j) => !canonical(view).speaker.ways[j]!.sharesBoxWith)
    .map((j) => {
      const v = viewOf(view, j);
      return { label: `${wayName(view, j)} driver`, litres: Math.max(0, v.volume.driverDisp_l) * v.drivers };
    });
  const shared = sp.holds
    .filter((j) => canonical(view).speaker.ways[j]!.sharesBoxWith)
    .map((j) => {
      const v = viewOf(view, j);
      return { label: `${wayName(view, j)} drivers`, litres: Math.max(0, v.volume.driverDisp_l) * v.drivers };
    });
  return netVolume({
    ...inp,
    shape: { kind: "box", width_cm: (sp.inside.w + 2 * t) / 10, height_cm: (sp.inside.h + 2 * t) / 10, depth_cm: (sp.inside.d + 2 * t) / 10 },
    wall_mm: t,
    chambers: [...standing, ...held, ...shared],
  });
}

function planOf(s0: AppState): CabinetPlan | null {
  if (!isCovered(s0)) return null;
  const s = canonical(s0);
  const ins = wayInputs(s);
  const chosen = ins.find((w) => w.kind === "boxed" && w.shape === "main");
  // Each boxed way tried as the main space: the plan that wastes no air (a section bigger than its
  // box, a box held at its driver's depth), then needs the least of the worked-out side, then the
  // largest box as the main space.
  // A way the user built as a box or a section isn't tried.
  const free = chosen ? [chosen] : ins.filter((w) => w.kind === "boxed" && w.shape === null);
  const tries = (free.length ? free : ins.filter((w) => w.kind === "boxed").slice(0, 1)).map((w) => planAt(s, ins, w.i, null));
  // A space Build can't give its Vb (a section held clear of the main driver, #1181) counts too, more than spare air.
  const short = (p: CabinetPlan) => p.spaces.slice(1).reduce((a, sp) => a + Math.max(0, sp.vb_l - sp.net_l - Math.max(0.3, 0.01 * sp.vb_l)), 0);
  const waste = (p: CabinetPlan) => Math.round((p.spaces.reduce((a, sp) => a + Math.max(0, sp.net_l - sp.vb_l), 0) + 4 * short(p)) * 2) / 2 + Math.max(0, p.frontNeed_mm + 2 * s.volume.wall_mm - p.size.height_cm * 10) / 10 + 20 * p.overlaps.length;
  const side = (p: CabinetPlan) => (p.solved === "height" ? p.size.height_cm : p.size.depth_cm);
  const fallback = mainOf(ins);
  // First the plan with the fewest spaces that can't be built as asked (short of their Vb, overlapping).
  const swallowed = (p: CabinetPlan) => {
    const m = p.spaces[0]!, c = m.centres[0]!;
    return p.spaces.slice(1).some((sp) => c.x > sp.outer.x && c.x < sp.outer.x + sp.outer.w && c.y > sp.outer.y && c.y < sp.outer.y + sp.outer.h);
  };
  // A box whose side board stands in its own driver's cutout: it slid to the cabinet's wall, its port beside the driver (#1231). No overlap says so.
  // A driver the cabinet's own walls cut into doesn't count: it is as wrong in every plan, and Checks has its row.
  const cutThrough = (p: CabinetPlan) => {
    const t = s.volume.wall_mm, main = p.spaces[0]!;
    return p.spaces.slice(1).some((sp) => {
      const x0 = sp.outer.x + (sp.open.left ? 0 : t), x1 = x0 + sp.inside.w, r = sp.cutout_mm / 2;
      return sp.shape === "box" && sp.centres.some((c) => c.x - r >= main.outer.x && c.x + r <= main.outer.x + main.outer.w && (c.x - r < x0 - 1.5 || c.x + r > x1 + 1.5));
    });
  };
  const off = (p: CabinetPlan) => p.overlaps.length + p.spaces.filter((sp) => sp.net_l < sp.vb_l - Math.max(0.3, 0.01 * sp.vb_l)).length + (swallowed(p) ? 10 : 0);
  const unboxed = (p: CabinetPlan) => p.spaces.filter((sp) => sp.noBox).length;
  const better = (best: CabinetPlan, p: CabinetPlan): CabinetPlan => {
    if (off(p) !== off(best)) return off(p) < off(best) ? p : best;
    // Then the one that builds every box inside the user picks as one (#1969): the depth Checks names holds when it is typed.
    if (unboxed(p) !== unboxed(best)) return unboxed(p) < unboxed(best) ? p : best;
    // Then the one whose drivers clear their own boxes, when it makes the cabinet no bigger (a much bigger one would be a poor trade for a few mm).
    // Only against a plan with a box that stops on the one below: those few litres less are what let a cut-through plan win. Anywhere else it would
    // turn cabinets round that people have saved; the cut itself is #2011's.
    if (cutThrough(p) !== cutThrough(best)) {
      const whole = cutThrough(p) ? best : p, cut = whole === p ? best : p;
      if (cut.spaces.some((sp) => sp.stops) && side(whole) <= side(cut) + 1) return whole;
    }
    const a = waste(p), b = waste(best);
    if (a !== b) return a < b ? p : best;
    if (Math.abs(side(p) - side(best)) > 1) return side(p) < side(best) ? p : best;
    return p.spaces[0]!.way === fallback ? p : best;
  };
  const best = tries.reduce(better);
  // A board two boxes share shut its main space in two: worked out again (#1231), either box a section, with each way as the main space again.
  // Only while that is no worse otherwise, and the side worked out stays within 5 cm: opening that air could make a cabinet four times as tall.
  if (!sealed(best)) return best;
  const open = tries.flatMap((p) => (sealed(p) ? (["upper", "lower"] as const).map((one) => planAt(s, ins, p.spaces[0]!.way, one)) : [p]));
  const clear = open.filter((p) => !sealed(p) && off(p) <= off(best) && Math.abs(side(p) - side(best)) <= 5);
  return clear.length ? clear.reduce(better) : best;
}

const sealed = (p: CabinetPlan) => p.spaces.some((sp) => shutsOff(sp, p.spaces[0]!.inside.w, p.spaces[0]!.inside.d));

/** The plan with way `main` as the main space. */
function planAt(s: AppState, ins: WayIn[], main: number, unseal: Unseal): CabinetPlan {
  const v = s.volume;
  const t = v.wall_mm;
  const solved: Solve = s.speaker.cabinet?.solve ?? "depth";
  const belowMm = (s.speaker.cabinet?.below_cm ?? 0) * 10;
  let W = v.width_cm * 10, H = v.height_cm * 10, D = v.depth_cm * 10;
  const sd = ins.map((w) => w.view.ts.sd_cm2 ?? 50);
  const placesFor = (h: number) => placements(s, sd, { width_cm: W / 10, height_cm: h / 10 });
  let places = placesFor(H);
  const m = ins[main]!;
  const target = m.vb;
  // The least depth: the deepest driver (each in its own space), and the main space's straight port.
  const floors = ins.filter((w) => w.kind !== "left").map((w) => ({ mm: w.floor + 2 * t, why: w.floorWhy }));
  // Every straight port must fit its own space (a section, or the main space, runs the whole depth).
  for (const w of ins) if (w.kind === "boxed" && w.portFloor) floors.push({ mm: w.portFloor + 2 * t, why: `the ${wayName(s, w.i).toLowerCase()}'s port` });
  let floor: CabinetPlan["floor"] = floors.reduce((a, b) => (b.mm > a.mm ? b : a), { mm: 2 * t + 10, why: "the walls" });
  const least = floor.mm;
  const run = (d: number, h: number, spare = 0) => layout(s, ins, main, h === H ? places : placesFor(h), W, h, d, belowMm, spare, unseal);
  // The ways the user builds as a box inside, that came out as a section across the cabinet (#1969).
  const notBoxes = (l: Layout) => l.spaces.filter((sp) => sp.shape === "section" && ins[sp.way]!.shape === "box");
  // The least depth from d on where each of them has a back of its own, with no box in another's way for it.
  const boxDepth = (d: number, h: number, l: Layout): number | null => {
    const ok = (x: number) => {
      const at = run(x, h);
      return notBoxes(at).length === 0 && at.overlaps.length <= l.overlaps.length;
    };
    let hi = d;
    while (!ok(hi)) if ((hi += 10) > MAX_MM) return null;
    let x = hi;
    while (x - 1 > d && ok(x - 1)) x--;
    return x;
  };
  let lay: Layout;
  let spare = 0;
  if (solved === "depth") {
    // Boxes must fit too: the deepest box (not a section) + a board.
    // Deep enough for the main space, and for every section (its volume grows with the depth, #1190).
    const short = (lay: Layout) => Math.min(lay.mainNet - target, ...lay.spaces.filter((sp) => sp.shape === "section").map((sp) => sp.net_l - sp.vb_l));
    const reach = short(run(MAX_MM, H)) >= 0;
    const net = (d: number) => (reach ? short(run(d, H)) : run(d, H).mainNet - target);
    D = Math.ceil(bisect(net, 0, least, MAX_MM));
    lay = run(D, H);
    // A box inside is kept as one (#1969): the cabinet as deep as that needs, not a section without a word.
    const asked = notBoxes(lay)[0];
    const deeper = asked ? boxDepth(D, H, lay) : null;
    if (deeper !== null) {
      D = deeper;
      lay = run(D, H);
    }
    const boxFloor = Math.max(0, ...lay.spaces.filter((sp) => sp.shape === "box" && !sp.open.back).map((sp) => sp.outer.d + 2 * t));
    if (boxFloor > D) {
      floor = { mm: boxFloor, why: `the ${wayName(s, lay.spaces.find((sp) => sp.outer.d + 2 * t === boxFloor)?.way ?? 0).toLowerCase()}'s box` };
      D = boxFloor;
      lay = run(D, H);
    } else if (asked && deeper !== null) {
      floor = { mm: D, why: `the ${wayName(s, asked.way).toLowerCase()}'s box` };
    } else if (D > least + 0.5) {
      // Held deeper than the main space needs by a section's volume (#1190).
      const sec = reach && lay.mainNet - target > Math.max(0.3, 0.01 * target) ? lay.spaces.filter((sp) => sp.shape === "section").sort((x, y) => x.net_l - x.vb_l - (y.net_l - y.vb_l))[0] : undefined;
      floor = sec ? { mm: D, why: `the ${wayName(s, sec.way).toLowerCase()}'s section` } : null;
    }
  } else if (solved === "height") {
    const net = (h: number) => run(D, h).mainNet;
    const needAt = () => (run(D, H).frontNeed || 0) + 2 * t + belowMm;
    let front = needAt();
    const solveH = () => {
      H = Math.ceil(bisect(net, target, Math.max(front, 2 * t + 10), MAX_MM));
      places = placesFor(H);
    };
    solveH();
    // What the drivers need was read at the cabinet's old height: at the new one it can be less (#1231), and the
    // cabinet shrank again at the next edit. Down until it stays.
    for (let n = 0; n < 8 && H <= Math.ceil(front) + 0.5; n++) {
      const now = needAt();
      if (now > front - 0.5) break;
      front = now;
      solveH();
    }
    lay = run(D, H);
    floor = H <= Math.ceil(front) + 0.5 ? { mm: Math.ceil(front), why: "the drivers on the front" } : null;
  } else {
    lay = run(D, H);
    floor = null;
  }
  // Room nobody needs: closed off at the bottom, below the lowest space (never above a driver or box).
  if (lay.mainNet > target + 0.05) {
    const Wi = W - 2 * t, Di = D - 2 * t;
    const excess = ((lay.mainNet - target) / (1 - m.brace / 100)) * 1e6;
    const room = H - t - (belowMm > 0 ? belowMm + t : 0) - lay.low;
    spare = Math.max(0, Math.min(excess / (Wi * Di) - t, room - t));
    spare = Math.floor(spare);
    // A box inside the user picks stays one (#1969): the divider at a height that leaves it a back of its own (found by halving, so not always the highest).
    const boxes = notBoxes(lay).length;
    const keeps = (mm: number) => notBoxes(run(D, H, mm)).length <= boxes;
    if (spare >= 5 && !keeps(spare)) {
      let hi = spare;
      spare = 0;
      while (hi - spare > 1) {
        const mid = Math.floor((spare + hi) / 2);
        if (keeps(mid)) spare = mid;
        else hi = mid;
      }
    }
    if (spare >= 5) lay = run(D, H, spare);
    else spare = 0;
  }
  const mainSpace = lay.spaces[0]!;
  // Still more than the main space's box with nothing named: the boxes inside it change shape with the size (a box turns into a section), so no smaller size gives it.
  // More than a millimetre of the worked-out side holds (half as much again) is such a jump too (#1246: 1.5 L over 125.7 L, where a millimetre is 0.5 L).
  const perMm = ((W - 2 * t) * (solved === "depth" ? H - 2 * t : D - 2 * t)) / 1e6;
  const over = mainSpace.net_l - target;
  // Less than that over is a jump too when a millimetre less leaves the main space far short (#1889: 36.9 L at 364 mm, 50.6 at 365).
  const jump = () => (solved === "depth" ? run(D - 1, H) : run(D, H - 1)).mainNet < target - 1.5 * perMm;
  if (solved !== "none" && !floor && (over > Math.max(0.5, 0.02 * target) || over > Math.max(0.3, 1.5 * perMm) || (over > 0.3 && jump()))) floor = { mm: solved === "depth" ? D : H, why: "the boxes inside it" };
  for (const sp of notBoxes(lay)) sp.noBox = { depth_mm: solved === "depth" ? null : boxDepth(Math.ceil(D), H, lay) };
  markNecks(lay.spaces, m.sd, t);
  const finalPlaces = solved === "height" ? placesFor(H) : places;
  for (const sp of lay.spaces) if (sp.way !== 0) sp.vents = ventsOf(s, sp, t, { spaces: lay.spaces, places: finalPlaces });
  return {
    size: { width_cm: W / 10, height_cm: Math.round(H) / 10, depth_cm: Math.round(D) / 10 },
    solved,
    floor: solved === "none" ? null : floor,
    spare_cm: spare / 10,
    below_cm: belowMm / 10,
    frontNeed_mm: Math.round(lay.frontNeed),
    spaces: [mainSpace, ...lay.spaces.slice(1).sort((a, b) => a.outer.y - b.outer.y)],
    left: ins.filter((w) => w.kind === "left").map((w) => w.i),
    sharing: ins.filter((w) => w.kind === "nobox" && !["tweeter", "supertweeter"].includes(s.speaker.ways[w.i]!.role)).map((w) => w.i),
    places: solved === "height" ? placesFor(H) : places,
    overlaps: lay.overlaps,
  };
}

/**
 * Write the worked-out side into the cabinet. Returns s itself when nothing changes (so undo and
 * memos see no edit).
 */
export function fitCabinet(s: AppState): AppState {
  const plan = cabinetPlan(s);
  if (!plan || plan.solved === "none") return s;
  const v = s.volume;
  if (plan.solved === "depth" && Math.abs(plan.size.depth_cm - v.depth_cm) < 0.05) return s;
  if (plan.solved === "height" && Math.abs(plan.size.height_cm - v.height_cm) < 0.05) return s;
  return { ...s, volume: { ...v, depth_cm: plan.size.depth_cm, height_cm: plan.size.height_cm } };
}

/** The space way i is in: its own, or the one its driver opens into. */
export function spaceOfWay(plan: CabinetPlan, i: number): Space | null {
  return plan.spaces.find((sp) => sp.way === i) ?? plan.spaces.find((sp) => sp.holds.includes(i)) ?? null;
}

/**
 * A space's port or passive radiators: on the front in the space's span below its driver(s), else
 * on the back where the space reaches it, in a row (#775 order: front, then back). Only the walls
 * of its own space (D5), so a box inside that can't hold them on its front has them there, tight.
 */
export function ventsOf(s: AppState, sp: Space, t: number, around?: Pick<CabinetPlan, "spaces" | "places">): SpaceVent[] {
  const x = canonical(s).speaker.ways[sp.way]!;
  const view = viewOf(s, sp.way);
  const d = speakerDesign(view, x.inSpeaker);
  if (!d) return [];
  const items: Omit<SpaceVent, "on" | "x" | "y" | "tight">[] = [];
  if (d.kind === "vented") {
    for (let n = 0; n < d.count; n++) items.push(d.shape === "slot" ? { kind: "port", diameter: d.slotHeight_cm * 10, slot: { width: d.slotWidth_cm * 10, height: d.slotHeight_cm * 10 } } : { kind: "port", diameter: portHole(d, view) });
  } else if (d.kind === "pr") {
    // Each group's own cutout, as the cut list cuts them (#999).
    for (const [g, group] of prGroupsOf(d).entries()) for (let n = 0; n < group.count; n++) items.push({ kind: "pr", diameter: prCutoutOf(view.volume, g, group) });
  }
  if (!items.length) return [];
  const across = (h: (typeof items)[number]) => (h.slot ? h.slot.width : h.diameter);
  const up = (h: (typeof items)[number]) => (h.slot ? h.slot.height : h.diameter);
  const row = items.reduce((a, h) => a + across(h) + HOLE_MARGIN, HOLE_MARGIN);
  const tall = Math.max(...items.map(up));
  const ix = sp.shape === "main" ? sp.outer.x : sp.outer.x + (sp.open.left ? 0 : t);
  const iw = sp.inside.w;
  const iy = sp.shape === "main" ? sp.outer.y : sp.outer.y + (sp.open.top ? 0 : t);
  const ih = sp.inside.h;
  const low = Math.max(...sp.centres.map((c) => c.y)) + sp.cutout_mm / 2 + HOLE_MARGIN;
  const top = Math.max(low, iy + HOLE_MARGIN), bottom = iy + ih - HOLE_MARGIN;
  // A space in a cabinet of several ways cuts its holes in the front or the back (#1065: Build's
  // Wall offers only those there); an older side, top or bottom asks for the back, if it reaches it.
  const at = d.kind === "vented" || d.kind === "pr" ? (d.vent?.wall ?? "front") : "front";
  const wantBack = at === "back" || at === "sides" || at === "left" || at === "right" || at === "top";
  const canBack = sp.shape === "main" || sp.open.back;
  const W = canonical(s).volume.width_cm * 10;
  const place = (on: "front" | "back", y: number, tight: boolean): SpaceVent[] => {
    // A typed centre (#1065) moves the row there (the back's typed from behind, D15).
    const want = frontRowAt(d, 0, W);
    const rowAt = want && ((on === "back") === (at === "back")) ? want : undefined;
    let cx = (rowAt?.x ?? ix + iw / 2) - (row - 2 * HOLE_MARGIN) / 2;
    const yy = rowAt?.y ?? y;
    return items.map((h) => {
      const v = { ...h, on, x: Math.round(cx + across(h) / 2), y: Math.round(yy), tight };
      cx += across(h) + HOLE_MARGIN;
      return v;
    });
  };
  const frontFits = bottom - top >= tall && row <= iw;
  if (around && !frontRowAt(d, 0, W)) {
    // In its own space, clear of every other space and every cutout (#1190): the nearest free place
    // to where the row would go, on the wall asked for, else the other one.
    const inner = row - 2 * HOLE_MARGIN;
    const holes = around.places.flatMap((p, i) => {
      const v = viewOf(s, i);
      const r = wayCutoutMm(v.speaker.ways[i]?.role, v.volume.driverCutout_mm, v.ts.sd_cm2 ?? 50) / 2 + HOLE_MARGIN;
      const n = v.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
      return (n ? [-n, n] : [0]).map((dy) => ({ x: p.x_cm * 10, y: p.y_cm * 10 + dy, r }));
    });
    // How far back from the front a straight port on the back leaves free, the room behind its end kept
    // (#1717, #1690): a box or a motor deeper than that is in its way. A tube's length counts from the
    // cabinet's outside, a slot's from the back's inner face. A bent port's legs are placed apart.
    const depth = around.spaces.find((x) => x.shape === "main")?.inside.d;
    const clearTo = d.kind === "vented" && !d.bend && depth !== undefined ? depth + (d.shape === "slot" ? 0 : t) - d.length_cm * 10 - portEnd((d.shape === "slot" ? d.slotHeight_cm : d.diameter_cm) * 10) : Infinity;
    // A slot's own wall, above or below its opening.
    const board = d.kind === "vented" && d.shape === "slot" ? t : 0;
    const inWay = [sp.way, ...sp.holds];
    const motors = around.places.flatMap((p, i) => {
      if (!inWay.includes(i)) return [];
      const v = viewOf(s, i);
      const r = motorPast(v, clearTo, t);
      const n = v.drivers > 1 ? (p.spacing_cm * 10) / 2 : 0;
      return r > 0 ? (n ? [-n, n] : [0]).map((dy) => ({ x: p.x_cm * 10, y: p.y_cm * 10 + dy, r: r + HOLE_MARGIN })) : [];
    });
    const rects = (on: "front" | "back", wallOnly: boolean) =>
      around.spaces
        .filter((x) => x !== sp && x.way !== sp.way && x.shape !== "main" && !x.within?.includes(sp.way) && (on === "front" || x.shape === "section" || x.open.back || (!wallOnly && x.outer.d > clearTo)))
        .map((x) => ({ x0: x.outer.x - HOLE_MARGIN, x1: x.outer.x + x.outer.w + HOLE_MARGIN, y0: x.outer.y - HOLE_MARGIN, y1: x.outer.y + x.outer.h + HOLE_MARGIN }));
    // `wallOnly`: the hole alone, whatever stands in the tube's way (for a row Checks says has no room).
    const free = (on: "front" | "back", x0: number, yc: number, wallOnly: boolean) => {
      const y0 = yc - tall / 2, y1 = yc + tall / 2, x1 = x0 + inner;
      if (x0 < ix + HOLE_MARGIN - 0.5 || x1 > ix + iw - HOLE_MARGIN + 0.5 || y0 < iy + HOLE_MARGIN - 0.5 || y1 > iy + ih - HOLE_MARGIN + 0.5) return false;
      const b = on === "back" && !wallOnly ? board : 0;
      if (rects(on, wallOnly).some((q) => x0 < q.x1 && x1 > q.x0 && y0 - b < q.y1 && y1 + b > q.y0)) return false;
      return !(on === "front" ? holes : wallOnly ? [] : motors).some((h) => Math.hypot(Math.max(x0 - h.x, 0, h.x - x1), Math.max(y0 - b - h.y, 0, h.y - y1 - b)) < h.r);
    };
    const find = (on: "front" | "back", want: number, wallOnly = false): SpaceVent[] | null => {
      const xc = ix + iw / 2 - inner / 2;
      for (let dy = 0; dy <= ih; dy += 10) {
        for (const yc of dy ? [want + dy, want - dy] : [want]) {
          for (let dx = 0; dx <= iw / 2; dx += 10) {
            for (const x0 of dx ? [xc - dx, xc + dx] : [xc]) {
              if (!free(on, x0, yc, wallOnly)) continue;
              let cx = x0;
              return items.map((h) => {
                const v = { ...h, on, x: Math.round(cx + across(h) / 2), y: Math.round(yc), tight: wallOnly };
                cx += across(h) + HOLE_MARGIN;
                return v;
              });
            }
          }
        }
      }
      return null;
    };
    const wantFront = frontFits ? (top + bottom) / 2 : Math.min(bottom, top + tall / 2);
    const order: ("front" | "back")[] = wantBack && canBack ? ["back", "front"] : canBack ? ["front", "back"] : ["front"];
    for (const on of order) {
      const hit = find(on, on === "front" ? wantFront : iy + ih / 2);
      if (hit) return hit;
    }
    // No free place for the tube: the hole stays where the back has room for it, and Checks says so.
    const onBack = canBack ? find("back", iy + ih / 2, true) : null;
    return onBack ?? place("front", wantFront, true);
  }
  if (frontFits && !(wantBack && canBack)) return place("front", (top + bottom) / 2, false);
  if (canBack && row <= iw) return place("back", iy + ih / 2, false);
  return place("front", frontFits ? (top + bottom) / 2 : Math.min(bottom, top + tall / 2), true);
}

/** For telemetry (#1052 metric): every boxed way built at its Vb, some not, or not a one-cabinet speaker. */
export function cabinetBuilt(s: AppState): "all" | "part" | "none" {
  const plan = cabinetPlan(s);
  if (!plan) return "none";
  const off = plan.left.length > 0 || plan.spaces.some((sp) => sp.least_l !== null || Math.abs(sp.net_l - sp.vb_l) > Math.max(0.5, 0.02 * sp.vb_l));
  return off ? "part" : "all";
}
