/**
 * Impulse and step response for the time chart. Boxes take tens of milliseconds and are worked out
 * here at once; an open baffle's edge-diffraction model takes seconds over the ~1,000 frequencies
 * to 20 kHz, so open baffles go to a Web Worker and join the chart when they
 * land. The page never waits on them: a phone used to freeze on this chart, and as the chart is
 * remembered it froze again on every visit. Without a worker everything runs here.
 */
import { useEffect, useReducer, useRef } from "react";
import { transientsOf, type Design, type Transient, solveDriver } from "./sim.ts";
import type { AppState } from "./state.ts";
import { WorkerRunner, type RunnerWorker } from "./workerRunner.ts";

type SolveResult = ReturnType<typeof solveDriver>;

/** What transientsOf reads of a design (the charts' results stay behind). */
export type SlimDesign = Pick<Design, "label" | "color" | "dash" | "compare" | "design">;
export type TransientsRequest = { id: number; s: AppState; solved: SolveResult; designs: SlimDesign[] };
export type TransientsReply = { id: number; transients: Transient[] } | { id: number; error: string };

export type TransientWorkerLike = RunnerWorker<TransientsRequest, TransientsReply>;

const slim = (d: Design): SlimDesign => ({ label: d.label, color: d.color, ...(d.dash ? { dash: d.dash } : {}), compare: d.compare, design: d.design });
const slow = (d: Design) => d.design.kind === "ob";

/** The designs' transients in the designs' order, from those worked out so far. */
export function inOrder(designs: Design[], parts: Transient[][]): Transient[] {
  const by = new Map(parts.flat().map((t) => [t.label, t]));
  return designs.flatMap((d) => (by.has(d.label) ? [by.get(d.label)!] : []));
}

/** One request at a time: a newer one makes any reply to the older one be ignored. */
export class TransientsRunner extends WorkerRunner<TransientsRequest, "transients", Transient[]> {
  constructor(make: () => TransientWorkerLike | null) {
    super(make, "transients");
  }

  /** Sends the designs to the worker; false when they can't go (work them out here instead). */
  request(s: AppState, solved: SolveResult, designs: Design[], ok: (t: Transient[]) => void, fail: () => void): boolean {
    return this.send({ s, solved, designs: designs.map(slim) }, ok, fail);
  }
}

const browserWorker = (): TransientWorkerLike | null =>
  typeof Worker === "undefined" ? null : (new Worker(new URL("./transientsWorker.ts", import.meta.url), { type: "module" }) as unknown as TransientWorkerLike);

type Ran = { s: AppState; solved: SolveResult; designs: Design[]; quick: Transient[]; slow: Transient[] | null };

/**
 * The time chart's curves while `on`, and whether open baffles are still being worked out.
 * Boxes are worked out here; open baffles in the worker (here too when there is none).
 */
export function useTransients(
  on: boolean,
  s: AppState,
  solved: SolveResult,
  designs: Design[],
  make: () => TransientWorkerLike | null = browserWorker,
): { curves: Transient[]; pending: boolean } {
  const ran = useRef<Ran | null>(null);
  const runner = useRef<TransientsRunner | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  runner.current ??= new TransientsRunner(make);
  const main = designs.filter((d) => !d.compare);
  const later = main.filter(slow);
  const prev = ran.current;
  const fresh = !!prev && prev.s === s && prev.solved === solved && prev.designs === designs;
  if (on && !fresh) {
    const worker = later.length > 0 && runner.current.ready();
    ran.current = {
      s,
      solved,
      designs,
      quick: transientsOf(s, solved, worker ? main.filter((d) => !slow(d)) : main),
      slow: worker ? null : [],
    };
  }
  const pending = on && ran.current?.slow === null;

  useEffect(() => {
    const r = runner.current!;
    if (!pending) {
      r.cancel();
      return;
    }
    const mine = ran.current!;
    const here = () => {
      if (ran.current !== mine) return;
      mine.slow = transientsOf(s, solved, later);
      bump();
    };
    const sent = r.request(
      s,
      solved,
      later,
      (t) => {
        if (ran.current !== mine) return;
        mine.slow = t;
        bump();
      },
      here,
    );
    if (!sent) here();
  }, [pending, s, solved, designs]);

  useEffect(() => () => runner.current?.dispose(), []);
  if (!on || !ran.current) return { curves: [], pending: false };
  return { curves: inOrder(main, [ran.current.quick, ran.current.slow ?? []]), pending };
}
