/** The crossover last built with Build crossover, as its usage event tells it (tuneUsage.ts sends it). */
import type { USAGE_EVENTS, UsageProps } from "./telemetrySchema.ts";
import type { GoalId } from "./tuneXo.ts";

export interface Built {
  goal: GoalId;
  /** Build crossover's textbook parts, or the parts that were there (Tune parts). */
  from: "textbook" | "parts";
  /** Parts locked at the press, and whether a tilt was aimed at. */
  locks: number;
  tilted: boolean;
  ways: number;
  /** How long the tune took. */
  ms: number;
  /** Are its parts still the ones in the project? Asked when the event is sent. */
  kept: () => boolean;
}
let built: Built | null = null;
export const setBuilt = (b: Built): void => void (built = b);

type MsBucket = (typeof USAGE_EVENTS)["crossover_built"]["ms"][number];
/** The time a tune took, as a range (ms). */
export const msBucket = (ms: number): MsBucket => (ms < 1000 ? "0-999" : ms < 3000 ? "1000-2999" : ms < 9900 ? "3000-9999" : "10000");

/** The event for the last build, or null when it has been sent. */
export function takeBuilt(): UsageProps<"crossover_built"> | null {
  const b = built;
  built = null;
  return b && { goal: b.goal, from: b.from, locks: b.locks, tilt: b.tilted ? "tilted" : "flat", ways: b.ways, ms: msBucket(b.ms), kept: b.kept() ? "yes" : "no" };
}
