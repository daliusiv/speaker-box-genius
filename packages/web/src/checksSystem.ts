/**
 * System's findings for Checks (#1182): the crossover gap, levels to match again, a way's network
 * problem, a hard load, sum dips, the network moving a cone more, past Xmax at the reference level,
 * and a part's rating. Worked out from the project and the speaker's simulation, so Checks counts
 * them on every tab, not only while System is open (the speaker's sim runs in a worker then,
 * speakerChecks.ts). System and Parts show their lines (IssueLine) from these.
 */
import { hardestLoad, suggestCrossovers, type Part } from "@sbg/engine";
import type { Issue, IssueAction } from "./checks.ts";
import { noCrossoverWay } from "./checksData.ts";
import { passageTunedIssues } from "./checksBuild.ts";
import { isBsc, wayEdges } from "./crossoverPreset.ts";
import { ampWOf, partsList } from "./partsList.ts";
import { lowPassOf } from "./sim.ts";
import { excursionPeakText, gapPoint, gapText, invertFixOf, usableRanges, type SpeakerResult, type wayExcursions } from "./speakerSim.ts";
import { canonical, pistonOnly, wayName } from "./speaker.ts";
import { crossoverPoints, halfWaysOf, type MadeStep } from "./startingPoint.ts";
import type { AppState } from "./state.ts";
import { loadBand, loudestWay } from "./systemCurves.ts";
import { xmaxBelowHz } from "./systemLevel.ts";

export type WayExcursion = ReturnType<typeof wayExcursions>[number];

export const kHz = (hz: number) => (hz >= 1000 ? `${Number((hz / 1000).toPrecision(2))} kHz` : `${Math.round(hz)} Hz`);

// What the ways' levels were last matched for, per speaker (its ways' ids). Kept outside System
// (#1049) so leaving it and coming back doesn't forget, and so Checks can ask on any tab.
const matchedFor = new Map<string, string>();

/** The speaker, by its ways' ids. */
export const speakerKeyOf = (project: AppState) => project.speaker.ways.map((x) => x.id).join("|");
/** What a match of the levels is for: the baffle, its diffraction and each way's source. */
export const levelSigOf = (project: AppState) => JSON.stringify([project.baffle, project.speaker.ways.map((x) => x.source)]);
/** System seen for this speaker: what it shows now counts as matched, unless it was matched before. */
export function seenInSystem(project: AppState): void {
  const key = speakerKeyOf(project);
  if (!matchedFor.has(key)) matchedFor.set(key, levelSigOf(project));
}
let matchedVersion = 0;
const matchedListeners = new Set<() => void>();
/** For useSyncExternalStore: Checks counts again when the levels are matched or the finding dismissed. */
export const subscribeMatched = (l: () => void) => {
  matchedListeners.add(l);
  return () => void matchedListeners.delete(l);
};
export const matchedSnapshot = () => matchedVersion;
export function setMatchedSig(project: AppState, sig: string): void {
  matchedFor.set(speakerKeyOf(project), sig);
  matchedVersion++;
  matchedListeners.forEach((l) => l());
}
/** Has the baffle or a way's source changed since the levels were matched? */
export const levelsStale = (project: AppState) => {
  const was = matchedFor.get(speakerKeyOf(project));
  return project.speaker.ways.length > 1 && was !== undefined && was !== levelSigOf(project);
};

/**
 * The Crossover card's optional parts asked for; `stepDb`: the step the baffle step part was last made for (several give
 * the same part). `byHand`: asked for while the parts were changed by hand, so it waits for Apply.
 */
export type WishedParts = { zobels?: boolean; bsc?: boolean; bscDb?: number; stepDb?: number; byHand?: boolean };
/** The optional parts asked for that the networks don't hold (yet), per speaker: they wait for Apply. This session only. */
const wishedParts = new Map<string, WishedParts>();
export const setWishedParts = (project: AppState, w: WishedParts) => void wishedParts.set(speakerKeyOf(project), w);
/** What still waits, given what the networks hold now: a switch the networks agree with has nothing to wait for, so a later Undo shows the parts again (#1719). */
export function wishedPartsOf(project: AppState, held: { zobels: boolean; bsc: boolean }): WishedParts {
  const w = { ...wishedParts.get(speakerKeyOf(project)) };
  if (w.zobels === held.zobels) delete w.zobels;
  if (w.bsc === held.bsc) {
    // Its step goes with it: the part there says its own; with none, the typed one is what a new part starts from.
    if (!held.bsc && w.bscDb) w.stepDb = w.bscDb;
    delete w.bsc;
    delete w.bscDb;
  }
  setWishedParts(project, w);
  return w;
}
/**
 * The parts are a starting point again (an Undo took the edits by hand back): what waited because of those edits is
 * dropped, so the switches and the Step show the parts that are there (#1732).
 */
export function settleWishedParts(project: AppState): WishedParts {
  const { stepDb } = wishedParts.get(speakerKeyOf(project)) ?? {};
  const w = stepDb === undefined ? {} : { stepDb };
  setWishedParts(project, w);
  return w;
}
/** The baffle step parts Apply made this session and the step each was made for, per speaker, newest first. */
const madeSteps = new Map<string, MadeStep[]>();
export const madeStepsOf = (project: AppState): readonly MadeStep[] => madeSteps.get(speakerKeyOf(project)) ?? [];
/** Remembers the step these networks' baffle step part was made for, so the Step stays as typed when the way's impedance changes (#1734). */
export function rememberStep(project: AppState, nets: readonly (readonly Part[])[], db: number): void {
  const part = nets.flat().find((p) => !p.off && isBsc(p));
  if (part) madeSteps.set(speakerKeyOf(project), [{ part, db }, ...madeStepsOf(project).slice(0, 19)]);
}
/** A project was opened: ways' ids repeat between projects (w1, w2…), so nothing asked for or made in the last one counts here. */
export const forgetWishedParts = () => {
  wishedParts.clear();
  madeSteps.clear();
};

/** A hard load for the amplifier: low impedance at a large phase angle (EPDR), in the speaker's band. */
export function hardLoadOf(project: AppState, result: SpeakerResult): { epdr: number; hz: number } | null {
  if (!result.zin) return null;
  // A subwoofer-only speaker: only its band (#1111).
  const [lo, hi] = loadBand(result.ways.map((w, i) => ({ role: w.role, parts: project.speaker.ways[i]?.network.length ?? 0 })), lowPassOf(project)?.freq ?? null);
  const ks = result.f.map((f, k) => (f >= lo && f <= hi ? k : -1)).filter((k) => k >= 0);
  const h = hardestLoad(ks, (k) => result.zin![k]!);
  return { epdr: h.epdr, hz: result.f[h.hz]! };
}

/** The way loudest at a hard load, the likely cause; −1 when it isn't hard. */
export function hardWayOf(result: SpeakerResult, hard: { epdr: number; hz: number } | null): number {
  return hard && hard.epdr < 2 ? loudestWay(result.f, result.ways.map((w) => w.h), hard.hz) : -1;
}

export interface SystemCheckInput {
  /** The project, canonical. */
  project: AppState;
  result: SpeakerResult;
  excursion: readonly WayExcursion[];
  /** The System charts' level: at the 2.83 V reference, and the drive as said. */
  level: { ref: boolean; driveText: string };
}

const crossover = { kind: "crossover" as const, id: "system", label: "System · Crossover" };

/** The sum dip's fix when flipping one way takes it away: that way, named. */
function invertAction(project: AppState, result: SpeakerResult, hz: number): IssueAction[] {
  const i = invertFixOf(result, hz);
  if (i === null) return [];
  const name = result.ways[i]!.name.toLowerCase();
  const inverted = canonical(project).speaker.ways[i]?.invert === true;
  return [{ id: "invert", label: inverted ? `Set the ${name} to normal` : `Invert the ${name}`, data: i }];
}

/** Every finding System makes, as Checks issues (the same ids, titles and values System shows). */
export function systemIssues(input: SystemCheckInput): Issue[] {
  const { project, result, excursion, level } = input;
  const xo = project.speaker.ways;
  // The result can lag the project by a render (a way just added or removed).
  if (result.ways.length !== xo.length) return [];
  const out: Issue[] = [];

  // A gap between two ways' usable ranges, while the point in use is in it (#1050).
  if (xo.length > 1) {
    const ranges = usableRanges(result);
    const suggested = suggestCrossovers(ranges);
    const points = crossoverPoints(project, result);
    suggested.forEach((sg, i) => {
      if (sg.overlap || !(points[i]! > ranges[i]![1] + 0.5 && points[i]! < ranges[i + 1]![0] - 0.5)) return;
      out.push({
        id: `xo_gap:${xo[i]!.id}`,
        kind: "xo_gap",
        tone: "warn",
        group: crossover,
        title: `Gap between the ${result.ways[i]!.name.toLowerCase()} and ${result.ways[i + 1]!.name.toLowerCase()}`,
        detail: gapText(result.ways[i]!.name, result.ways[i + 1]!.name, ranges[i]![1], ranges[i + 1]![0], i, points.length),
        // The two fixes System's line under the crossover has (#1345 item 4): the lower way's FRD, when
        // it runs on the box model there; and crossing at the gap's edge, which clears it.
        actions: [
          { id: "show_system", label: "Show the crossover" },
          ...(result.ways[i]!.noDataAboveHz !== null && xo[i]!.source.kind === "sim" ? [{ id: "way_files" as const, label: `Load the ${result.ways[i]!.name}'s FRD` }] : []),
          { id: "cross_at", label: `Cross at ${kHz(gapPoint(ranges, i))}`, data: gapPoint(ranges, i) },
        ],
      });
    });

    // A way that runs on the box model alone above a frequency, with no maker's FRD to take over
    // (#1345 item 6: System's hint under the way's Response row, as an issue). A dome whose whole top
    // is the piston model has its own issue (piston, checksData.ts).
    result.ways.forEach((w, i) => {
      const x = xo[i]!;
      if (w.noDataAboveHz === null || x.source.kind !== "sim" || pistonOnly(project, i)) return;
      const name = wayName(project, i);
      out.push({
        id: `model_only:${x.id}`,
        kind: "model_only",
        tone: "missing",
        group: { kind: "way", id: x.id, label: `${name} · Driver` },
        title: `Box model alone above ${kHz(w.noDataAboveHz)}`,
        detail: `Box model alone above ${kHz(w.noDataAboveHz)}: load the maker's FRD to finish.`,
        actions: [
          { id: "way_files", label: "Load FRD/ZMA…" },
          { id: "way_trace", label: "Trace from the datasheet…" },
        ],
      });
    });
  }

  if (levelsStale(project))
    out.push({
      id: "levels",
      kind: "levels",
      tone: "warn",
      group: crossover,
      title: "Levels have changed",
      detail: "The baffle, its diffraction or a way's source changed since the ways' levels were matched: match them again (System › Ways), or dismiss it there.",
      actions: [{ id: "show_system", label: "Show the crossover" }],
    });

  result.ways.forEach((w, i) => {
    if (!w.problem) return;
    out.push({ id: `xo_problem:${xo[i]!.id}`, kind: "xo_problem", tone: "warn", group: crossover, title: `${w.name}: ${w.problem.split(/[:.]/)[0]!.slice(0, 60)}`, detail: w.problem, actions: [{ id: "show_system", label: "Show the crossover" }] });
  });

  const hard = hardLoadOf(project, result);
  if (hard && hard.epdr < 2) {
    const hardWay = hardWayOf(result, hard);
    out.push({
      id: "hard_load",
      kind: "hard_load",
      tone: "warn",
      group: { kind: "crossover", id: "impedance", label: "System · Impedance" },
      title: `A hard load at ${kHz(hard.hz)}`,
      detail: `At ${kHz(hard.hz)} the amplifier sees the equivalent of ${hard.epdr.toFixed(1)} Ω (EPDR), low impedance at a large phase angle${hardWay >= 0 && result.ways.length > 1 ? `, where the ${result.ways[hardWay]!.name.toLowerCase()} is loudest` : ""}. Some amplifiers don't like that.`,
      value: { now: hard.epdr, worse: "down", text: `EPDR ${hard.epdr.toFixed(1)} Ω`, show: (v) => `${v.toFixed(1)} Ω` },
      actions: [{ id: "show_system", label: "Show the impedance" }],
    });
  }

  for (const d of result.dips)
    out.push({
      id: `sum_dip:${Math.round(d.hz)}`,
      kind: "sum_dip",
      tone: "warn",
      group: { kind: "crossover", id: "response", label: "System · Response" },
      title: `Sum dips at ${kHz(d.hz)}`,
      detail: `The sum dips ${Math.round(-d.db)} dB at ${kHz(d.hz)}, under the louder way or the response either side: usually polarity or the drivers' offsets. Try inverting one way.`,
      value: { now: -d.db, worse: "up", text: `${Math.round(-d.db)} dB`, show: (v) => `${Math.round(v)} dB` },
      actions: [...invertAction(project, result, d.hz), { id: "show_system", label: "Show the response" }],
    });

  for (const e of excursion) {
    const w = result.ways.find((r) => r.id === e.id);
    if (!w || !e.peak) continue;
    const net = xo.find((x) => x.id === e.id)?.network ?? [];
    out.push({
      id: `xo_excursion:${e.id}`,
      kind: "xo_excursion",
      tone: "warn",
      group: crossover,
      title: `${w.name}: the network makes the cone move more`,
      detail: excursionPeakText(w.name, e.peak.ratio, e.peak.hz, net),
      value: { now: e.peak.ratio, worse: "up", text: `${e.peak.ratio.toFixed(1)} ×`, show: (v) => `${v.toFixed(1)} ×` },
      actions: [{ id: "show_system", label: "Show the crossover" }],
    });
  }
  // At the reference the charts read low: the Xmax warning still comes from the drive.
  if (level.ref)
    for (const e of excursion) {
      // A way with no crossover parts yet isn't limit-checked, as in Checks: it asks for the crossover (#1178).
      if (noCrossoverWay(project, e.id)) continue;
      const hz = e.pctXmax ? xmaxBelowHz(e.f, e.pctXmax) : null;
      const w = result.ways.find((r) => r.id === e.id);
      if (hz === null || !w) continue;
      out.push({
        id: `xmax_ref:${e.id}`,
        kind: "xmax_ref",
        tone: "over",
        group: crossover,
        title: `${w.name} past Xmax at ${level.driveText}`,
        detail: `At your drive (${level.driveText}) the ${w.name} passes Xmax below ${kHz(hz)}. The charts here are at the 2.83 V reference.`,
        actions: [{ id: "show_system", label: "Show the excursion" }],
      });
    }

  // A typed part rating below what the part goes through at the amplifier's power (values as designed).
  const ampW = ampWOf(project);
  if (partsList(result, xo.map((x) => x.network), ampW, "exact").some((x) => x.under))
    out.push({
      id: "parts_rating",
      kind: "parts_rating",
      tone: "warn",
      group: { kind: "crossover", id: "parts", label: "System · Parts" },
      title: "A part's rating is too low",
      detail: `A part's rating (red) is below what it goes through at ${ampW} W. Resistors: buy at least twice the music power. Capacitors: half as much again as the peak voltage. Coils: iron cores saturate above their rated current.`,
      actions: [{ id: "show_system", label: "Show the parts list" }],
    });
  return out;
}

/**
 * Each way's passband for Checks' passage tuning (#1191): between its crossover points (typed, else
 * suggested); the lowest way from its box's F3 (`f3(k)`, the box in the speaker), the top way up to 20 kHz.
 */
export function wayPassbands(project: AppState, result: SpeakerResult, f3: (way: number) => number | null): ([number, number] | null)[] {
  if (result.ways.length !== project.speaker.ways.length) return [];
  const points = result.ways.length > 1 ? crossoverPoints(project, result) : [];
  const edges = wayEdges(points, halfWaysOf(project));
  return result.ways.map((_, i) => {
    const [lo, hi] = edges[i] ?? [null, null];
    const top = hi ?? 20000;
    const bottom = lo ?? f3(i);
    return bottom !== null && bottom < top ? [bottom, top] : null;
  });
}

/** Checks' passage-tuning rows (Build · Cabinet), with the bands from System's sum and the boxes' F3. */
export function passageIssuesOf(project: AppState, result: SpeakerResult, f3: (way: number) => number | null): Issue[] {
  const bands = wayPassbands(project, result, f3);
  return passageTunedIssues(project, (k) => bands[k] ?? null);
}

/** Way k's F3 (Hz) in its box in the speaker (else the box its view links, else its only box), from Checks' runs; null when it has none. */
export function boxF3Of(ways: readonly { k: number; view: { volume: { link?: string | null } }; designs: readonly { design: { id: string }; result: { summary: { f3: number | null } } }[] }[], project: AppState, k: number): number | null {
  const w = ways.find((x) => x.k === k);
  if (!w) return null;
  const id = project.speaker.ways[k]?.inSpeaker ?? w.view.volume.link;
  const d = w.designs.find((x) => x.design.id === id) ?? (w.designs.length === 1 ? w.designs[0] : undefined);
  return d?.result.summary.f3 ?? null;
}
