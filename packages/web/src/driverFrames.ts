/**
 * Each way's frame size from the database, kept in the open project (#1975): the default places are worked out
 * from it on every thread (the charts' workers can't read the database sizes), and it is never saved.
 */
import type { Mechanics } from "./driverMechanics.ts";
import { frameOfPhysical } from "./library.ts";
import { allWays, canonical } from "./speaker.ts";
import type { AppState } from "./state.ts";

/** A way's frame in a project whose drivers keep the places they were saved at (`framesOnOpen`): its datasheet's isn't used. */
const HELD = 0;
const isHeld = (s: AppState) => allWays(s).some((w) => w.volume.driverFrame_mm === HELD);

/** The project with these frames (undefined: none), one per way; `s` itself when nothing changes. */
function setFrames(s: AppState, frames: readonly (number | undefined)[]): AppState {
  const c = canonical(s);
  const own = <W extends { volume: AppState["volume"] }>(w: W, frame: number | undefined): W => {
    if (w.volume.driverFrame_mm === frame) return w;
    const { driverFrame_mm: _was, ...volume } = w.volume;
    return { ...w, volume: frame === undefined ? volume : { ...volume, driverFrame_mm: frame } };
  };
  const first = own(c, frames[0]);
  const others = c.speaker.others.map((w, k) => own(w, frames[k + 1]));
  if (first === c && others.every((w, k) => w === c.speaker.others[k])) return s;
  return { ...first, speaker: { ...c.speaker, others } };
}

const held = (s: AppState) => setFrames(s, allWays(canonical(s)).map((w) => (w.driverOrigin ? HELD : undefined)));

/** One way keeps its old place, so do the others, a way added later too: a mix couldn't be told again when the project is opened. */
export const heldTogether = (s: AppState): AppState => (isHeld(canonical(s)) ? held(s) : s);

/** The project with each way's frame as its driver's sizes give it; `s` itself when nothing changes. A driver whose sizes aren't loaded keeps what it has. */
export function withFrames(s: AppState, mech: ReadonlyMap<string, Mechanics | null>): AppState {
  const c = canonical(s);
  if (isHeld(c)) return held(s);
  return setFrames(
    s,
    allWays(c).map((w) => {
      const m = w.driverOrigin ? mech.get(w.driverOrigin) : undefined;
      return w.driverOrigin && !m ? w.volume.driverFrame_mm : frameOfPhysical(m?.physical);
    }),
  );
}

const size = (x: AppState) => `${x.volume.width_cm} ${x.volume.height_cm} ${x.volume.depth_cm}`;

/** A project's drivers: another speaker's by now, or still the one opened. */
export const driversKey = (s: AppState) => allWays(canonical(s)).map((w) => w.driverOrigin ?? "").join("|");
/** No way has a frame yet: the project as opened, or a step from before the drivers' sizes were read. */
export const noFrames = (s: AppState) => allWays(canonical(s)).every((w) => w.volume.driverFrame_mm === undefined);
/** The same drivers, whose sizes have been read since `before`: their places, and the side worked out from them, may differ. */
export const framesRead = (before: AppState, now: AppState): boolean => {
  if (driversKey(before) !== driversKey(now)) return false;
  const was = allWays(canonical(before));
  return allWays(canonical(now)).some((w, i) => w.volume.driverFrame_mm !== undefined && was[i]!.volume.driverFrame_mm === undefined);
};

/** A project opened: as it was saved, and as opening it first left it (its worked-out side from estimates). */
export interface Opened {
  saved: AppState;
  first: AppState;
}

/**
 * The frames of a project just opened, with every driver's sizes read. A saved cabinet keeps its size (Dalius,
 * 25 Dec): where the places the frames give would change its worked-out side, its drivers stay where they were.
 * `s`: the project now, or a step of it undo went back to; `s` itself when nothing changes. `step`: the cabinet's step (cabinet.ts).
 */
export function framesOnOpen(s: AppState, { saved, first }: Opened, mech: ReadonlyMap<string, Mechanics | null>, step: (s: AppState) => AppState): AppState {
  // Another speaker by now: nothing saved to keep.
  if (driversKey(s) !== driversKey(saved)) return withFrames(s, mech);
  // Nobody has sized it since: from the saved size, not the one the estimates gave.
  const { width_cm, height_cm, depth_cm } = saved.volume;
  const now = size(s) === size(first) && size(s) !== size(saved) ? { ...s, volume: { ...s.volume, width_cm, height_cm, depth_cm } } : s;
  const framed = size(step(withFrames(saved, mech)));
  // Or the size opening it gives it anyway: a project from before the one cabinet is joined then.
  const out = step(framed === size(saved) || framed === size(step(saved)) ? withFrames(now, mech) : held(now));
  return noFrames(out) && size(out) === size(s) ? s : out;
}
