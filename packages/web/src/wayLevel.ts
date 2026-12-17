/**
 * A way's level in its band as the speaker plays it: the source through its network, so what the
 * network itself takes away (the coils' DCR, a baffle step part's shelf, a band-pass's own gain)
 * counts. Match levels and the guides' examples measure with this (#1131): measured before the
 * network, an 8" woofer behind 2.7 Ω of coils read about 3 dB hotter than it plays. A way of two or
 * more drivers counts them all (`bankGain`, #1713): read as one driver, a pair came out 6 dB too loud.
 */
import { bandLevel, ladder, ladderNetlist, matchLevels, solveCircuit, type Complex, type Part } from "@sbg/engine";
import { wayEdges, withLevel, withoutPad } from "./crossoverPreset.ts";

/** What a way's level is read from (speakerSim.ts WayResult). */
export interface LevelSource {
  source: readonly Complex[] | null;
  zBank: readonly Complex[] | null;
  bankGain?: readonly number[];
}

/** The band a way's level is read in: between its crossover points, a 1.5× margin inside each. */
export function wayBand(i: number, points: readonly number[], fs: number | null, half: readonly boolean[] = []): [number, number] {
  const [f1, f2] = wayEdges(points, half)[i] ?? [null, null];
  const lo = f1 !== null ? f1 * 1.5 : Math.max(100, (fs ?? 50) * 2);
  const hi = f2 !== null ? f2 / 1.5 : Math.min(15000, lo * 4);
  return [Math.min(lo, hi / 1.5), hi];
}

/** The way's response `source` through `network` (its parts that are on) into the bank `zBank`. */
export function throughNetwork(f: readonly number[], source: readonly Complex[], zBank: readonly Complex[] | null, network: readonly Part[]): Complex[] {
  const parts = network.filter((p) => !p.off);
  if (!parts.length || !zBank) return source.slice();
  const fast = f.map((fr, k) => ladder(parts, zBank[k]!, 2 * Math.PI * fr).t);
  const t = fast.every((x) => Number.isFinite(x.re + x.im)) ? fast : f.map((fr, k) => solveCircuit(ladderNetlist(parts), 2 * Math.PI * fr, zBank[k]!, 0).vLoad);
  return source.map((s, k) => ({ re: s.re * t[k]!.re - s.im * t[k]!.im, im: s.re * t[k]!.im + s.im * t[k]!.re }));
}

/** Mean level (dB) of the way through `network` over [lo, hi]; NaN when the way has no response. */
export function wayLevel(f: readonly number[], way: LevelSource, network: readonly Part[], lo: number, hi: number): number {
  if (!way.source) return NaN;
  try {
    const one = throughNetwork(f, way.source, way.zBank, network);
    const n = way.bankGain;
    return bandLevel(f, n ? one.map((z, k) => ({ re: z.re * n[k]!, im: z.im * n[k]! })) : one, lo, hi);
  } catch {
    return NaN;
  }
}

/**
 * Match levels (System › Crossover): every way brought to the least loud one's level in its band,
 * each measured through its network with its own L-pad taken out; a cut becomes an L-pad of real
 * resistors (`withLevel`). The pad is sized for one impedance while the driver's isn't flat, so the
 * way is measured again through it and what it leaves goes in the way's trim (#1699). Null when fewer
 * than two ways can be measured. Pressing it again measures the same and changes nothing.
 */
export function matchedLevels(
  f: readonly number[],
  ways: readonly LevelSource[],
  xo: readonly ({ network: readonly Part[] } | undefined)[],
  band: (i: number) => [number, number],
  zPass: (i: number) => number,
): ({ network: Part[]; level_db: number } | null)[] | null {
  const levels = ways.map((w, i) => (xo[i] ? wayLevel(f, w, withoutPad(xo[i]!.network), ...band(i)) : NaN));
  const ok = levels.filter((v) => Number.isFinite(v));
  if (ok.length < 2) return null;
  const delta = matchLevels(ok);
  const target = Math.min(...ok);
  let j = 0;
  return levels.map((v, i) => {
    if (!Number.isFinite(v)) return null;
    const set = withLevel(xo[i]!.network, delta[j++]!, zPass(i));
    const played = wayLevel(f, ways[i]!, set.network, ...band(i));
    return Number.isFinite(played) ? { network: set.network, level_db: Math.round((target - played) * 10) / 10 } : set;
  });
}
