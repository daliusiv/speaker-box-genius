/**
 * A way's level in its band as the speaker plays it: the source through its network, so what the
 * network itself takes away (the coils' DCR, a baffle step part's shelf, a band-pass's own gain)
 * counts. Match levels, the crossover tuner and the guides' examples measure with this (#1131):
 * measured before the network, an 8" woofer behind 2.7 Ω of coils read about 3 dB hotter than it
 * plays. A way of two or more drivers counts them all (`bankGain`, #1713): read as one driver, a
 * pair came out 6 dB too loud.
 */
import { ladderNetlist, solveCircuit } from "./circuit/mna.ts";
import { ladder, type Part } from "./circuit/parts.ts";
import type { Complex } from "./complex.ts";
import { bandLevel, matchLevels } from "./system.ts";
import { withLevel, withoutPad, type Series } from "./xoParts.ts";

/** What a way's level is read from. */
export interface LevelSource {
  source: readonly Complex[] | null;
  zBank: readonly Complex[] | null;
  bankGain?: readonly number[];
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
 * `pad: false` (the Crossover card's L-pad switch, off): no resistors, every cut is a trim. `series`: the
 * values the pads' resistors land on. `aim`: how far each way's level is to sit from the others' (dB), for a
 * response that isn't meant to be flat; left out: all level.
 */
export function matchedLevels(
  f: readonly number[],
  ways: readonly LevelSource[],
  xo: readonly ({ network: readonly Part[] } | undefined)[],
  band: (i: number) => [number, number],
  zPass: (i: number) => number,
  pad = true,
  series: Series = "E24",
  aim?: readonly number[],
): ({ network: Part[]; level_db: number } | null)[] | null {
  const levels = ways.map((w, i) => (xo[i] ? wayLevel(f, w, withoutPad(xo[i]!.network), ...band(i)) - (aim?.[i] ?? 0) : NaN));
  const ok = levels.filter((v) => Number.isFinite(v));
  if (ok.length < 2) return null;
  const delta = matchLevels(ok);
  const target = Math.min(...ok);
  let j = 0;
  return levels.map((v, i) => {
    if (!Number.isFinite(v)) return null;
    const by = delta[j++]!;
    if (!pad) return { network: withoutPad(xo[i]!.network), level_db: Math.round(by * 10) / 10 + 0 };
    const set = withLevel(xo[i]!.network, by, zPass(i), series);
    const played = wayLevel(f, ways[i]!, set.network, ...band(i));
    return Number.isFinite(played) ? { network: set.network, level_db: Math.round((target + (aim?.[i] ?? 0) - played) * 10) / 10 + 0 } : set;
  });
}
