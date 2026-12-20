/**
 * The System view's Starting point and Match levels (an L-pad where a way needs one, plus a trim), as functions of the
 * project and its simulation: System's Apply button, the guides' examples and the tests all use these.
 */
import { suggestCrossovers, type Part } from "@sbg/engine";
import { matchedLevels, wayBand } from "./wayLevel.ts";
import { bscDbOf, bscPart, bscWay, halfWays, invertedWays, isBsc, isZobel, keptLevel, PRESETS, startingNetworks, zobel, type PresetId } from "./crossoverPreset.ts";
import { baffleGeometry } from "./sim.ts";
import { allWays, canonical, setCrossover, setWaysXo, type WayXo } from "./speaker.ts";
import { flatterPolarity, usableRanges, type SpeakerResult } from "./speakerSim.ts";
import type { AppState } from "./state.ts";

export type XoPatch = Partial<Omit<WayXo, "id" | "role">>;

/** A starting point: the settings the Crossover card makes the ways' parts from. */
export type Start = { preset: PresetId; points: number[]; zobels: boolean; bsc: boolean; bscDb: number };

/** The starting point as the Crossover card opens: the project's preset and points, no optional parts. */
export const plainStart = (project: AppState, result: SpeakerResult): Start => ({ preset: presetOf(project), points: crossoverPoints(project, result), zobels: false, bsc: false, bscDb: 4 });

/** Way i's bank impedance at hz (at least 1 Ω; 8 Ω for a way with none). */
export const ohmsAtOf =
  (result: SpeakerResult) =>
  (i: number, hz: number): number => {
    const z = result.ways[i]?.zBank;
    if (!z) return 8;
    const k = result.f.findIndex((f) => f >= hz);
    const v = z[k < 0 ? z.length - 1 : k]!;
    return Math.max(1, Math.hypot(v.re, v.im));
  };

/** The baffle step, as Listening shows it (#1048): for the lowest way's place on the front, else the 115 / width rule of thumb. */
export function baffleStepHzOf(project: AppState, result: SpeakerResult): number {
  const views = allWays(project);
  const baffleW = (baffleGeometry(views[0]!)?.width ?? project.baffle.width_cm / 100) || 0.2;
  // Worked out with the sum (#1304).
  return result.stepHz ?? 115 / baffleW;
}

/** Way i's bank impedance in its passband at the points in use (median magnitude): what an L-pad sees. */
export function passOhmsOf(project: AppState, result: SpeakerResult, i: number): number {
  const z = result.ways[i]?.zBank;
  if (!z) return 0;
  const [lo, hi] = wayBand(i, crossoverPoints(project, result), result.ways[i]!.fs, halfWaysOf(project));
  const m = result.f.flatMap((f, k) => (f >= lo && f <= hi ? [Math.hypot(z[k]!.re, z[k]!.im)] : [])).sort((a, b) => a - b);
  return m.length ? m[Math.floor(m.length / 2)]! : 0;
}

/** Each way's starting network for `s`, with its optional parts (baffle step on the way whose band holds it, Zobels above the lowest way). */
export function startNetworks(project: AppState, result: SpeakerResult, s: Start): Part[][] {
  const views = allWays(project);
  const ohmsAt = ohmsAtOf(result);
  const stepHz = baffleStepHzOf(project, result);
  return startingNetworks(s.preset, s.points, ohmsAt, halfWaysOf(project)).map((net, i) => {
    const out = net.slice();
    if (s.bsc && i === bscWay(stepHz, s.points) && s.points.length) {
      const b = bscPart(stepHz, s.bscDb, ohmsAt(i, stepHz));
      if (b) out.unshift(b);
    }
    if (s.zobels && i > 0) {
      const z = zobel(views[i]!.ts.re ?? 0, views[i]!.le_mh);
      if (z) out.push(z);
    }
    return out;
  });
}

/** The starting point's optional parts. */
export type OptionalParts = Pick<Start, "zobels" | "bsc" | "bscDb">;

/** Which optional parts these networks hold (Zobels above the lowest way, a baffle step part on any). */
export const holdsParts = (nets: readonly (readonly Part[])[]): Pick<OptionalParts, "zobels" | "bsc"> => ({
  zobels: nets.some((net, i) => i > 0 && net.some((p) => !p.off && isZobel(p))),
  bsc: nets.some((net) => net.some((p) => !p.off && isBsc(p))),
});

/** A baffle step part and the step (dB) it was made for. */
export type MadeStep = { part: Part; db: number };

/**
 * The optional parts the project's networks hold, so the Crossover card's switches show them after a
 * reload too and Apply starting point keeps them (#1719). `stepDb`: the step to show when the part
 * there was made for it, or when there is none. `made`: the parts made this session, newest first; one of
 * them shows the step it was made for, also when the way's impedance has changed since (#1734).
 */
export function heldParts(project: AppState, result: SpeakerResult, stepDb: number, made: readonly MadeStep[] = []): OptionalParts {
  const nets = project.speaker.ways.map((w) => w.network);
  const at = nets.findIndex((net) => net.some((p) => !p.off && isBsc(p)));
  const part = nets[at]?.find((p) => !p.off && isBsc(p));
  if (!part) return { ...holdsParts(nets), bscDb: stepDb };
  const z = ohmsAtOf(result)(at, baffleStepHzOf(project, result));
  const steps = made.filter((m) => m.part.R === part.R && m.part.L === part.L).map((m) => m.db);
  // Of several steps for this very part, the one that gives it at the present impedance.
  const bscDb = [stepDb, ...steps].find((db) => bscDbOf(part, z, db) === db) ?? steps[0] ?? bscDbOf(part, z, stepDb);
  return { ...holdsParts(nets), bscDb };
}

/**
 * Apply starting point `s`: each way's patch (network, level, polarity). Levels set by hand stay
 * (#1081). Polarity is the preset's or, given `simulate`, whichever gives the flatter sum with these
 * parts (#1175); the lowest way and a 2.5-way's second woofer keep theirs. `crossover`: the card's
 * settings that change in the same step (the sum is worked out with them).
 */
export function startPatches(project: AppState, result: SpeakerResult, s: Start, simulate?: (s: AppState) => SpeakerResult, crossover?: Record<string, unknown>): XoPatch[] {
  const xo = project.speaker.ways;
  const half = halfWaysOf(project);
  const nets = startNetworks(project, result, s);
  let inverted = invertedWays(s.preset, half, nets.length);
  let patches: XoPatch[] = nets.map((network, i) => ({ ...(xo[i] ? keptLevel(xo[i]!, network, passOhmsOf(project, result, i)) : { network, level_db: 0 }), invert: inverted[i]! }));
  if (simulate && nets.length > 1) {
    const next = setWaysXo(crossover ? setCrossover(project, crossover) : project, patches);
    inverted = flatterPolarity(simulate(next), inverted, inverted.map((_, i) => i === 0 || !!half[i]));
    patches = patches.map((p, i) => ({ ...p, invert: inverted[i]! }));
  }
  return patches;
}

/** The crossover points in use: typed ones, else the suggested ones. */
export function crossoverPoints(project: AppState, result: SpeakerResult): number[] {
  const suggested = suggestCrossovers(usableRanges(result));
  const typed = Array.isArray(project.speaker.crossover.points) ? (project.speaker.crossover.points as unknown[]) : [];
  return suggested.map((sg, i) => (typeof typed[i] === "number" && (typed[i] as number) > 20 ? (typed[i] as number) : sg.hz));
}

/** The chosen starting-point preset (LR4 when none is set). */
export function presetOf(project: AppState): PresetId {
  const c = project.speaker.crossover;
  return PRESETS.some((p) => p.id === c?.preset) ? (c!.preset as PresetId) : "LR4";
}

/** Apply starting point as the Crossover card opens (plainStart), with System's polarity when `simulate` is given. */
export function startingPatches(project: AppState, result: SpeakerResult, simulate?: (s: AppState) => SpeakerResult): XoPatch[] {
  return startPatches(project, result, plainStart(project, result), simulate);
}

/** The project's 2.5-way second woofers (crossoverPreset.ts halfWays). */
export function halfWaysOf(project: AppState): boolean[] {
  return halfWays(canonical(project).speaker.ways.map((w) => w.role));
}

/** A way's matched network (its L-pad) and trim; null for a way that can't be measured. */
type LevelPatch = { network: Part[]; level_db: number } | null;

/**
 * Levels that bring every way to the least sensitive one's passband level (null for a way that
 * can't be measured): System's Match levels itself (wayLevel.ts matchedLevels: each way measured with
 * its own L-pad taken out, a cut made an L-pad + trim), so the guides' examples are what the button
 * gives. It used to set trims only, measured through a band-pass's own gain-fix pad, and came out up
 * to 1 dB off in balance and 6 dB overall (#1591).
 *
 * With coils heated by the drive a way turned down also runs cooler, which moves its level again
 * (#1866): given `simulate`, the matched speaker is simulated and matched again until nothing moves.
 */
export function levelPatches(project: AppState, result: SpeakerResult, simulate?: (s: AppState) => SpeakerResult): LevelPatch[] {
  let patches = matchOnce(project, result);
  if (!simulate || canonical(project).settings.coilMode !== "heated") return patches;
  const seen = [JSON.stringify(patches)];
  for (let pass = 0; pass < MATCH_PASSES && patches.some((p) => p); pass++) {
    const s = setWaysXo(project, patches);
    patches = matchOnce(s, simulate(s));
    const key = JSON.stringify(patches);
    const at = seen.indexOf(key);
    // Settled; or two pads take turns, each as level as the other (rounded values): always the same
    // one of them, so a second press keeps it.
    if (at >= 0) return JSON.parse(seen.slice(at).sort()[0]!) as typeof patches;
    seen.push(key);
  }
  return patches;
}

/** Passes of Match levels with heated coils; they settle in a few. */
const MATCH_PASSES = 10;

function matchOnce(project: AppState, result: SpeakerResult): LevelPatch[] {
  const points = crossoverPoints(project, result);
  const ways = canonical(project).speaker.ways;
  const half = halfWaysOf(project);
  const matched = matchedLevels(result.f, result.ways, ways, (i) => wayBand(i, points, result.ways[i]!.fs, half), (i) => passOhmsOf(project, result, i));
  return matched ?? result.ways.map(() => null);
}
