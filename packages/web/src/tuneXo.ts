/**
 * The Crossover card's goals and what the tuner (engine xoTune.ts) needs from the project: each way
 * before its network, where it sits, the band its levels are matched in, and the points to keep to.
 */
import { padAt, throughNetwork, tuneDirections, tuneGrid, type Curve, type Part, type Series, type TuneGoal, type TuneInput, type TuneResult } from "@sbg/engine";
import { invertedWays, padLevel, typedPoints } from "./crossoverPreset.ts";
import { allWays, canonical, setWaysXo, speakerDesign, WAY_KEYS } from "./speaker.ts";
import { coneOf, spreadFromFiles } from "./speakerDirectivity.ts";
import { inputFilter, type SpeakerResult } from "./speakerSim.ts";
import { crossoverPoints, halfWaysOf, levelPatches, padAllowed, passOhmsOf, presetOf, snapOf, type XoPatch } from "./startingPoint.ts";
import type { AppState } from "./state.ts";
import { wayBand } from "./wayLevel.ts";

export type GoalId = TuneGoal | "textbook";

/** The goals as the Crossover card lists them, each with its line in the menu and in Help. */
export const GOALS: { id: GoalId; label: string; line: string }[] = [
  { id: "balanced", label: "Balanced", line: "Even on the tweeter axis and across the seats, with an easy load" },
  { id: "flat", label: "Flattest on axis", line: "The flattest response at the listening point" },
  { id: "wide", label: "Wide sweet spot", line: "The same balance across the seats, not only in the middle" },
  { id: "even", label: "Even off axis", line: "What goes to the sides changes smoothly with frequency" },
  { id: "amp", label: "Easy on the amplifier", line: "No hard spots in the impedance and its phase" },
  { id: "textbook", label: "Textbook only", line: "The filter type's parts as they are, no tuning" },
];
export const goalLabel = (id: GoalId): string => GOALS.find((g) => g.id === id)!.label;

/** The project's goal; a project from before goals, or with one this version doesn't know, is Textbook only (nothing changes in it). */
export function goalOf(project: AppState): GoalId {
  const g = project.speaker.crossover.goal;
  return GOALS.some((x) => x.id === g) ? (g as GoalId) : "textbook";
}

/** The lowest impedance the tune may reach (Ω) until one is typed: 80 % of a 4 Ω rating. */
export const DEFAULT_MIN_Z = 3.2;
export const MIN_Z_RANGE = [1, 16] as const;
/** The lowest impedance typed (Ω), or undefined for the default. */
export function typedMinZ(project: AppState): number | undefined {
  const z = project.speaker.crossover.minZ;
  return typeof z === "number" && z >= MIN_Z_RANGE[0] && z <= MIN_Z_RANGE[1] ? z : undefined;
}

/** The slope a tune aims at (dB an octave) that is typed, or undefined for flat. */
export const TILT_RANGE = [-3, 3] as const;
export function typedTilt(project: AppState): number | undefined {
  const t = project.speaker.crossover.tilt;
  return typeof t === "number" && t >= TILT_RANGE[0] && t <= TILT_RANGE[1] ? t : undefined;
}

/** The band a tune judges the response in, as typed (Hz); undefined on a side: automatic. */
export const JUDGE_RANGE = [20, 20000] as const;
export function typedJudge(project: AppState): [number | undefined, number | undefined] {
  const raw = project.speaker.crossover.judge;
  const at = (v: unknown) => (typeof v === "number" && v >= JUDGE_RANGE[0] && v <= JUDGE_RANGE[1] ? v : undefined);
  return Array.isArray(raw) ? [at(raw[0]), at(raw[1])] : [undefined, undefined];
}

/** Judged where it isn't typed: from where the lowest way is out of its box's roll-off up to 15 kHz, or where the top way's data ends. */
export function autoJudge(result: SpeakerResult, points: readonly number[]): [number, number] {
  const top = result.ways[result.ways.length - 1]!;
  // A lowest way known by a file only: from where that starts (below it the curve is the file's end carried on).
  const lo = Math.max(Math.min(Math.max(100, 2 * (result.ways[0]?.fs ?? 50)), (points[0] ?? 1000) / 2), Math.min(result.ways[0]?.noDataBelowHz ?? 0, points[0] ?? 1000));
  const hi = Math.min(15000, top.spliceHz === null && top.noDataAboveHz ? top.noDataAboveHz : 15000);
  return [lo, hi];
}

/** The judged band in use. `wide`: its ends are at least an octave apart; until they are, nothing is tuned. */
export function judgedBand(project: AppState, result: SpeakerResult, points: readonly number[] = crossoverPoints(project, result)): { range: [number, number]; wide: boolean } {
  const typed = typedJudge(project);
  const auto = autoJudge(result, points);
  const range: [number, number] = [typed[0] ?? auto[0], typed[1] ?? auto[1]];
  return { range, wide: typed.every((v) => v === undefined) || range[1] >= 2 * range[0] * 0.999 };
}

/** The line the speaker's response is tuned to (dB on `result.f`, NaN outside the judged band): the tilt through the response's own mean there. Null: no response, or no band to judge it in. */
export function sumTarget(project: AppState, result: SpeakerResult): Float64Array | null {
  const { range, wide } = judgedBand(project, result);
  if (!result.sum || !wide) return null;
  const tilt = typedTilt(project) ?? 0;
  const slope = result.f.map((f) => (f >= range[0] && f <= range[1] ? tilt * Math.log2(f / 1000) : NaN));
  const off = result.sum.flatMap((z, k) => (Number.isFinite(slope[k]!) ? [20 * Math.log10(Math.hypot(z.re, z.im) + 1e-12) - slope[k]!] : []));
  if (off.length < 2) return null;
  const mean = off.reduce((a, b) => a + b, 0) / off.length;
  return Float64Array.from(slope, (v) => v + mean);
}

/** A typed point holds to 5 %; a suggested one may move 15 %. */
const HOLD = Math.log2(1.05);
const LEEWAY = Math.log2(1.15);

/**
 * The tuner's input: `project` simulated as `result` (its networks don't matter), and `start`, the
 * textbook starting point's patches. `file`: the project's curves, for ways with polar files.
 */
export function tuneInput(project: AppState, result: SpeakerResult, start: readonly XoPatch[], goal: TuneGoal, file: (id: string) => Curve | null, exact = false): TuneInput {
  const points = crossoverPoints(project, result);
  const typed = typedPoints(canonical(project).speaker.crossover.points, points.length);
  const at = points.map((hz, i): PlayedPoint => ({ hz, octaves: typed[i] === undefined ? LEEWAY : HOLD }));
  return { ...inputAt(project, result, at, goal, file), start: start.map((p) => ({ network: p.network ?? [], invert: !!p.invert })), ...(exact ? { exact } : {}) };
}

/** Where two neighbouring ways hand over (Hz), and how far a tune may move that (octaves). */
interface PlayedPoint {
  hz: number;
  octaves: number;
}

/** All of a tune's input but the parts it starts from, with the ways handing over at `at`. */
function inputAt(project: AppState, result: SpeakerResult, at: readonly PlayedPoint[], goal: TuneGoal, file: (id: string) => Curve | null): Omit<TuneInput, "start"> {
  const s = canonical(project);
  const xo = s.speaker.ways;
  const views = allWays(s);
  const points = at.map((p) => p.hz);
  const half = halfWaysOf(project);
  const { f } = result;
  const grid = tuneGrid(f).map((k) => f[k]!);
  const dirs = tuneDirections(goal);
  const usable = result.ways.map((w, i) => !!w.source && !!w.h && result.inputs.some((x) => x.way === i));
  const ways = result.ways.map((w, i): TuneInput["ways"][number] => {
    const placed = result.inputs.find((x) => x.way === i)?.input;
    const n = views[i]!.drivers;
    const radius_m = Math.sqrt(coneOf(w) / Math.PI) / 100;
    const offAxis = xo[i]!.source.offAxis;
    return {
      source: usable[i] ? w.source : null,
      zBank: w.zBank,
      ...(w.bankGain ? { bankGain: w.bankGain } : {}),
      input: inputFilter(views[i]!, speakerDesign(views[i]!, xo[i]!.inSpeaker)?.id ?? "", f),
      drivers: placed?.drivers ?? [],
      share: n > 2 ? n / 2 : 1,
      includesTiming: placed?.includesTiming ?? false,
      radius_m,
      polar: usable[i] && offAxis ? spreadFromFiles(grid, offAxis, file, radius_m, dirs) : null,
      band: wayBand(i, points, w.fs, half),
      zPass: passOhmsOf(project, result, i, points),
      keepPolarity: i === 0 || !!half[i],
      highPass: i > 0 && !half[i] ? points[i - 1]! : null,
      // Next to a way that can't be worked out there is nothing to fit this one to: it keeps the textbook's parts.
      ...(usable[i] && (usable[i - 1] === false || usable[i + 1] === false) ? { fixed: true } : {}),
    };
  });
  const crossings = at.flatMap((p, i) => (half[i + 1] ? [] : [{ lower: lowerOf(i, half), upper: i + 1, ...p }]));
  return {
    f,
    ways,
    crossings,
    listening: result.listening,
    baffle_m: result.baffle.width_cm / 100,
    range: judgedBand(project, result, points).range,
    ...(typedTilt(project) ? { tilt_db_oct: typedTilt(project)! } : {}),
    // Where a way that can't be worked out would play isn't judged: the others aren't bent to fill its place.
    skip: usable.flatMap((ok, i): [number, number][] => (ok ? [] : [[i > 0 ? points[i - 1]! / 1.5 : 0, i < usable.length - 1 ? points[i]! * 1.5 : Infinity]])),
    goal,
    minZ: typedMinZ(project) ?? DEFAULT_MIN_Z,
    pad: padAllowed(project),
    rg: s.settings.rg > 0 ? s.settings.rg : 0,
    ...(snapOf(project) ? { series: snapOf(project)! } : {}),
  };
}

/** The way below point i: a 2.5-way's first woofer plays up to the point above the second. */
function lowerOf(i: number, half: readonly boolean[]): number {
  while (half[i]) i--;
  return i;
}

/**
 * Where two ways' levels (dB, on f) hand over from the lower to the upper: of the places the upper one takes the
 * lead, the one with the least of either way on the other's side of it. Only where the pair plays (within 20 dB of
 * its loudest) counts, so two curves meeting far down in the bass don't. Null: neither takes over from the other.
 */
export function handover(f: readonly number[], lower: ArrayLike<number>, upper: ArrayLike<number>): number | null {
  const ks = f.flatMap((x, k) => (x >= 50 && x <= 20000 && Number.isFinite(lower[k]! + upper[k]!) ? [k] : []));
  const top = Math.max(...ks.map((k) => Math.max(lower[k]!, upper[k]!)));
  const lead = ks.map((k) => upper[k]! - lower[k]!);
  const over = ks.map((k, j) => (Math.max(lower[k]!, upper[k]!) > top - 20 ? lead[j]! : 0));
  // How far each way leads on the wrong side of a hand-over at point j; at the first one the upper way leads everywhere.
  let wrong = over.reduce((a, d) => a + Math.max(0, -d), 0);
  const always = wrong;
  let least = Infinity;
  let at: number | null = null;
  for (let j = 1; j < ks.length; j++) {
    wrong += over[j - 1]!;
    const [a, b] = [lead[j - 1]!, lead[j]!];
    if (!(a < 0 && b >= 0) || wrong >= least) continue;
    least = wrong;
    at = f[ks[j - 1]!]! * (f[ks[j]!]! / f[ks[j - 1]!]!) ** (a / (a - b));
  }
  const never = wrong + (over.at(-1) ?? 0);
  return least < Math.min(always, never) ? at : null;
}

/**
 * Where the ways hand over with the parts that are there, once their levels are matched: an imported or hand-made
 * crossover needn't cross at the card's points. A pair that doesn't hand over (one leads everywhere, a way can't be
 * worked out, a 2.5-way's two woofers) has the card's point, and so has one that would come out below the pair under it.
 */
export function playedPoints(project: AppState, result: SpeakerResult): PlayedPoint[] {
  const { f } = result;
  const card = crossoverPoints(project, result);
  const half = halfWaysOf(project);
  const xo = canonical(project).speaker.ways;
  const levels = result.ways.map((w, i) => (w.source ? throughNetwork(f, w.source, w.zBank, xo[i]!.network).map((z, k) => 20 * Math.log10(Math.hypot(z.re, z.im) * (w.bankGain?.[k] ?? 1) + 1e-12)) : null));
  let at = card.map((hz): PlayedPoint => ({ hz, octaves: LEEWAY }));
  // The bands the levels are matched in hang on the points and the points on the levels: a few rounds settle them.
  for (let round = 0; round < 6; round++) {
    const points = at.map((p) => p.hz);
    const matched = levels.map((y, i) => {
      if (!y) return null;
      const [lo, hi] = wayBand(i, points, result.ways[i]!.fs, half);
      const band = y.filter((_, k) => f[k]! >= lo && f[k]! <= hi);
      const mean = band.reduce((a, b) => a + b, 0) / band.length;
      return Number.isFinite(mean) ? y.map((v) => v - mean) : null;
    });
    const next: PlayedPoint[] = [];
    card.forEach((hz, i) => {
      const [a, b] = [matched[lowerOf(i, half)], matched[i + 1]];
      const hand = half[i + 1] || !a || !b ? null : handover(f, a, b);
      next.push(hand !== null && hand > (next[i - 1]?.hz ?? 0) ? { hz: hand, octaves: HOLD } : { hz, octaves: LEEWAY });
    });
    const settled = next.every((p, i) => Math.abs(Math.log2(p.hz / at[i]!.hz)) < 0.01);
    at = next;
    if (settled) break;
  }
  return at.every((p, i) => i === 0 || p.hz > at[i - 1]!.hz) ? at : card.map((hz) => ({ hz, octaves: LEEWAY }));
}

/** What a tune of the parts that are there aims at beyond its goal, where it isn't what the project says. */
export interface PartsTarget {
  /** dB an octave; left out: flat. */
  tilt?: number;
  /** The judged band (Hz); null on a side: today's automatic end. */
  judge?: readonly [number | null, number | null];
  series?: Series;
}

/**
 * The tuner's input for the parts that are there: `project` simulated as `result`, as it is. Each way starts with
 * its own parts (a locked one keeps its values), level and polarity, and that crossover is what has to be beaten.
 */
export function partsInput(project: AppState, result: SpeakerResult, goal: TuneGoal, file: (id: string) => Curve | null, target: PartsTarget = {}): TuneInput {
  const input = inputAt(project, result, playedPoints(project, result), goal, file);
  const [lo, hi] = target.judge ?? [null, null];
  return {
    ...input,
    mode: "parts",
    start: canonical(project).speaker.ways.map((w) => ({ network: w.network, invert: w.invert, level_db: w.level_db })),
    range: [lo ?? input.range[0], hi ?? input.range[1]],
    ...(target.tilt ? { tilt_db_oct: target.tilt } : {}),
    ...(target.series ? { series: target.series } : {}),
  };
}

/**
 * A tune of the parts that are there as the ways' patches, or null when nothing beat them. Levels are the tuner's;
 * with coils heated by the drive they are matched once more, between the points the ways hand over at and along the target's tilt.
 */
export function partsPatches(project: AppState, result: SpeakerResult, best: TuneResult, simulate: (s: AppState) => SpeakerResult, { series, tilt = typedTilt(project) }: PartsTarget = {}): XoPatch[] | null {
  if (!best.improved) return null;
  const patches = best.networks.map((network, i): XoPatch => (result.ways[i]?.h ? { network, level_db: best.levels_db[i]!, invert: best.invert[i]! } : {}));
  if (canonical(project).settings.coilMode !== "heated") return patches;
  const next = setWaysXo(project, patches);
  const points = playedPoints(project, result).map((p) => p.hz);
  const levels = levelPatches(next, simulate(next), simulate, { points, ...(series ? { series } : {}), ...(tilt ? { tilt } : {}) });
  return patches.map((p, i) => (levels[i] ? { ...p, ...levels[i] } : p));
}

/**
 * What the tuner works from. Coils heated by the drive take their temperature from what each way gets, so the
 * speaker is simulated again with the textbook parts in: without them every way runs full range and far hotter
 * than it will, and the impedances the tune sizes for are wrong. Cold or fixed coils: `result` as it is.
 */
export function tuneBasis(project: AppState, result: SpeakerResult, start: readonly XoPatch[], simulate: (s: AppState) => SpeakerResult): SpeakerResult {
  if (canonical(project).settings.coilMode !== "heated") return result;
  const hot = simulate(setWaysXo(project, start));
  return hot.ways.length === result.ways.length ? hot : result;
}

/** Did a tune end under the project's Lowest impedance, as the line shows both? */
export const underLimit = (project: AppState, best: TuneResult): boolean => Number(best.after.minZ.toFixed(1)) < (typedMinZ(project) ?? DEFAULT_MIN_Z);

/**
 * Build crossover's second step when its tune (`patches`, `best`) ended under the Lowest impedance (#1973): Tune parts on
 * what it built. Null: the limit is met, or there is nothing there to tune.
 */
export function limitStep(project: AppState, best: TuneResult, patches: readonly XoPatch[], file: (id: string) => Curve | null, simulate: (s: AppState) => SpeakerResult): { input: TuneInput; end: (more: TuneResult | null) => { best: TuneResult; patches: XoPatch[] } } | null {
  const goal = goalOf(project);
  if (goal === "textbook" || !underLimit(project, best)) return null;
  const there = setWaysXo(project, patches);
  const result = simulate(there);
  if (partsIdle(there, result)) return null;
  return {
    input: partsInput(there, result, goal, file),
    // Kept only when it brings the impedance up; the figures from before stay the starting point's.
    end: (more) => {
      const next = more && tuneWorked(more) && more.after.minZ > best.after.minZ ? partsPatches(there, result, more, simulate) : null;
      return next ? { best: { ...more!, before: best.before }, patches: patches.map((p, i) => ({ ...p, ...next[i] })) } : { best, patches: [...patches] };
    },
  };
}

/** Why Tune parts can't run on the parts that are there, or null. */
export function partsIdle(project: AppState, result: SpeakerResult): string | null {
  const free = canonical(project).speaker.ways.flatMap((w) => w.network.filter((p, k) => !p.off && !inPad(w.network, k)));
  if (!free.length) return "No parts to tune yet";
  if (free.every((p) => p.lock)) return "Every part is locked";
  if (goalOf(project) === "textbook") return "Pick a goal other than Textbook only first";
  if (result.ways.filter((w) => w.source && w.h).length < 2) return "Two ways need a response first";
  return judgedBand(project, result).wide ? null : JUDGE_TOO_NARROW;
}
export const JUDGE_TOO_NARROW = "Judged to must be at least an octave above Judged from";

/** Is part `k` one of the way's L-pad resistors? Match levels makes those: a tune sets them, and they can't be locked. */
export function inPad(network: readonly Part[], k: number): boolean {
  const at = padAt(network);
  return at >= 0 && (k === at || k === at + 1);
}

/** Did the tune give figures that can be shown? Not when a curve it was given has no number in it. */
export const tuneWorked = (best: TuneResult): boolean => [best.after.onAxis_pm, best.after.window_pm, best.after.minZ, best.before.onAxis_pm, best.before.window_pm].every(Number.isFinite) && best.networks.every((n) => n.every((p) => [p.R, p.L, p.C, p.rL].every((v) => v === undefined || Number.isFinite(v))));

/**
 * The tuned crossover as the ways' patches, at the levels Match levels gives them: the tuner sets those
 * already; with coils heated by the drive they move once more, as each way then runs at another level.
 * A way that couldn't be worked out keeps what the starting point gave it.
 */
export function tunedPatches(project: AppState, result: SpeakerResult, start: readonly XoPatch[], best: TuneResult, simulate: (s: AppState) => SpeakerResult): XoPatch[] {
  const patches = best.networks.map((network, i): XoPatch => (result.ways[i]?.h ? { network, level_db: best.levels_db[i]!, invert: best.invert[i]! } : start[i]!));
  const next = setWaysXo(project, patches);
  const tilt = typedTilt(project);
  const levels = levelPatches(next, simulate(next), simulate, tilt ? { tilt } : {});
  return patches.map((p, i) => (levels[i] ? { ...p, ...levels[i] } : p));
}

const pm = (v: number) => `±${v.toFixed(1)}`;

/** The line under Build crossover after a tune: what it was for, before → after, and what's in it. */
export function tunedLine(goal: TuneGoal, result: SpeakerResult, best: TuneResult, parts: number, project: AppState, from: "textbook" | "parts" = "textbook"): string {
  const { before: a, after: b } = best;
  const change = (x: number, y: number) => (best.improved ? `${pm(x)} → ${pm(y)} dB` : `${pm(y)} dB`);
  const left = result.ways.filter((w) => !w.h).map((w) => w.name.toLowerCase());
  const xo = canonical(project).speaker.ways;
  const estimated = (goal === "wide" || goal === "even") && result.ways.some((w, i) => w.h && !xo[i]!.source.offAxis);
  return [
    ...(best.improved || from === "parts" ? [] : ["the starting point was already the best found"]),
    `on axis ${change(a.onAxis_pm, b.onAxis_pm)}`,
    `listening window ${change(a.window_pm, b.window_pm)}${estimated ? " (estimated off axis)" : ""}`,
    `lowest impedance ${b.minZ.toFixed(1)} Ω${from === "textbook" && underLimit(project, best) ? `, under your ${typedMinZ(project) ?? DEFAULT_MIN_Z} Ω` : ""}`,
    `${parts} parts`,
    ...(left.length ? [`${left.join(" and ")} left out: no response yet`] : []),
  ].reduce((t, x, i) => (i ? `${t} · ${x}` : `${from === "textbook" ? `Tuned for ${goalLabel(goal)}` : best.improved ? `Parts tuned for ${goalLabel(goal)}` : `Nothing better found for ${goalLabel(goal)}, the parts stay as they are`}: ${x}`), "") + ".";
}

/** The toast after a build: the levels it set and any polarity that isn't the filter type's usual one; after Tune parts, any that isn't the one it had. */
export function tunedToast(goal: TuneGoal, project: AppState, result: SpeakerResult, patches: readonly XoPatch[], improved: boolean, from: "textbook" | "parts" = "textbook"): string {
  if (from === "parts" && !improved) return `Nothing better found for ${goalLabel(goal)}: the parts stay as they are.`;
  const usual = from === "parts" ? canonical(project).speaker.ways.map((w) => w.invert) : invertedWays(presetOf(project), halfWaysOf(project), patches.length);
  const ways = patches.flatMap((p, i) => {
    if (!result.ways[i]?.h) return [];
    const net = p.network!;
    const db = Math.round((padLevel(net, passOhmsOf(project, result, i)) + p.level_db!) * 10) / 10;
    const said = [
      ...(Math.abs(db) >= 0.5 ? [`${db < 0 ? "−" : "+"}${Math.abs(db).toFixed(1)} dB${padAt(net) >= 0 ? " with an L-pad" : ""}`] : []),
      ...(!!p.invert !== usual[i] ? [`polarity ${p.invert ? "inverted" : "normal"}`] : []),
    ];
    return said.length ? [`${result.ways[i]!.name} ${said.join(", ")}.`] : [];
  });
  const head = from === "parts" ? `Parts tuned for ${goalLabel(goal)}.` : improved ? `Crossover built and tuned for ${goalLabel(goal)}.` : `Crossover built. The starting point was already the best found for ${goalLabel(goal)}.`;
  return [head, ...ways].join(" ");
}

/** What a tuned result was worked out for: the ways, their boxes and places, the baffle, the input filters and, with coils heated by it, the drive. Its figures hold while this stays the same: a part's lock, or which opening of the project it is (`volume.openedAs`), changes nothing in them, nor does a frame size that moves no driver (`driverFrame_mm` 0: the places it was saved with). */
export function tunedFor(project: AppState): string {
  const s = canonical(project);
  const plain = (key: string, v: unknown) => (key === "lock" || key === "openedAs" || (key === "driverFrame_mm" && !v) ? undefined : v);
  return JSON.stringify([s.speaker.ways, s.speaker.others, s.speaker.listening, s.speaker.cabinet, s.baffle, s.eq, s.highPass, s.settings, s.settings.coilMode === "heated" ? s.power : null, WAY_KEYS.map((k) => s[k])], plain);
}
