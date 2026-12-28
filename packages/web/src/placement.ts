/** Where each way's driver(s) sit on the speaker's front (Layout): typed positions, else the default stack. */
import { CUTOUT_MARGIN_MM, ESTIMATE } from "@sbg/engine";
import { allWays, canonical, speakerDesign, wayHasBox } from "./speaker.ts";
import type { AppState } from "./state.ts";

/** A driver's cutout (mm) when the datasheet gives none: from its cone area, a little over the cone. */
export const cutoutFromSd = (sd_cm2: number) => Math.round(1.12 * 2 * Math.sqrt(sd_cm2 / Math.PI) * 10);

/** Space round a cutout inside a chamber (mm each side): frame, screws and a hand to fit it. */
export const CHAMBER_CLEARANCE = 25;
/** A box chamber's inside size across a cutout (or an MTM pair's span), mm, to 5 mm. */
export const boxChamberInside = (span_mm: number) => Math.ceil((span_mm + 2 * CHAMBER_CLEARANCE) / 5) * 5;

/** Where each way's driver(s) sit, cm from the baffle's left and top. */
export interface Placement {
  x_cm: number;
  y_cm: number;
  /** Two drivers: centre-to-centre (cm), one either side of y. */
  spacing_cm: number;
}

/** A driver's frame from its baffle cutout (cm): the engine's estimate (`driverShape`), so Front, Side and Checks agree (#1692). */
export const frameFromCutoutCm = (cutout_mm: number) => (ESTIMATE.frameA * cutout_mm + ESTIMATE.frameB) / 10;
/** The same from its cone area, for a driver with no cutout either. */
export const frameCm = (sd_cm2: number) => frameFromCutoutCm(cutoutFromSd(sd_cm2));

/** A dome tweeter's faceplate when nothing gives its size (cm): the small ones are about 7 cm across, whatever the cone says. */
export const DOME_FRAME_CM = 7;
/**
 * A way's frame (cm): from its cutout when there is one, else from its cone area; a tweeter's never
 * under DOME_FRAME_CM (#1081: a 1″ dome's 6 cm² cone gave a 3.6 cm frame, drawn tiny and stacked
 * into the mid).
 */
export function wayFrameCm(role: string | undefined, cutout_mm: number, sd_cm2: number): number {
  if (cutout_mm > 0) return frameFromCutoutCm(cutout_mm);
  const f = frameCm(sd_cm2);
  return role === "tweeter" || role === "supertweeter" ? Math.max(f, DOME_FRAME_CM) : f;
}

/** A dome tweeter's cutout when nothing gives its size (mm): what DOME_FRAME_CM's faceplate covers, whatever the dome says. */
export const DOME_CUTOUT_MM = 54;
/**
 * A way's cutout (mm) as the boards round it are placed: the one given, else from its cone area; a
 * tweeter's never under DOME_CUTOUT_MM (#1693: a dome's 28 mm let a box's wall stand behind its motor).
 */
export function wayCutoutMm(role: string | undefined, cutout_mm: number, sd_cm2: number): number {
  if (cutout_mm > 0) return cutout_mm;
  const c = cutoutFromSd(sd_cm2);
  return role === "tweeter" || role === "supertweeter" ? Math.max(c, DOME_CUTOUT_MM) : c;
}

/**
 * Default layout: centred, highest way at the top, each way under the one above with 2 cm between
 * frames (more where a box's board goes between them, gapUnder); a way of two drivers goes either
 * side of the way above it (mtmAround, #1278), else stacks them. Typed positions win. On a front
 * too short for the board's room (a saved cabinet's height stays, #1692) drivers sit no farther
 * apart than before that room was added.
 */
export function placements(s0: AppState, sd: readonly number[], baffle: { width_cm: number; height_cm: number }): Placement[] {
  const s = canonical(s0);
  const xo = s.speaker.ways ?? [];
  const views = allWays(s);
  // Ways placed by hand: the default stack steps round them (a way added later doesn't land on one).
  const pinnedWays = (frame: FrameOf) => views.flatMap((_, i) => {
    const x = xo[i];
    if (typeof x?.y_cm !== "number") return [];
    const { span } = stackSpan(s, views, sd, i, frame);
    return [{ x: x.x_cm ?? baffle.width_cm / 2, top: x.y_cm - span / 2, bottom: x.y_cm + span / 2, span }];
  });
  // A way of two drivers goes either side of the way above it (#1278, Dalius 13 Dec: an MTM pair),
  // when neither is placed by hand, its spacing isn't typed and the way above is one driver.
  const around = mtmAround(s, views);
  const full = stackOf(false);
  // A sealed space below and its divider aren't the drivers' (fitFrontForWays adds them the same way).
  // Only a box has one: a value left from before the lowest way lost its box doesn't count (#1811).
  const below = lowestBoxless(s, views) ? 0 : (s.speaker.cabinet?.below_cm ?? 0);
  const room = baffle.height_cm - (below > 0 ? below + views[0]!.volume.wall_mm / 10 : 0);
  const fits = (st: typeof full) => views.length < 2 || lowestNeed(s, views, sd, st.out) <= room + 0.1;
  // A front sized before a dome with no size had its real room (#1693) keeps its drivers where they were.
  // Nor does one sized before the datasheet's frames were used (#1975): the estimated ones it was sized for.
  const known = views.some((v) => v.volume.driverFrame_mm);
  const before = () => [...(known ? [stackOf(false, false, frameEstimate)] : []), stackOf(false, true, frameEstimate)].find(fits) ?? stackOf(true, true);
  const { out, y } = fits(full) ? full : fromBefore();
  // One way on a front only just big enough for it (frontMinimum sizes a lone driver to its frame,
  // with no 2 cm margins, #1565): centred up and down instead of run past the bottom edge. A
  // multi-way stack keeps its place: its cabinet's height is worked out from it.
  const overrun = y - baffle.height_cm;
  if (views.length === 1 && typeof xo[0]?.y_cm !== "number" && overrun > 0) out[0]!.y_cm -= Math.min(2, overrun / 2);
  return out;

  /** The places the front was sized for; the known frames' own when those would make them overlap and the front holds them. */
  function fromBefore(): typeof full {
    const was = before();
    return known && full.y <= room + 0.1 && touching(was.out) ? full : was;
  }
  /** Two ways' frames, as Checks measures them, that overlap at these places. */
  function touching(places: readonly Placement[]): boolean {
    const at = places.flatMap((p, i) => {
      const r = frameOf(s, views, sd, i) / 2;
      const dy = views[i]!.drivers > 1 ? p.spacing_cm / 2 : 0;
      return (dy ? [-dy, dy] : [0]).map((d) => ({ x: p.x_cm, y: p.y_cm + d, r }));
    });
    return at.some((a, i) => at.some((b, j) => j > i && a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y) > 0.05));
  }
  /** The stack, and where it ends with 2 cm under its last frame (cm from the top). */
  function stackOf(short: boolean, domeBefore = false, wide: FrameOf = frameOf): { out: Placement[]; y: number } {
    const out: Placement[] = new Array(views.length);
    const frame = short ? frameLeast : wide;
    const pinned = pinnedWays(frame);
    let y = 2;
    for (let i = views.length - 1; i >= 0; i--) {
      if (around[i] !== null) continue;
      const pair = around.indexOf(i);
      if (pair >= 0) {
        // Upper driver of the pair, this way, lower driver: 1.5 cm between frames, so the three take
        // the height the stack gave them (a pair's own 1 cm and two 2 cm gaps): fronts sized before fit.
        const f = frame(s, views, sd, pair);
        const { span, spacing: own } = stackSpan(s, views, sd, i, frame);
        const x = xo[i]?.x_cm ?? baffle.width_cm / 2;
        const whole = 2 * f + span + 2 * MTM_GAP;
        // Below any pinned way the three would overlap, as for one way.
        for (let k = 0; k < pinned.length; k++) {
          const hit = pinned.find((p) => Math.abs(p.x - x) < (p.span + Math.max(f, span)) / 2 && y < p.bottom + 2 && y + whole + 2 > p.top);
          if (!hit) break;
          y = hit.bottom + 2;
        }
        const mid = y + f + MTM_GAP + span / 2;
        out[i] = { x_cm: x, y_cm: mid, spacing_cm: own };
        const spacing = span + 2 * MTM_GAP + f;
        out[pair] = { x_cm: xo[pair]?.x_cm ?? x, y_cm: mid, spacing_cm: spacing };
        y += whole + gapUnder(s, views, sd, around, i, short, domeBefore, frame);
        continue;
      }
      const { span, spacing } = stackSpan(s, views, sd, i, frame);
      const x = xo[i]?.x_cm ?? baffle.width_cm / 2;
      if (typeof xo[i]?.y_cm !== "number") {
        // Below any pinned way this place would overlap (2 cm between frames), as often as it takes.
        for (let k = 0; k < pinned.length; k++) {
          const hit = pinned.find((p) => Math.abs(p.x - x) < (p.span + span) / 2 && y < p.bottom + 2 && y + span + 2 > p.top);
          if (!hit) break;
          y = hit.bottom + 2;
        }
      }
      const yDefault = y + span / 2;
      y += span + gapUnder(s, views, sd, around, i, short, domeBefore, frame);
      out[i] = { x_cm: x, y_cm: xo[i]?.y_cm ?? yDefault, spacing_cm: spacing };
    }
    return { out, y };
  }
}

/** The lowest way isn't built in a box: an open baffle, a line or in a wall. */
function lowestBoxless(s: AppState, views: AppState[]): boolean {
  const low = speakerDesign(views[0] ?? s, s.speaker.ways[0]?.inSpeaker);
  return low?.kind === "ob" || low?.kind === "line" || low?.kind === "ib";
}

/** Between two ways' frames in the default stack, and above the top one (cm). */
const STACK_GAP = 2;
/** Between the frames of an MTM pair and the way in the middle (cm). */
const MTM_GAP = 1.5;

/** A way's cutout (mm), estimated when the datasheet gives none; `domeBefore`: a dome's as it was taken before #1693, from its cone area alone. */
const cutOf = (views: AppState[], sd: readonly number[], i: number, domeBefore = false) => wayCutoutMm(domeBefore ? undefined : views[i]!.speaker.ways?.[i]?.role, views[i]!.volume.driverCutout_mm, sd[i] ?? 50);

/** A way's frame on the front (cm): the datasheet's when it is known (#1975, as Checks measures it), else estimated. */
function frameOf(s: AppState, views: AppState[], sd: readonly number[], i: number): number {
  const known = views[i]!.volume.driverFrame_mm;
  return known ? known / 10 : frameEstimate(s, views, sd, i);
}

/** A way's frame estimated from its cutout or cone (cm). */
function frameEstimate(s: AppState, views: AppState[], sd: readonly number[], i: number): number {
  return wayFrameCm(s.speaker.ways?.[i]?.role, views[i]!.volume.driverCutout_mm, sd[i] ?? 50);
}

/** A way's frame as it was taken before #1692 (cm): 1.3 × the cutout, or 1.3 × the cone with no cutout. */
function frameBefore(s: AppState, views: AppState[], sd: readonly number[], i: number): number {
  const cut = views[i]!.volume.driverCutout_mm;
  if (cut > 0) return (1.3 * cut) / 10;
  const role = s.speaker.ways?.[i]?.role;
  const f = 1.3 * 2 * Math.sqrt((sd[i] ?? 50) / Math.PI);
  return role === "tweeter" || role === "supertweeter" ? Math.max(f, DOME_FRAME_CM) : f;
}

/** The frame the stack of a too short front counts with (cm): no larger than it was taken before. */
const frameLeast: FrameOf = (s, views, sd, i) => Math.min(frameEstimate(s, views, sd, i), frameBefore(s, views, sd, i));
type FrameOf = typeof frameOf;

/**
 * For each way of two drivers, the way it is placed either side of (#1278), else null: way i + 1 for
 * a pair at i, on a box's front (an open baffle or a line places its own drivers), when neither way
 * is placed by hand, the pair's spacing isn't typed, neither sits in a chamber of its own, and the
 * way above is one driver. Dragging the way in the middle places the pair where it is too
 * (SpeakerBuild.tsx), so it stays round it.
 */
export function mtmAround(s0: AppState, views0?: AppState[]): (number | null)[] {
  const s = canonical(s0);
  const xo = s.speaker.ways ?? [];
  const views = views0 ?? allWays(s);
  const out: (number | null)[] = views.map(() => null);
  if (lowestBoxless(s, views)) return out;
  for (let i = 0; i + 1 < views.length; i++) {
    const a = xo[i];
    const b = xo[i + 1];
    if (views[i]!.drivers !== 2 || views[i + 1]!.drivers !== 1 || !a || !b) continue;
    if (typeof a.spacing_cm === "number" || typeof a.y_cm === "number" || typeof b.y_cm === "number") continue;
    if (a.chamberIn || b.chamberIn) continue;
    // A way already around another, or one with a pair around it, stays as it is.
    if (out[i] !== null || out.includes(i)) continue;
    out[i + 1] = i;
  }
  // out[k]: the pair placed around way k; returned the other way round, by the pair.
  const around: (number | null)[] = views.map(() => null);
  out.forEach((pair, k) => {
    if (pair !== null) around[pair] = k;
  });
  return around;
}

/** Least room (mm) between two neighbours' cutouts when a box's board goes between them: the box's clearance round its driver, and the cut list's margin on the board's other side. */
const boardRoom = (wall_mm: number) => CHAMBER_CLEARANCE + wall_mm + CUTOUT_MARGIN_MM;

/**
 * The gap (cm) under way i's place in the default stack: 2 cm between frames, or more when a board
 * stands between its cutout and the next one's (#1692: the frames alone leave 4 cm between small
 * cutouts, and a 18 mm board with its clearance needs 5.8). `short`: the front is too short for
 * that, so no more than fronts had when frames were taken as 1.3 × the cutout: a cabinet saved then
 * still holds its drivers. `domeBefore`: as cutOf's.
 */
function gapUnder(s: AppState, views: AppState[], sd: readonly number[], around: (number | null)[], i: number, short = false, domeBefore = false, frame: FrameOf = short ? frameLeast : frameOf): number {
  let low = i - 1;
  while (low >= 0 && around[low] !== null) low--;
  if (low < 0 || views[0]!.volume.shape !== "box") return STACK_GAP;
  // The drivers that meet: a pair round a way is its top and bottom one.
  const a = outerOf(around, i), b = outerOf(around, low);
  const xo = s.speaker.ways ?? [];
  const boxed = views.map((v, k) => !xo[k]?.sharesBoxWith && wayHasBox(v) && speakerDesign(v, xo[k]?.inSpeaker)?.kind !== "ib");
  if (boxed.filter(Boolean).length < 2 || !(boxed[a] || boxed[b])) return STACK_GAP;
  if (xo[a]?.sharesBoxWith === xo[b]?.id || xo[b]?.sharesBoxWith === xo[a]?.id) return STACK_GAP;
  const past = pastCut(s, views, sd, a, frame, domeBefore) + pastCut(s, views, sd, b, frame, domeBefore);
  const gap = Math.max(STACK_GAP, (boardRoom(views[0]!.volume.wall_mm) - past) / 10);
  return short ? Math.min(gap, STACK_GAP + (pastCut(s, views, sd, a, frameBefore, domeBefore) + pastCut(s, views, sd, b, frameBefore, domeBefore) - past) / 10) : gap;
}

/** The driver of way k's place that meets its neighbours: a pair round it is its top and bottom one. */
const outerOf = (around: (number | null)[], k: number) => (around.indexOf(k) >= 0 ? around.indexOf(k) : k);

/** How far way k's place in the stack goes past its cutout (mm), with the given frames. */
function pastCut(s: AppState, views: AppState[], sd: readonly number[], k: number, frame: FrameOf, domeBefore = false): number {
  const { span, spacing } = stackSpan(s, views, sd, k, frame);
  return ((views[k]!.drivers > 1 ? span - spacing : span) * 10 - cutOf(views, sd, k, domeBefore)) / 2;
}

/**
 * The front (cm) the lowest driver not placed by hand needs: the room round its cutout, then the
 * bottom board, as the one cabinet counts it (sections.ts, frontNeed).
 */
function lowestNeed(s: AppState, views: AppState[], sd: readonly number[], places: readonly Placement[]): number {
  return Math.max(0, ...places.map((p, i) => (typeof s.speaker.ways?.[i]?.y_cm === "number" ? 0 : p.y_cm + (views[i]!.drivers > 1 ? p.spacing_cm / 2 : 0) + (cutOf(views, sd, i) / 2 + CHAMBER_CLEARANCE + views[0]!.volume.wall_mm) / 10)));
}

/** The front's height (cm) that gives the default stack its full room (a new cabinet is sized to it; fitFrontForWays). */
export function stackHeight(s0: AppState): number {
  const s = canonical(s0);
  const views = allWays(s);
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  return lowestNeed(s, views, sd, placements(s, sd, { width_cm: s.volume.width_cm, height_cm: Infinity }));
}

/** How tall way i's place in the default stack is (cm), and its MTM spacing. */
function stackSpan(s: AppState, views: AppState[], sd: readonly number[], i: number, frame: FrameOf = frameOf): { span: number; spacing: number } {
  const xo = s.speaker.ways ?? [];
  // The frame from the datasheet's cutout when there is one (a dome's frame is far bigger than its cone).
  const f = frame(s, views, sd, i);
  const n = views[i]!.drivers;
  const spacing = xo[i]?.spacing_cm ?? f + 1;
  let span = n > 1 ? spacing + f : f;
  // A box chamber round this way (one cabinet) needs its walls clear of the neighbours' frames.
  const host = xo[i]?.chamberIn ? xo.findIndex((w) => w.id === xo[i]!.chamberIn) : -1;
  if (host >= 0 && xo[i]!.chamberShape !== "shelf" && views[host]!.volume.shape === "box") {
    const cut = cutOf(views, sd, i);
    const cutSpan = n > 1 ? spacing * 10 + cut : cut;
    span = Math.max(span, boxChamberInside(cutSpan) / 10 + (2 * views[host]!.volume.wall_mm) / 10);
  }
  return { span, spacing };
}

/**
 * MTM pairs placed by hand round the way above them (#1585; a drag places both, SpeakerBuild.tsx):
 * a way of two drivers at i, the one-driver way i + 1 placed too, and that way's centre between
 * the pair's two drivers. `span`: the height from the highest frame's top to the lowest one's bottom.
 */
function placedPairs(s: AppState, views: AppState[], sd: readonly number[]): { pair: number; mid: number; span: number }[] {
  const xo = s.speaker.ways ?? [];
  const out: { pair: number; mid: number; span: number }[] = [];
  for (let i = 0; i + 1 < views.length; i++) {
    const a = xo[i];
    const b = xo[i + 1];
    if (views[i]!.drivers !== 2 || views[i + 1]!.drivers !== 1 || !a || !b) continue;
    if (typeof a.y_cm !== "number" || typeof b.y_cm !== "number" || out.some((p) => p.mid === i)) continue;
    const { spacing } = stackSpan(s, views, sd, i);
    if (!(Math.abs(b.y_cm - a.y_cm) < spacing / 2)) continue;
    const f = frameOf(s, views, sd, i);
    const { span } = stackSpan(s, views, sd, i + 1);
    const top = Math.min(a.y_cm - spacing / 2 - f / 2, b.y_cm - span / 2);
    const bottom = Math.max(a.y_cm + spacing / 2 + f / 2, b.y_cm + span / 2);
    out.push({ pair: i, mid: i + 1, span: bottom - top });
  }
  return out;
}

/** Least distance (mm) from a cutout to the front's edge: room for the driver's frame and its screws. */
export const EDGE_MM = 10;

/**
 * The smallest outside front (cm) a box cabinet can have and still carry its drivers: each cutout
 * inside the walls with the cut list's margin each side (the basket goes through; the same rule as
 * the cut list's "wider than the baffle allows", #1106), each frame on the front; on the lowest
 * way's cabinet of a multi-way speaker, every way in Layout's default stack. A driver with no
 * cutout in the database uses the cone-area estimate, as the cut list does. Null for other shapes.
 */
export function frontMinimum(s0: AppState): { width_cm: number; height_cm: number } | null {
  if (s0.volume.shape !== "box") return null;
  const k = s0.speaker?.viewWay ?? 0;
  const s = canonical(s0);
  const views = k === 0 && s.speaker ? allWays(s) : [s0];
  const sd = views.map((v) => v.ts.sd_cm2 ?? 50);
  const wall = s0.volume.wall_mm / 10;
  // Across: the widest driver, its cutout inside the walls with the cut list's margin, its frame on the front.
  const across = (v: AppState, i: number) => {
    const role = k === 0 && s.speaker ? s.speaker.ways[i]?.role : undefined;
    const typed = v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : 0;
    const f = wayFrameCm(role, typed, sd[i]!);
    // Tweeters keep their frame only: their cutout isn't estimated from the cone.
    const tweeter = role === "tweeter" || role === "supertweeter";
    const cut = typed || (tweeter ? 0 : cutoutFromSd(sd[i]!));
    return cut > 0 ? Math.max(f, (cut + 2 * CUTOUT_MARGIN_MM) / 10 + 2 * wall) : f;
  };
  const width = Math.max(...views.map(across));
  if (views.length === 1) {
    const v = views[0]!;
    const { span } = stackSpan(s, views, sd, 0);
    const height = v.drivers > 1 ? Math.max(width, span + 4) : width;
    return { width_cm: Math.ceil(width * 10) / 10, height_cm: Math.ceil(height * 10) / 10 };
  }
  // Up: Layout's default stack, 2 cm above, between and below the frames.
  let height = 2;
  const around = mtmAround(s, views);
  const placed = placedPairs(s, views, sd);
  for (let i = views.length - 1; i >= 0; i--) {
    if (around[i] !== null) continue;
    // A pair placed round the way between them (#1585): the height its drivers and that way take where they sit.
    if (placed.some((p) => p.mid === i)) continue;
    const held = placed.find((p) => p.pair === i);
    if (held) {
      height += held.span + gapUnder(s, views, sd, around, i);
      continue;
    }
    const pair = around.indexOf(i);
    // A pair either side of this way (#1278): its two frames, MTM_GAP each side of this one.
    height += stackSpan(s, views, sd, i).span + gapUnder(s, views, sd, around, i) + (pair >= 0 ? 2 * frameOf(s, views, sd, pair) + 2 * MTM_GAP : 0);
  }
  return { width_cm: Math.ceil(width * 10) / 10, height_cm: Math.ceil(Math.max(width, height) * 10) / 10 };
}
