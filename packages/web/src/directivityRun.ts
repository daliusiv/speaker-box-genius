/**
 * The drivers' fields on the cabinet for System → Directivity, from Web Workers (a few seconds of
 * work, split by frequency across up to four workers), remembered by cabinet and driver positions
 * so moving a crossover or a level redraws at once. Without workers (tests, old browsers) it runs
 * on the page.
 */
import { cabinetDirectivity, type Complex } from "@sbg/engine";
import { useEffect, useState } from "react";
import { jobKey, type FieldJob } from "./speakerDirectivity.ts";

type Reply = { id: number; fields?: Complex[][][]; error?: string };

/**
 * Where the frequencies are split between workers: the parts take about the same time (edge
 * diffraction costs most below ~300 Hz, where every order counts, and from 2.4 to 10 kHz).
 */
const CUTS: Record<number, number[]> = { 1: [], 2: [2400], 3: [600, 4800], 4: [300, 2400, 6000] };

let pool: Worker[] | undefined;
let seq = 0;
const waiting = new Map<number, (r: Reply) => void>();
const cache = new Map<string, Complex[][][]>();
/** The job the workers are on: its key, its result to come and the requests it sent. */
let running: { key: string; fields: Promise<Complex[][][]>; ids: number[] } | null = null;

/** A job replaced by a newer one before it finished: it has no result (#1322). */
export class ReplacedError extends Error {
  constructor() {
    super("replaced by a newer directivity job");
    this.name = "ReplacedError";
  }
}

/**
 * A newer job: the one the workers are on is called off. A worker works through each message to
 * the end, so the pool is ended and made again (a driver drag commits a position every 150 ms; each
 * 2-way job is seconds of work on every worker). Its requests are answered "replaced".
 */
function replaceRunning(): void {
  const r = running;
  running = null;
  if (!r || !pool?.length) return;
  for (const w of pool) w.terminate();
  pool = undefined;
  for (const id of r.ids) {
    const done = waiting.get(id);
    waiting.delete(id);
    done?.({ id, error: "replaced" });
  }
}

function workers(): Worker[] {
  if (pool) return pool;
  pool = [];
  if (typeof Worker === "undefined") return pool;
  const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  const n = Math.min(4, Math.max(1, cores - 1));
  for (let i = 0; i < n; i++) {
    try {
      const w = new Worker(new URL("./directivityWorker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<Reply>) => {
        const done = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        done?.(e.data);
      };
      // A worker that never loads sends no reply: the jobs waiting on the pool are answered with an
      // error (so they're worked out here) and the page does the work from then on.
      w.onerror = (e) => {
        e.preventDefault();
        for (const x of pool ?? []) x.terminate();
        pool = [];
        const all = [...waiting];
        waiting.clear();
        for (const [id, done] of all) done({ id, error: "worker" });
      };
      pool.push(w);
    } catch {
      break;
    }
  }
  return pool;
}

function ask(w: Worker, job: FieldJob, range?: [number, number], ids?: number[]): Promise<Reply> {
  const id = ++seq;
  ids?.push(id);
  return new Promise<Reply>((resolve) => {
    waiting.set(id, resolve);
    try {
      w.postMessage({ id, job, range });
    } catch {
      waiting.delete(id);
      resolve({ id, error: "worker" });
    }
  });
}

/** The frequency ranges for n workers (each [lo, hi], hi just under the next part's lo). */
export function workerRanges(n: number): [number, number][] {
  const edges = [-Infinity, ...(CUTS[Math.min(4, Math.max(1, n))] ?? []), Infinity];
  return edges.slice(0, -1).map((lo, i) => [lo, edges[i + 1]! * (1 - 1e-12)]);
}

/** The parts (each zero outside its range) merged: each frequency from the part whose range holds it. */
export function mergeParts(freqs: readonly number[], ranges: readonly [number, number][], parts: Complex[][][][]): Complex[][][] {
  const owner = freqs.map((f) => Math.max(0, ranges.findIndex(([lo, hi]) => f >= lo && f <= hi)));
  return parts[0]!.map((perDir, qs) => perDir.map((row, qd) => row.map((_, k) => parts[owner[k]!]![qs]![qd]![k]!)));
}

/**
 * The fields for a job (from the cache, the workers, or worked out here). Asking for another job
 * while one is on the workers ends that one: its promise rejects with ReplacedError.
 */
export function fieldsFor(job: FieldJob): Promise<Complex[][][]> {
  const key = jobKey(job);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  if (running?.key === key) return running.fields;
  replaceRunning();
  const mine: { key: string; fields: Promise<Complex[][][]>; ids: number[] } = { key, fields: Promise.resolve([]), ids: [] };
  running = mine;
  mine.fields = (async () => {
    try {
      const ws = workers();
      let fields: Complex[][][] | null = null;
      if (ws.length) {
        const ranges = workerRanges(ws.length);
        const replies = await Promise.all(ranges.map((r, i) => ask(ws[i]!, job, ranges.length > 1 ? r : undefined, mine.ids)));
        if (replies.some((r) => r.error === "replaced")) throw new ReplacedError();
        if (replies.every((r) => r.fields)) fields = mergeParts(job.freqs, ranges, replies.map((r) => r.fields!));
      }
      fields ??= cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs);
      if (cache.size > 8) cache.clear();
      cache.set(key, fields);
      return fields;
    } finally {
      if (running === mine) running = null;
    }
  })();
  return mine.fields;
}

/** The fields for the job, or null while they're being worked out (and the job they belong to). */
export function useFields(job: FieldJob | null): { fields: Complex[][][] | null; job: FieldJob | null; busy: boolean } {
  const key = job ? jobKey(job) : "";
  const [done, setDone] = useState<{ key: string; fields: Complex[][][]; job: FieldJob } | null>(null);
  useEffect(() => {
    if (!job) return;
    let live = true;
    // A job replaced by a newer one has no result: the newer one's effect is waiting for its own.
    fieldsFor(job).then(
      (fields) => live && setDone({ key, fields, job }),
      () => {},
    );
    return () => {
      live = false;
    };
    // The key says everything the job holds.
  }, [key]);
  if (!job) return { fields: null, job: null, busy: false };
  // Keep showing the last result while a new one is worked out, as long as the drivers are the same.
  if (done && done.key === key) return { fields: done.fields, job: done.job, busy: false };
  if (done && done.job.srcs.length === job.srcs.length) return { fields: done.fields, job: done.job, busy: true };
  return { fields: null, job, busy: true };
}
