/**
 * The boxes of the ways not on screen, simulated for Checks: a moment after the project stops
 * changing, one way at a time when the page is idle (open-baffle frames left out: they take
 * seconds). The way on screen comes from the charts' own run.
 */
import { useEffect, useState } from "react";
import { withoutSlowBoxes } from "./designRunner.ts";
import { runDesigns, solveDriver, type Design } from "./sim.ts";
import { canonical, viewOf, wayCount } from "./speaker.ts";
import type { AppState } from "./state.ts";

export interface WayRun {
  wayIdx: number;
  view: AppState;
  designs: Design[];
}

const SETTLE_MS = 500;

const idle = (f: () => void): (() => void) => {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(f, { timeout: 1500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(f, 0);
  return () => clearTimeout(id);
};

// Per project and way: switching ways asks again for the ways it ran a moment ago.
const wayRuns = new WeakMap<AppState, Map<number, WayRun>>();
/** One way's boxes as the charts would run them (none when its driver can't be simulated). */
export function runWay(stored: AppState, k: number): WayRun {
  let per = wayRuns.get(stored);
  if (!per) wayRuns.set(stored, (per = new Map()));
  const hit = per.get(k);
  if (hit) return hit;
  const run = runWayOf(stored, k);
  per.set(k, run);
  return run;
}

function runWayOf(stored: AppState, k: number): WayRun {
  const view = viewOf(stored, k);
  const solved = solveDriver(view);
  if (solved.missing.length) return { wayIdx: k, view, designs: [] };
  const designs = runDesigns(withoutSlowBoxes(view) ?? view, solved).filter((d) => !d.compare);
  return { wayIdx: k, view, designs };
}

/** The other ways' runs; the last ones stay while the next are made. */
export function useOtherWays(stored: AppState, current: number): WayRun[] {
  const [runs, setRuns] = useState<{ of: AppState; runs: WayRun[] }>({ of: stored, runs: [] });
  useEffect(() => {
    const n = wayCount(canonical(stored));
    const others = Array.from({ length: n }, (_, k) => k).filter((k) => k !== current);
    if (!others.length) {
      // Only when there is something to drop: this runs on every change of the project (#1815).
      if (runs.runs.length) setRuns({ of: stored, runs: [] });
      return;
    }
    let stop = () => {};
    const out: WayRun[] = [];
    const next = (i: number) => {
      if (i >= others.length) {
        setRuns({ of: stored, runs: out });
        return;
      }
      stop = idle(() => {
        try {
          out.push(runWay(stored, others[i]!));
        } catch {
          // A way that can't be simulated has nothing to check.
        }
        next(i + 1);
      });
    };
    const t = setTimeout(() => next(0), SETTLE_MS);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [stored, current]);
  // A way switched to: its run is the charts' now.
  return runs.runs.filter((r) => r.wayIdx !== current && r.wayIdx < wayCount(canonical(stored)));
}

/** One way's boxes that count, to try a high-pass on. */
export interface FixAsk {
  wayIdx: number;
  wayId: string;
  ids: readonly string[];
}

/** The view with the candidate high-pass: 24 dB/oct Butterworth at `hp_hz`. */
export const withHighPass = (view: AppState, hp_hz: number): AppState => ({ ...view, highPass: { on: true, type: "butterworth", order: 4, freq: hp_hz } });

/** The asked boxes simulated with a 24 dB/oct Butterworth high-pass at `hp_hz`, by `<way id>:<design id>`. */
export function runWithHighPass(stored: AppState, ask: FixAsk, hp_hz: number): Map<string, Design["result"]> {
  const base = viewOf(stored, ask.wayIdx);
  const view: AppState = {
    ...withHighPass(base, hp_hz),
    designs: base.designs.map((d) => (ask.ids.includes(d.id) ? d : { ...d, on: false })),
  };
  const solved = solveDriver(view);
  const out = new Map<string, Design["result"]>();
  if (solved.missing.length) return out;
  for (const d of runDesigns(withoutSlowBoxes(view) ?? view, solved)) if (!d.compare) out.set(`${ask.wayId}:${d.design.id}`, d.result);
  return out;
}

/**
 * The fix planner's runs (#845): each asked box again with the candidate high-pass, a moment
 * after the project stops changing, one way at a time when the page is idle. `ready` is false
 * while the runs for the project as it is now are still to come (the last ones stay meanwhile).
 */
export function useFixRuns(stored: AppState, asks: readonly FixAsk[], hps: readonly number[]): { runs: ReadonlyMap<string, Design["result"]>; ready: boolean } {
  const key = !hps.length ? "" : `${hps.join(",")}|${asks.map((a) => `${a.wayIdx}:${a.ids.join(",")}`).join("|")}`;
  // One step per candidate high-pass and way (#914): runs are keyed `<Hz>|<way id>:<design id>`.
  const steps = hps.flatMap((hp_hz) => asks.map((ask) => ({ hp_hz, ask })));
  const [got, setGot] = useState<{ of: AppState | null; key: string; runs: ReadonlyMap<string, Design["result"]> }>({ of: null, key: "", runs: new Map() });
  useEffect(() => {
    if (!key) return;
    let stop = () => {};
    const out = new Map<string, Design["result"]>();
    const next = (i: number) => {
      if (i >= steps.length) {
        setGot({ of: stored, key, runs: out });
        return;
      }
      stop = idle(() => {
        try {
          for (const [k, r] of runWithHighPass(stored, steps[i]!.ask, steps[i]!.hp_hz)) out.set(`${steps[i]!.hp_hz}|${k}`, r);
        } catch {
          // A box that can't be simulated has nothing to try.
        }
        next(i + 1);
      });
    };
    const t = setTimeout(() => next(0), SETTLE_MS);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [stored, key]);
  return { runs: got.runs, ready: !key || (got.of === stored && got.key === key) };
}
