/** The band a way's level is read in. The measuring itself (Match levels) is the engine's wayLevel.ts. */
import { wayEdges } from "./crossoverPreset.ts";

export { matchedLevels, throughNetwork, wayLevel, type LevelSource } from "@sbg/engine";

/** The band a way's level is read in: between its crossover points, a 1.5× margin inside each. */
export function wayBand(i: number, points: readonly number[], fs: number | null, half: readonly boolean[] = []): [number, number] {
  const [f1, f2] = wayEdges(points, half)[i] ?? [null, null];
  const lo = f1 !== null ? f1 * 1.5 : Math.max(100, (fs ?? 50) * 2);
  const hi = f2 !== null ? f2 / 1.5 : Math.min(15000, lo * 4);
  return [Math.min(lo, hi / 1.5), hi];
}
