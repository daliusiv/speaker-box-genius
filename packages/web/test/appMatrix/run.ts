/**
 * One app matrix case run the way the app runs it (#1570): each way's boxes (Checks' runWay),
 * System's sum, Apply starting point through System's own function, the sum again, and the Checks
 * list as App puts it together.
 */
import { checkIssuesOf, checkWaysOf, frontChecksOf } from "../../src/checksAll.ts";
import { runWay } from "../../src/checksRun.ts";
import { systemIssues } from "../../src/checksSystem.ts";
import type { CheckedIssue } from "../../src/checks.ts";
import { buildFindingsOf, defaultBuildWhat } from "../../src/buildCut.ts";
import { buildKind } from "../../src/buildKind.ts";
import { asBuilt, driveLabel, solveDriver, type Design } from "../../src/sim.ts";
import { canonical, setCrossover, setWayXo, setWaysXo, viewOf, wayCount } from "../../src/speaker.ts";
import { simulateSpeaker, wayExcursions, type SpeakerResult } from "../../src/speakerSim.ts";
import { crossoverPoints, halfWaysOf, passOhmsOf, plainStart, startPatches } from "../../src/startingPoint.ts";
import { matchedLevels, wayBand } from "../../src/wayLevel.ts";
import { roundNetwork, withLevel } from "../../src/crossoverPreset.ts";
import { unpackCurve } from "../../src/curveCodec.ts";
import type { Curve } from "@sbg/engine";
import type { XOS } from "./cases.ts";
import type { AppState } from "../../src/state.ts";

export interface WayRan {
  k: number;
  view: AppState;
  designs: Design[];
}

export interface Ran {
  /** The project after Apply starting point (as built for one way). */
  state: AppState;
  /** Each way's boxes, after the starting point. */
  ways: WayRan[];
  /** System's sum before and after Apply starting point (two or more ways). */
  before: SpeakerResult | null;
  after: SpeakerResult | null;
  checks: CheckedIssue[];
  /** Ways muted in System (their ids). */
  silent?: ReadonlySet<string>;
  /** Match levels after Apply starting point: the project and sum it measured, and System's patches. */
  match: { project: AppState; applied: SpeakerResult; matched: ReturnType<typeof matchedLevels> } | null;
}

/** A file's curve from its packed copy in the project (what a link carries; the matrix has no file text). */
export const packedFile =
  (s: AppState) =>
  (id: string): Curve | null => {
    const f = canonical(s).speaker.files?.[id];
    return f?.packed ? unpackCurve(f.packed).curve : null;
  };

/** System's sum, as App runs it (files from the project, `silent` ways muted). */
export const sim = (s: AppState, silent?: ReadonlySet<string>): SpeakerResult => simulateSpeaker(s, { file: packedFile(s), ...(silent ? { silent } : {}) });

/** What System does to a case beyond building it: mute a way, the Crossover card's options. */
export interface RunOpts {
  muteTop?: boolean;
  xo?: (typeof XOS)[number];
  /** The project as it is, without System's Apply starting point and Match levels (what the app shows between actions: tier T2). */
  asIs?: boolean;
}

const noMech = new Map();

export function runCase(built: AppState, opts: RunOpts = {}): Ran {
  let s = built;
  let before: SpeakerResult | null = null;
  let after: SpeakerResult | null = null;
  let silent: Set<string> | undefined;
  let match: Ran["match"] = null;
  if (opts.asIs && wayCount(canonical(s)) > 1) {
    before = sim(s);
    after = before;
  } else if (wayCount(canonical(s)) > 1) {
    const xo: NonNullable<RunOpts["xo"]> = opts.xo ?? { name: "LR4" };
    if (xo.preset) s = setCrossover(s, { preset: xo.preset });
    before = sim(s);
    if (xo.points) {
      s = setCrossover(s, {
        points: crossoverPoints(s, before).map((f) => Math.round(f * xo.points!)),
      });
      before = sim(s);
    }
    s = setWaysXo(
      s,
      startPatches(s, before, { ...plainStart(s, before), zobels: !!xo.zobels, bsc: !!xo.bsc }, (x) => sim(x)),
    );
    // Match levels, as System's button does it (matchedLevels).
    const applied = sim(s);
    const points = crossoverPoints(s, applied);
    const half = halfWaysOf(s);
    const zPass = applied.ways.map((_, i) => passOhmsOf(s, applied, i));
    const matched = matchedLevels(
      applied.f,
      applied.ways,
      canonical(s).speaker.ways,
      (i) => wayBand(i, points, applied.ways[i]!.fs, half),
      (i) => zPass[i]!,
    );
    match = { project: s, applied, matched };
    if (matched) s = setWaysXo(s, matched);
    const ways = canonical(s).speaker.ways;
    const top = ways.length - 1;
    if (xo.invert)
      s = setWaysXo(
        s,
        ways.map((w) => ({ invert: !w.invert })),
      );
    if (xo.pad) s = setWayXo(s, top, withLevel(ways[top]!.network, xo.pad, passOhmsOf(s, before, top)));
    if (xo.round)
      s = setWaysXo(
        s,
        canonical(s).speaker.ways.map((w) => ({
          network: roundNetwork(w.network, xo.round!),
        })),
      );
    if (opts.muteTop) silent = new Set([ways[top]!.id]);
    after = sim(s, silent);
  }
  const ways = Array.from({ length: wayCount(canonical(s)) }, (_, k) => {
    const r = runWay(s, k);
    return { k, view: r.view, designs: r.designs };
  });
  const lowest = viewOf(s, 0);
  const kind = buildKind(s).kind;
  const solved = solveDriver(lowest);
  const buildFindings = kind === "ib" || kind === "ob" ? [] : buildFindingsOf(asBuilt(lowest), defaultBuildWhat(lowest), noMech, solved.missing.length ? undefined : solved.values.sd_cm2);
  const systemFindings = after
    ? systemIssues({
        project: canonical(s),
        result: after,
        excursion: wayExcursions(s),
        level: { ref: false, driveText: driveLabel(s) },
      })
    : [];
  const checks = checkIssuesOf({
    stored: s,
    ways: checkWaysOf(s, ways),
    front: frontChecksOf(s, kind, noMech),
    buildFindings,
    systemFindings,
  });
  return {
    state: s,
    ways,
    before,
    after,
    checks,
    match,
    ...(silent ? { silent } : {}),
  };
}

/** What a run shows, for comparing two runs: each box's summary and the Checks lines. */
export function digestOf(r: Ran): string {
  const round = (v: unknown) => (typeof v === "number" ? Number(v.toPrecision(9)) : v);
  return JSON.stringify({
    ways: r.ways.map((w) => w.designs.map((d) => [d.design.id, d.vb_l, Object.fromEntries(Object.entries(d.result.summary).map(([k, v]) => [k, typeof v === "object" && v ? JSON.stringify(v) : round(v)]))])),
    checks: r.checks.map((c) => `${c.id} ${c.title} ${c.detail} ${c.where ?? ""}`),
    dips: r.after?.dips.map((d) => [round(d.hz), round(d.db)]) ?? null,
  });
}
