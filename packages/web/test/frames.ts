/** The project as opening it leaves it (#1975): the drivers' frame sizes, never saved, read again from the database (here: as `from` has them). */
import { withFrames } from "../src/driverFrames.ts";
import { allWays, canonical } from "../src/speaker.ts";
import type { AppState } from "../src/state.ts";

export function framesBack(opened: AppState, from: AppState): AppState {
  const sizes = allWays(canonical(from)).flatMap((w) => (w.driverOrigin ? [[w.driverOrigin, { physical: w.volume.driverFrame_mm ? { frame_od_mm: w.volume.driverFrame_mm } : {} }] as const] : []));
  return withFrames(opened, new Map(sizes));
}
