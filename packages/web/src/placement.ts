/** Where each way's driver(s) sit on the speaker's front (Layout): typed positions, else the default stack. */
import { CUTOUT_MARGIN_MM } from "@sbg/engine";
import { allWays, canonical, speakerDesign } from "./speaker.ts";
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

/** A driver's frame, roughly: 1.3 × the cone's diameter (cm). */
export const frameCm = (sd_cm2: number) => 1.3 * 2 * Math.sqrt(sd_cm2 / Math.PI);
/** A driver's frame from its baffle cutout (mm), roughly: 1.3 × the cutout (cm). */
export const frameFromCutoutCm = (cutout_mm: number) => (1.3 * cutout_mm) / 10;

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

/**
 * Default layout: centred, highest way at the top, each way under the one above with 2 cm between
 * frames; a way of two drivers goes either side of the way above it (mtmAround, #1278), else stacks
 * them. Typed positions win.
 */
export function placements(s0: AppState, sd: readonly number[], baffle: { width_cm: number; height_cm: number }): Placement[] {
  const s = canonical(s0);
  const xo = s.speaker.ways ?? [];
  const views = allWays(s);
  const out: Placement[] = new Array(views.length);
  // Ways placed by hand: the default stack steps round them (a way added later doesn't land on one).
  const pinned = views.flatMap((_, i) => {
    const x = xo[i];
    if (typeof x?.y_cm !== "number") return [];
    const { span } = stackSpan(s, views, sd, i);
    return [{ x: x.x_cm ?? baffle.width_cm / 2, top: x.y_cm - span / 2, bottom: x.y_cm + span / 2, span }];
  });
  // A way of two drivers goes either side of the way above it (#1278, Dalius 13 Dec: an MTM pair),
  // when neither is placed by hand, its spacing isn't typed and the way above is one driver.
  const around = mtmAround(s, views);
  let y = 2;
  for (let i = views.length - 1; i >= 0; i--) {
    if (around[i] !== null) continue;
    const pair = around.indexOf(i);
    if (pair >= 0) {
      // Upper driver of the pair, this way, lower driver: 1.5 cm between frames, so the three take
      // the height the stack gave them (a pair's own 1 cm and two 2 cm gaps): fronts sized before fit.
      const f = frameOf(s, views, sd, pair);
      const { span } = stackSpan(s, views, sd, i);
      const x = xo[i]?.x_cm ?? baffle.width_cm / 2;
      const whole = 2 * f + span + 2 * MTM_GAP;
      // Below any pinned way the three would overlap, as for one way.
      for (let k = 0; k < pinned.length; k++) {
        const hit = pinned.find((p) => Math.abs(p.x - x) < (p.span + Math.max(f, span)) / 2 && y < p.bottom + 2 && y + whole + 2 > p.top);
        if (!hit) break;
        y = hit.bottom + 2;
      }
      const mid = y + f + MTM_GAP + span / 2;
      out[i] = { x_cm: x, y_cm: mid, spacing_cm: stackSpan(s, views, sd, i).spacing };
      const spacing = span + 2 * MTM_GAP + f;
      out[pair] = { x_cm: xo[pair]?.x_cm ?? x, y_cm: mid, spacing_cm: spacing };
      y += whole + 2;
      continue;
    }
    const { span, spacing } = stackSpan(s, views, sd, i);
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
    y += span + 2;
    out[i] = { x_cm: x, y_cm: xo[i]?.y_cm ?? yDefault, spacing_cm: spacing };
  }
  // One way on a front only just big enough for it (frontMinimum sizes a lone driver to its frame,
  // with no 2 cm margins, #1565): centred up and down instead of run past the bottom edge. A
  // multi-way stack keeps its place: its cabinet's height is worked out from it.
  const overrun = y - baffle.height_cm;
  if (views.length === 1 && pinned.length === 0 && overrun > 0) out[0]!.y_cm -= Math.min(2, overrun / 2);
  return out;
}

/** Between the frames of an MTM pair and the way in the middle (cm). */
const MTM_GAP = 1.5;

/** A way's frame on the front (cm). */
function frameOf(s: AppState, views: AppState[], sd: readonly number[], i: number): number {
  return wayFrameCm(s.speaker.ways?.[i]?.role, views[i]!.volume.driverCutout_mm, sd[i] ?? 50);
}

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
  const low = speakerDesign(views[0] ?? s, xo[0]?.inSpeaker);
  if (low && (low.kind === "ob" || low.kind === "line" || low.kind === "ib")) return out;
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

/** How tall way i's place in the default stack is (cm), and its MTM spacing. */
function stackSpan(s: AppState, views: AppState[], sd: readonly number[], i: number): { span: number; spacing: number } {
  const xo = s.speaker.ways ?? [];
  // The frame from the datasheet's cutout when there is one (a dome's frame is far bigger than its cone).
  const f = wayFrameCm(xo[i]?.role, views[i]!.volume.driverCutout_mm, sd[i] ?? 50);
  const n = views[i]!.drivers;
  const spacing = xo[i]?.spacing_cm ?? f + 1;
  let span = n > 1 ? spacing + f : f;
  // A box chamber round this way (one cabinet) needs its walls clear of the neighbours' frames.
  const host = xo[i]?.chamberIn ? xo.findIndex((w) => w.id === xo[i]!.chamberIn) : -1;
  if (host >= 0 && xo[i]!.chamberShape !== "shelf" && views[host]!.volume.shape === "box") {
    const cut = views[i]!.volume.driverCutout_mm > 0 ? views[i]!.volume.driverCutout_mm : cutoutFromSd(sd[i] ?? 50);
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
      height += held.span + 2;
      continue;
    }
    const pair = around.indexOf(i);
    // A pair either side of this way (#1278): its two frames, MTM_GAP each side of this one.
    height += stackSpan(s, views, sd, i).span + 2 + (pair >= 0 ? 2 * frameOf(s, views, sd, pair) + 2 * MTM_GAP : 0);
  }
  return { width_cm: Math.ceil(width * 10) / 10, height_cm: Math.ceil(Math.max(width, height) * 10) / 10 };
}
