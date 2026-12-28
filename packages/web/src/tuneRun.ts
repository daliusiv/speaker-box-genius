/**
 * One crossover tune at a time, in a Web Worker (on the page in short slices where there is none), for
 * at most `TUNE_CAP_S` seconds: at the cap or on Stop the best found so far is the answer.
 */
import { tuneSteps, type TuneInput, type TuneResult } from "@sbg/engine";

/** The longest a tune runs (s). */
export const TUNE_CAP_S = 10;

export type TuneMessage = { best: TuneResult } | { done: true } | { error: string };

export interface TuneHandlers {
  /** Whole seconds used so far, as they pass. */
  seconds: (s: number) => void;
  /** The answer and the time it took (ms); null: stopped before there was one. */
  done: (best: TuneResult | null, ms: number) => void;
  error: (message: string) => void;
}

export interface TuneRun {
  /** Ends it now with the best so far (`done` is called). */
  stop: () => void;
  /** Ends it with no answer: nothing is called any more. */
  cancel: () => void;
}

export interface TuneRunOptions {
  /** Makes the worker; null: run on the page (tests, an old browser). */
  worker?: (() => Worker) | null;
  capMs?: number;
  now?: () => number;
}

const makeWorker = () => new Worker(new URL("./tuneWorker.ts", import.meta.url), { type: "module" });

export function startTune(input: TuneInput, h: TuneHandlers, opts: TuneRunOptions = {}): TuneRun {
  const now = opts.now ?? (() => performance.now());
  const cap = opts.capMs ?? TUNE_CAP_S * 1000;
  const t0 = now();
  let best: TuneResult | null = null;
  let over = false;
  let worker: Worker | null = null;
  let slice: ReturnType<typeof setTimeout> | undefined;
  let shown = 0;
  const clock = setInterval(() => {
    const ms = now() - t0;
    if (ms >= cap) return finish();
    const s = Math.floor(ms / 1000);
    if (s !== shown) h.seconds((shown = s));
  }, 100);
  const end = (): boolean => {
    if (over) return false;
    over = true;
    clearInterval(clock);
    clearTimeout(slice);
    worker?.terminate();
    worker = null;
    return true;
  };
  const finish = () => void (end() && h.done(best, Math.min(cap, now() - t0)));
  const fail = (message: string) => void (end() && h.error(message));

  const onPage = () => {
    const steps = tuneSteps(input);
    const run = () => {
      if (over) return;
      const from = now();
      try {
        while (now() - from < 30) {
          const n = steps.next();
          if (n.done) {
            best = n.value;
            return finish();
          }
          best = n.value.best ?? best;
          if (now() - t0 >= cap) return finish();
        }
      } catch (e) {
        return fail((e as Error).message);
      }
      slice = setTimeout(run, 0);
    };
    slice = setTimeout(run, 0);
  };

  const make = opts.worker === undefined ? (typeof Worker === "undefined" ? null : makeWorker) : opts.worker;
  try {
    worker = make ? make() : null;
    if (worker) {
      let heard = false;
      worker.onmessage = (e: MessageEvent<TuneMessage>) => {
        heard = true;
        if (over) return;
        if ("best" in e.data) best = e.data.best;
        else if ("done" in e.data) finish();
        else fail(e.data.error);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        if (over) return;
        worker?.terminate();
        worker = null;
        // Its file never loaded: do the work here. Else it broke on the way.
        if (heard) fail("The tune stopped unexpectedly.");
        else onPage();
      };
      worker.postMessage(input);
    }
  } catch {
    worker?.terminate();
    worker = null;
  }
  if (!worker) onPage();
  return { stop: finish, cancel: () => void end() };
}
