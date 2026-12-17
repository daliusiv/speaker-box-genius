/**
 * The speaker's simulation for Checks while System isn't open (#1182): System's findings
 * (checksSystem.ts) need the summed speaker, and without it the badge counted them only on System.
 * The sim takes tens of milliseconds on a phone, too long for every edit on a way's tab (#739), so
 * it runs in a Web Worker; the last result stays until the next lands, so the count doesn't flicker.
 * Without a worker it runs here.
 */
import type { Curve } from "@sbg/engine";
import { useEffect, useReducer, useRef } from "react";
import { simulateSpeaker, wayExcursions, type SpeakerResult } from "./speakerSim.ts";
import { canonical } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { WorkerRunner, type RunnerWorker } from "./workerRunner.ts";

export type SpeakerChecksSim = { result: SpeakerResult; excursion: ReturnType<typeof wayExcursions> };
/** `curves`: the project's files by id, as the page reads them; `silent`: muted ways' ids. */
export type SpeakerChecksRequest = { id: number; s: AppState; curves: Record<string, Curve | null>; silent: string[] };
export type SpeakerChecksReply = { id: number; sim: SpeakerChecksSim } | { id: number; error: string };
export type SpeakerChecksWorkerLike = RunnerWorker<SpeakerChecksRequest, SpeakerChecksReply>;

/** One request at a time: a newer one makes any reply to the older one be ignored. */
export class SpeakerChecksRunner extends WorkerRunner<SpeakerChecksRequest, "sim", SpeakerChecksSim> {
  constructor(make: () => SpeakerChecksWorkerLike | null) {
    super(make, "sim");
  }

  /** Sends the project to the worker; false when it can't go (run it here instead). */
  request(s: AppState, curves: Record<string, Curve | null>, silent: string[], ok: (r: SpeakerChecksSim) => void, fail: () => void): boolean {
    return this.send({ s, curves, silent }, ok, fail);
  }
}

/** The speaker's sim and its ways' excursions, as System works them out (no angles). */
export function speakerChecksSim(s: AppState, file: (id: string) => Curve | null, silent: ReadonlySet<string>): SpeakerChecksSim {
  return { result: simulateSpeaker(s, { file, silent, angles: [] }), excursion: wayExcursions(s) };
}

/** Does the project need the speaker's sim for Checks: two or more ways, or a way with crossover parts? */
export const needsSpeakerChecks = (s: AppState) => {
  const ways = canonical(s).speaker.ways;
  return ways.length > 1 || ways.some((w) => w.network.length > 0);
};

/**
 * Where Checks gets System's findings: System's own sim while it's shown (`systemShown`), else the
 * worker's; none when the project doesn't need them, so the count is the same whether System has
 * been opened or not (#1254).
 */
export function checksSimFrom(s: AppState, systemShown: boolean): "system" | "worker" | null {
  if (!needsSpeakerChecks(s)) return null;
  return systemShown ? "system" : "worker";
}

/** The curves the speaker's sim reads: each way's FRD and ZMA. */
export function curvesOf(s: AppState, file: (id: string) => Curve | null): Record<string, Curve | null> {
  const ids = canonical(s).speaker.ways.flatMap((w) => [w.source.frd, w.source.zma].filter((x): x is string => !!x));
  return Object.fromEntries(ids.map((id) => [id, file(id)]));
}

/** The worker's (or this page's) newest result, kept for System's first open (#1304). */
export type KeptSpeakerSim = { s: AppState; silent: string; curves: Record<string, Curve | null>; sim: SpeakerChecksSim };

/** Muted ways' ids as one key (order doesn't matter). */
export const silentKeyOf = (silent: ReadonlySet<string>) => [...silent].sort().join("|");

/**
 * The kept result is System's sim for `s` (#1304): the same project, the same muted ways, the same
 * curves (a database curve that arrived since changes the sum) and no angles (System's vertical
 * angles aren't run for Checks). System then shows it at once instead of running the whole speaker
 * on the page.
 */
export function keptSimFor(kept: KeptSpeakerSim | null, s: AppState, silent: ReadonlySet<string>, file: (id: string) => Curve | null, angles: readonly number[]): SpeakerChecksSim | null {
  if (!kept || angles.length || kept.s !== s || kept.silent !== silentKeyOf(silent)) return null;
  const now = curvesOf(s, file);
  const ids = Object.keys(now);
  if (ids.length !== Object.keys(kept.curves).length || ids.some((id) => kept.curves[id] !== now[id])) return null;
  return kept.sim;
}

const browserWorker = (): SpeakerChecksWorkerLike | null =>
  typeof Worker === "undefined" ? null : (new Worker(new URL("./speakerChecksWorker.ts", import.meta.url), { type: "module" }) as unknown as SpeakerChecksWorkerLike);

/**
 * The result already worked out for this render is still this project's: same state, same project
 * opened and the same ways silenced in System (muting a way changes the findings).
 */
export const resultIsCurrent = (
  last: { s: AppState; opened: number; silent: string } | null,
  s: AppState,
  opened: number,
  silentKey: string,
): boolean => last !== null && last.s === s && last.opened === opened && last.silent === silentKey;

/**
 * The speaker's sim for Checks while `on`, for `s`: the newest result that has landed. Runs in the
 * worker; here when there's none. `opened` counts projects opened: with no result yet for this one
 * (the app just started, or another project was opened), the first one is worked out here, before
 * the render, so the badge never shows a count without System's findings (#1301 item 5: 1 for ~5 s,
 * then 3).
 */
export function useSpeakerChecks(
  on: boolean,
  s: AppState,
  silent: ReadonlySet<string>,
  file: (id: string) => Curve | null,
  opened = 0,
  make: () => SpeakerChecksWorkerLike | null = browserWorker,
  /** Gets every result that lands, for System to reuse (#1304). */
  kept?: { current: KeptSpeakerSim | null },
): SpeakerChecksSim | null {
  const runner = useRef<SpeakerChecksRunner | null>(null);
  const last = useRef<{ s: AppState; sim: SpeakerChecksSim; opened: number; silent: string } | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  runner.current ??= new SpeakerChecksRunner(make);
  const silentKey = silentKeyOf(silent);
  if (on && (!last.current || last.current.opened !== opened)) {
    last.current = { s, sim: speakerChecksSim(s, file, silent), opened, silent: silentKey };
    if (kept) kept.current = { s, silent: silentKey, curves: curvesOf(s, file), sim: last.current.sim };
  }

  useEffect(() => {
    const r = runner.current!;
    if (!on) {
      r.cancel();
      return;
    }
    // This project's result is in already (worked out before the render).
    if (resultIsCurrent(last.current, s, opened, silentKey)) return;
    const curves = curvesOf(s, file);
    const land = (sim: SpeakerChecksSim) => {
      last.current = { s, sim, opened, silent: silentKey };
      if (kept) kept.current = { s, silent: silentKey, curves, sim };
      bump();
    };
    const here = () => land(speakerChecksSim(s, file, silent));
    if (!r.request(s, curves, [...silent], land, here)) here();
  }, [on, s, silentKey, file, opened]);

  useEffect(() => () => runner.current?.dispose(), []);
  return on ? (last.current?.sim ?? null) : null;
}
