/**
 * The front as Build lays it out, without a drawing: each way's place and frame, frames that clash,
 * the room behind each motor, and cutouts off the front. Moved out of SpeakerBuild so Checks can be
 * worked out without the app on the page (the app matrix test, #1571).
 */
import { type AppState } from "./state.ts";
import { type Clearance, type FrameClash, clearances, frameClashes } from "./frames.ts";
import { EDGE_MM, chambersOf } from "./chamber.ts";
import { type Mechanics, mountOf, shapeOfWay } from "./driverMechanics.ts";
import { type Placement, cutoutFromSd, placements, wayFrameCm } from "./placement.ts";
import { type WayRole, allWays, canonical, wayName } from "./speaker.ts";
import { bandpassBuildOf, bandpassClearances } from "./bandpassBuild.ts";
import { builtFront } from "./buildKind.ts";

/** What the front drawing needs, without a speaker simulation: each way's place, size and name. */
export interface FrontWay {
  name: string;
  role: WayRole;
  placement: Placement;
  sd_cm2: number;
  /** Frame radius (cm), from the datasheet cutout when known. */
  frame_cm: number;
  drivers: number;
}

/** The drivers' frames on the front that clash (#836): see frames.ts. */
export function frameClashesOf(project: AppState, mech: ReadonlyMap<string, Mechanics | null>): FrameClash[] {
  // A bandpass box's driver is on the divider, not the front: its fit is in the cut list's notes.
  const first = allWays(canonical(project))[0];
  if (first && bandpassBuildOf(first, first.driverOrigin ? mech.get(first.driverOrigin) : null)) return [];
  const { W, H, ways } = frontOf(project);
  return frameClashes(ways, allWays(canonical(project)), W, H, mech);
}

/** Room behind each way's motor in a box (#837): see frames.ts `clearances`. */
export function clearancesOf(project: AppState, mech: ReadonlyMap<string, Mechanics | null>): Clearance[] {
  const s = canonical(project);
  if (s.volume.shape !== "box") return [];
  const views = allWays(s);
  const t = s.volume.wall_mm;
  let chambers: ReturnType<typeof chambersOf> = [];
  try {
    chambers = chambersOf(s).filter((c) => c.host === 0 && c.outer.w > 0);
  } catch {
    chambers = [];
  }
  // A bandpass box (#840): the driver on the divider, its motor towards the rear chamber's floor.
  const first = views[0];
  if (first && bandpassBuildOf(first, first.driverOrigin ? (mech.get(first.driverOrigin) ?? null) : null)) return bandpassClearances(first, first.driverOrigin ? (mech.get(first.driverOrigin) ?? null) : null);
  return clearances(
    views.map((view, i) => {
      const own = chambers.find((c) => c.way === i);
      return {
        way: i,
        shape: shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null),
        mount: mountOf(view, t),
        room_mm: own ? own.outer.d - t : s.volume.depth_cm * 10 - 2 * t,
        behind: own ? ("chamber" as const) : ("back" as const),
      };
    }),
  );
}

export function frontOf(project: AppState): { W: number; H: number; ways: FrontWay[] } {
  const s = canonical(project);
  const v = s.volume;
  // A line, an open baffle or an infinite baffle (#874): the front Build builds, the woofer where its own box puts it.
  const built = builtFront(s);
  const W = built ? built.W : v.shape === "box" ? v.width_cm : s.baffle.width_cm;
  const H = built ? built.H : v.shape === "box" ? v.height_cm : s.baffle.height_cm;
  const views = allWays(s);
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  const places = placements(s, sd, { width_cm: W, height_cm: H }).map((p, i) => (built ? { ...p, x_cm: built.at[i]!.x, y_cm: built.at[i]!.y } : p));
  const ways = views.map((w, i) => {
    const cut = w.volume.driverCutout_mm;
    return {
      name: wayName(s, i),
      role: s.speaker.ways[i]!.role,
      placement: places[i]!,
      sd_cm2: sd[i]!,
      frame_cm: wayFrameCm(s.speaker.ways[i]!.role, cut, sd[i]!) / 2,
      drivers: w.drivers,
    };
  });
  return { W, H, ways };
}

/** Ways whose cutout (with EDGE_MM for its frame) runs off the baffle: by how much, and which edge. */
export function offBaffleOf(result: { ways: readonly { placement: { x_cm: number; y_cm: number; spacing_cm: number }; sd_cm2: number }[] }, views: AppState[], W: number, H: number): { way: number; edge: string; by_cm: number }[] {
  const out: { way: number; edge: string; by_cm: number }[] = [];
  for (const [k, r] of result.ways.entries()) {
    const v = views[k];
    if (!v) continue;
    const p = r.placement;
    const rad = (v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(r.sd_cm2 || 50)) / 20 + EDGE_MM / 10;
    const n = v.drivers > 1 ? p.spacing_cm / 2 : 0;
    const over: [string, number][] = [
      ["top", rad - (p.y_cm - n)],
      ["bottom", p.y_cm + n + rad - H],
      ["left", rad - p.x_cm],
      ["right", p.x_cm + rad - W],
    ];
    const worst = over.reduce((a, b) => (b[1] > a[1] ? b : a));
    if (worst[1] > 0.05) out.push({ way: k, edge: worst[0], by_cm: Math.round(worst[1] * 10) / 10 });
  }
  return out;
}

