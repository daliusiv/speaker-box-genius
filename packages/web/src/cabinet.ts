/** One cabinet: turning a way's chamber on or off, keeping the host box's net volume. */
import { netVolume, ventedFb } from "@sbg/engine";
import { legacyChambersOf, lowestOnFront_cm } from "./chamber.ts";
import { frontMinimum, placements, stackHeight } from "./placement.ts";
import { cabinetPlan, fitCabinet, mainSpaceOff } from "./sections.ts";
import { retuned } from "./chartEdit.ts";
import { heldTogether } from "./driverFrames.ts";
import { roundVb_l } from "./presets.ts";
import { airOf, dimensionsFor, linkCabinet, endCorrectionOf, linkedDesign, MIN_BUILT_VB_L, portOf, vbOf, volumeFor, volumeInputOf } from "./sim.ts";
import { canonical, chamberProblem, removeWay, setBelow, setWayXo, speakerDesign, viewOf, wayCount, type ChamberShape, type WayXo } from "./speaker.ts";
import type { AppState } from "./state.ts";

/**
 * Build way i as a chamber in way `host`'s box (null: its own box again), with this shape (null:
 * picked for the design). The host's outside grows or shrinks, in proportion, so its net volume, and
 * so the box its driver is simulated in, stays as it was. Returns a reason when it can't be done.
 */
export function setChamber(s0: AppState, i: number, host: number | null, shape: ChamberShape | null = null): AppState | string {
  const s = canonical(s0);
  const ways = s.speaker.ways;
  if (!ways?.[i]) return s;
  const was = ways[i]!.chamberIn ? ways.findIndex((w) => w.id === ways[i]!.chamberIn) : -1;
  if (host !== null) {
    const why = chamberProblem(s, i, host);
    if (why) return why;
  }
  // The box that gains or loses the chamber: the new host, or the one it leaves.
  const h = host ?? was;
  const before = h >= 0 ? viewOf(s, h) : null;
  const keep = before ? volumeFor(before, linkedDesign(before)).net_l : 0;
  const next = setWayXo(s, i, { chamberIn: host === null ? null : ways[host]!.id, chamberShape: host === null ? null : shape });
  if (h < 0 || !before || before.volume.shape !== "box" || !(keep > 0)) return next;
  const view = viewOf(next, h);
  const sized = dimensionsFor(view, linkedDesign(view), keep);
  return sized ? canonical({ ...view, volume: sized }) : next;
}

/** Set the Vb of way i's box in the speaker (a shelf chamber sized by the cabinet, not the mid). */
export function setSpeakerVb(s0: AppState, i: number, vb_l: number): AppState {
  const s = canonical(s0);
  const view = viewOf(s, i);
  const d = speakerDesign(view, s.speaker.ways[i]?.inSpeaker);
  if (!d || !("vb_l" in d)) return s;
  return canonical({ ...view, designs: view.designs.map((x) => (x.id === d.id ? { ...x, vb_l: roundVb_l(vb_l) } : x)) });
}

/**
 * What the extra room is when a multi-way cabinet grows: a sealed space below the woofer's box
 * (closed by a divider), a shallower cabinet, or a bigger woofer box (its port lengthened to keep
 * the tuning). The same choices, the other way round, when it shrinks.
 */
export type ExtraSpace = "below" | "thin" | "bigger";

type Size = Partial<Pick<AppState["volume"], "width_cm" | "height_cm" | "depth_cm" | "wall_mm">>;

/**
 * The most sealed space below the woofer's box (cm) a box cabinet can have: the divider below every
 * driver (and box chamber) on the front, and the woofer's box at least a little taller than its walls.
 */
export function maxBelowOf(s: AppState): number {
  const v = s.volume;
  const t = v.wall_mm / 10;
  const byHeight = v.height_cm - 4 * t - 1;
  // Divider top at height − below − 2 t; it must be at or below the drivers' lowest edge.
  const byDrivers = v.height_cm - 2 * t - lowestOnFront_cm(s);
  return Math.max(0, Math.min(byHeight, byDrivers));
}

/** Bisection for the x in [lo, hi] where f(x) = target (f monotonic). */
function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  const up = f(hi) > f(lo);
  for (let k = 0; k < 60; k++) {
    const m = (lo + hi) / 2;
    if (f(m) > target === up) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}

/**
 * Change the cabinet's outside size (a multi-way speaker's lowest way, Box shape), keeping the
 * woofer's box as `mode` says. `note` says what happened, for a toast; null when nothing needed
 * saying. A one-way project, or another shape, just takes the size.
 */
export function resizeCabinet(s0: AppState, size: Size, mode: ExtraSpace): { state: AppState; note: string | null } {
  const s = canonical(s0);
  const host = viewOf(s, 0);
  const d = linkedDesign(host);
  const take = (st: AppState, v: AppState["volume"]): AppState => ({ ...st, volume: v });
  const next = { ...s.volume, ...size };
  if (wayCount(s) < 2 || s.volume.shape !== "box" || !d) return { state: take(s, next), note: null };
  const keep = volumeFor(host, d).net_l;
  const netWith = (st: AppState) => volumeFor(st, d).net_l;
  const t = next.wall_mm / 10;
  // No woofer box to keep (the cabinet was too small for any): just take the size.
  if (!(keep > 0.1)) return { state: setBelow(take(s, next), 0), note: null };
  if (mode === "below") {
    const open = setBelow(take(s, next), 0);
    if (netWith(open) <= keep + 0.05) {
      return { state: open, note: netWith(open) < keep - 0.1 ? `The cabinet is too small for the woofer's ${keep.toFixed(1)} L: its box is ${netWith(open).toFixed(1)} L.` : null };
    }
    // The divider stays below the drivers: they are on the woofer's box, not the sealed space.
    const maxBelow = maxBelowOf(take(s, next));
    const below = solve((b) => netWith(setBelow(take(s, next), b)), keep, 0, maxBelow);
    const b = Math.min(Math.round(below * 10) / 10, Math.floor(maxBelow * 10) / 10);
    const state = setBelow(take(s, next), b);
    if (netWith(state) > keep + 0.1) {
      return { state, note: `The divider can't go above the drivers: the woofer's box is ${netWith(state).toFixed(1)} L, with a sealed space of ${b.toFixed(1)} cm below.` };
    }
    return { state, note: `The woofer keeps its ${keep.toFixed(1)} L: a divider closes its box, with a sealed space of ${b.toFixed(1)} cm below.` };
  }
  if (mode === "thin") {
    const base = setBelow(take(s, next), 0);
    const depth = solve((dp) => netWith(take(base, { ...next, depth_cm: dp })), keep, 2 * t + 1, 500);
    const v = { ...next, depth_cm: Math.round(depth * 10) / 10 };
    return { state: take(base, v), note: `Depth ${s.volume.depth_cm} → ${v.depth_cm} cm keeps the woofer's ${keep.toFixed(1)} L.` };
  }
  // Bigger (or smaller) woofer box: the whole cabinet, the port re-cut to keep the tuning.
  const grown = setBelow(take(s, next), 0);
  const vb = netWith(grown);
  if (d.kind !== "vented") return { state: grown, note: `The woofer's box is now ${vb.toFixed(1)} L.` };
  const fb = ventedFb(vbOf(host, d), portOf(d), d.count, endCorrectionOf(host), airOf(host));
  const r = retuned(grown, d, fb);
  if (!r) return { state: grown, note: `The woofer's box is now ${vb.toFixed(1)} L; its port can't reach ${fb.toFixed(1)} Hz.` };
  return {
    state: { ...grown, designs: grown.designs.map((x) => (x.id === d.id ? r : x)) },
    note: `The woofer's box is now ${vb.toFixed(1)} L; its port is ${r.kind === "vented" ? r.length_cm : "?"} cm to keep ${fb.toFixed(1)} Hz.`,
  };
}

/** A cabinet resize as Build last made it: the project before, the size asked for, the project after. */
export type LastResize = { before: AppState; patch: Size; after: AppState };

/**
 * A new "When the size changes" choice, applied at once: it redoes the last resize with the new
 * choice while the project is still what that resize made (so the choices can be flipped and
 * compared), else re-fits the cabinet as it is now.
 */
export function changeExtraMode(current: AppState, last: LastResize | null, mode: ExtraSpace): { state: AppState; note: string | null; last: LastResize } {
  const redo = last !== null && last.after === current;
  const before = redo ? last.before : current;
  const patch = redo ? last.patch : {};
  const r = resizeCabinet(before, patch, mode);
  return { ...r, last: { before, patch, after: r.state } };
}

/**
 * The cabinet a box is built in: the cabinet itself when it's linked to the box, or, for the
 * woofer's box in the speaker that Build hasn't sized yet, the cabinet Build will size for it
 * (same rule as Build's own link: the cabinet's proportions, sized for the box's volume). Null
 * for a box the cabinet isn't for: its checks fall back to a cube.
 */
export function cabinetFor(state: AppState, id: string, inSpeaker: string | null | undefined): AppState["volume"] | null {
  const v = state.volume;
  if (v.link === id) return v;
  if (inSpeaker === undefined) return null;
  const d = speakerDesign(state, inSpeaker);
  if (!d || d.id !== id || d.kind === "line" || d.kind === "ib" || d.kind === "ob") return null;
  return dimensionsFor(state, d, d.vb_l, "keep");
}

/**
 * The cabinet Build would size for a box that is only being compared (not the one in the speaker),
 * were it picked: the same rule as cabinetFor, for that box's own volume, port and PRs. Derived,
 * never stored. So a compared box's port is checked (and folded) in a real cabinet, not a cube:
 * the cube said "too long to fit" of a slot that folds (#910).
 */
export function cabinetIfPicked(state: AppState, id: string): AppState["volume"] | null {
  const d = state.designs.find((x) => x.id === id);
  if (!d || !("vb_l" in d) || d.kind === "line" || d.kind === "ib" || d.kind === "ob") return null;
  return dimensionsFor(state, d, d.vb_l, "keep");
}

/**
 * A multi-way project from before the one-cabinet solver (no `speaker.cabinet.solve`), or a project
 * that just got its second way: join every way to the one cabinet (#1052, D3, D7). The lowest way's
 * Vb becomes the volume it was simulated in (its built volume), so its charts don't move; each
 * way's driver keeps the place the old layout drew it at; `chamberIn` goes. Returns s itself when
 * there's nothing to do.
 */
export function joinCabinet(s0: AppState): AppState {
  const s = canonical(s0);
  const ways = s.speaker?.ways;
  if (!ways || ways.length < 2 || s.speaker.cabinet?.solve || s.volume.shape !== "box") return s0;
  const d0 = speakerDesign(s, ways[0]!.inSpeaker);
  if (!d0 || !(d0.kind === "sealed" || d0.kind === "vented" || d0.kind === "pr")) return s0;
  // What way 0 was simulated in: the cabinet less the chambers (the linked calculator), else its Vb.
  const built = s.volume.link === d0.id ? Math.max(MIN_BUILT_VB_L, netVolume({ ...volumeInputOf(s, d0), chambers: legacyChambersOf(s).filter((c) => c.host === 0 && c.takes_l > 0).map((c) => ({ label: "", litres: c.takes_l })) }).net_l) : d0.vb_l;
  // The places the old layout drew (its default stack knew the chambers): pinned.
  const views = ways.map((_, i) => viewOf(s, i));
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  const places = placements(s, sd, { width_cm: s.volume.width_cm, height_cm: s.volume.height_cm });
  // Only an old layout that knew chambers (`chamberIn`) drew a stack the new one wouldn't: pin that.
  // Otherwise the default stack is the same, and pinning it would freeze a project that just got its
  // second way at that moment's places: a tweeter added next went below them, and the drivers kept
  // their x when the width changed (#1081).
  const keep = ways.some((w) => w.chamberIn);
  const pinned = ways.map((w, i) =>
    keep
      ? {
          ...w,
          chamberIn: null,
          x_cm: w.x_cm ?? Math.round(places[i]!.x_cm * 10) / 10,
          y_cm: w.y_cm ?? Math.round(places[i]!.y_cm * 10) / 10,
          ...(views[i]!.drivers > 1 ? { spacing_cm: w.spacing_cm ?? Math.round(places[i]!.spacing_cm * 10) / 10 } : {}),
        }
      : { ...w, chamberIn: null },
  );
  // Only an old layout with chambers simulated way 0 in less than its cabinet. Without them the
  // built volume is the cabinet's whole net: a short link that had lost `solve` came back joined
  // again on every load, and way 0 grew by the other ways' boxes each time (#1248).
  const vb = keep ? Math.round(built * 10) / 10 : d0.vb_l;
  const designs = Math.abs(vb - d0.vb_l) > 0.05 ? s.designs.map((x) => (x.id === d0.id && "vb_l" in x ? { ...x, vb_l: vb } : x)) : s.designs;
  const cabinet = { ...(s.speaker.cabinet ?? {}), solve: "depth" as const };
  return { ...s, designs, speaker: { ...s.speaker, ways: pinned, cabinet } };
}

/** What a way is built as in the one cabinet: worked out by the solver, or the user's pick. */
export type BuiltAs = "auto" | "main" | "section" | "box";

/** Set way i's Built as; the main space is one way only (another way's "main" goes back to worked out). */
export function setBuiltAs(s0: AppState, i: number, as: BuiltAs): AppState {
  const s = canonical(s0);
  const ways = s.speaker?.ways;
  if (!ways?.[i]) return s;
  const shape: WayXo["chamberShape"] = as === "auto" ? null : as === "section" ? "shelf" : as;
  const next = ways.map((w, j) => (j === i ? { ...w, chamberShape: shape } : as === "main" && w.chamberShape === "main" ? { ...w, chamberShape: null } : w));
  return { ...s, speaker: { ...s.speaker, ways: next } };
}

/**
 * Add a way's step (#1132, A): a front too small for the drivers now on it (`frontMinimum`, and the
 * height the drivers and their boxes need, as Checks' "don't fit the front") grows to carry them,
 * the height (and the width, if a driver is wider than the front); the depth is worked out as usual.
 * A front that already carries them, a cabinet whose height is worked out, or one with every side
 * typed is left as it is. A main space left bigger than its box grows the height until it isn't (#1301).
 * Add a way, removing the lowest one and a change that raises the number of drivers (Driver › Number of drivers, #1974, and
 * Wiring › Loading from Isobaric to Normal) call this: projects opened from before aren't resized.
 * Returns s itself when nothing grows.
 */
export function fitFrontForWays(s0: AppState): AppState {
  let s = fitCabinet(linkCabinet(joinCabinet(s0)));
  if (wayCount(s) < 2 || s.volume.shape !== "box" || canonical(s).speaker.cabinet?.solve !== "depth") return s0;
  let grew = false;
  // The boxes on the front take more height once the depth shrinks: a few rounds settle it.
  for (let round = 0; round < 6; round++) {
    const min = frontMinimum(s);
    const plan = cabinetPlan(s);
    if (!min || !plan) break;
    const t = s.volume.wall_mm;
    const need = Math.ceil(Math.max(plan.frontNeed_mm + 2 * t, Math.round(stackHeight(s) * 10)) + (plan.below_cm > 0 ? plan.below_cm * 10 + t : 0)) / 10;
    const height = Math.max(s.volume.height_cm, min.height_cm, need);
    const width = Math.max(s.volume.width_cm, min.width_cm);
    if (height - s.volume.height_cm < 0.05 && width - s.volume.width_cm < 0.05) break;
    s = fitCabinet({ ...s, volume: { ...s.volume, height_cm: height, width_cm: width } });
    grew = true;
  }
  // Every box at its volume (#1301 item 1): a main space left bigger than its box (the depth held by
  // a section that can't reach past the main driver) gets a taller cabinet, 1 cm at a time, up to
  // half as tall again; the depth is worked out again each time.
  const off = (x: AppState) => {
    const plan = cabinetPlan(x);
    return plan ? mainSpaceOff(plan.spaces[0]!) : null;
  };
  if (off(s) === "spare") {
    for (let h = Math.ceil(s.volume.height_cm) + 1; h <= s.volume.height_cm * 1.5; h++) {
      const taller = fitCabinet({ ...s, volume: { ...s.volume, height_cm: h } });
      if (off(taller) === null) {
        s = taller;
        grew = true;
        break;
      }
    }
  }
  return grew ? s : s0;
}

/**
 * Add a way (#1311, A): the least way i's box can be built at in the cabinet, when that is more than
 * the size its driver was given (its space has to be deep enough behind the driver), else null. A
 * section the user picked is left alone: it can come out bigger than its box by choice.
 */
export function leastForNewWay(s: AppState, i: number): { least_l: number; vb_l: number } | null {
  const sp = cabinetPlan(s)?.spaces.find((p) => p.way === i);
  if (!sp || sp.least_l === null || (sp.shape === "section" && !sp.auto)) return null;
  return sp.least_l > sp.vb_l ? { least_l: sp.least_l, vb_l: sp.vb_l } : null;
}

/**
 * The smallest box, to 0.1 L, that way i can be built with in the cabinet (#1311), and the project
 * with it; null when it can be built as it is. A bigger box sizes the cabinet again, usually deeper,
 * which raises the least in turn: so sizes are tried, up to one that can be built and then down
 * between the last two. Null too when no size up to the last try can be (Build's check says so).
 */
export function raiseToLeast(s: AppState, i: number): { state: AppState; least_l: number; vb_l: number } | null {
  const first = leastForNewWay(s, i);
  if (!first) return null;
  const at = (tenths: number) => setSpeakerVb(s, i, tenths / 10);
  const short = (tenths: number) => leastForNewWay(cabinetStep(at(tenths)), i);
  let low = Math.floor(first.vb_l * 10);
  let high = Math.round(first.least_l * 10);
  for (let n = 0; ; n++) {
    const still = short(high);
    if (!still) break;
    if (n === 20) return null;
    low = high;
    high = Math.max(high + 1, Math.round(still.least_l * 10));
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (short(mid)) low = mid;
    else high = mid;
  }
  return { state: at(high), least_l: high / 10, vb_l: first.vb_l };
}

/**
 * Remove way i (speaker.ts removeWay). The lowest of three or more leaves the cabinet's front as it
 * is (#1806), unless that is so big for the boxes left that part of it would be closed off empty (a
 * subwoofer's cabinet for a 6 L mid): then the cabinet is sized for the new lowest way, in the same
 * boards. A cabinet with all three sides typed stays as typed: room left over is closed off. When
 * that leaves one way whose box the cabinet is linked to, the cabinet is sized again for that box's
 * Vb (#1603): the one cabinet was sized for every way's space, and a linked one-way box follows its
 * cabinet, so the box left took the whole cabinet's air (Vb and tuning jumping, with no Checks row).
 * As linkVolume sizes a box when it is first linked. A box not linked yet is sized again too when it
 * takes over other walls or bracing than its own (#1829), and stays unlinked.
 */
export function removeWayAt(s0: AppState, i: number): AppState {
  const next = removeWay(s0, i);
  if (i === 0 && wayCount(next) > 1 && next.volume.shape === "box") {
    if (canonical(next).speaker.cabinet?.solve === "none") return next;
    const empty = (s: AppState) => cabinetPlan(cabinetStep(s))?.spare_cm ?? 0;
    const was = canonical(s0).speaker.others[0]!.volume;
    if (was.shape !== "box" || !(empty(next) > empty(s0))) return next;
    const own = fitFrontForWays({ ...next, volume: { ...next.volume, width_cm: was.width_cm, height_cm: was.height_cm, depth_cm: was.depth_cm } });
    return empty(own) < empty(next) ? own : next;
  }
  if (wayCount(s0) < 2 || wayCount(next) !== 1) return next;
  const c = canonical(next);
  const d = speakerDesign(c, c.speaker.ways[0]?.inSpeaker);
  const own = i === 0 ? canonical(s0).speaker.others[0]!.volume : c.volume;
  const otherBoards = own.wall_mm !== c.volume.wall_mm || own.bracing_pct !== c.volume.bracing_pct;
  if (!d || !("vb_l" in d) || d.kind === "line" || d.kind === "ib" || d.kind === "ob" || (c.volume.link !== d.id && !otherBoards)) return next;
  const volume = dimensionsFor(c, d, d.vb_l, "keep");
  return volume ? { ...next, volume: { ...volume, link: c.volume.link } } : next;
}

/** The one cabinet's step after every edit: join an old project, then work out the cabinet's free side. */
export function cabinetStep(s: AppState): AppState {
  return fitCabinet(linkCabinet(joinCabinet(heldTogether(s))));
}
