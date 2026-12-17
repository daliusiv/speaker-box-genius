import { test } from "node:test";
import assert from "node:assert/strict";
import { cabinetDirectivity } from "@sbg/engine";

/** A worker that answers when told to (worked out here), and records being ended. */
class SlowWorker {
  static all: SlowWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault: () => void }) => void) | null = null;
  inbox: { id: number; job: { cab: never; srcs: never; freqs: number[]; dirs: never }; range?: [number, number] }[] = [];
  terminated = false;
  constructor() {
    SlowWorker.all.push(this);
  }
  postMessage(m: SlowWorker["inbox"][number]) {
    this.inbox.push(m);
  }
  answerAll() {
    for (const m of this.inbox.splice(0)) {
      const { cab, srcs, freqs, dirs } = m.job;
      const [lo, hi] = m.range ?? [-Infinity, Infinity];
      // Zero outside its range, as the real worker's part is.
      const f = cabinetDirectivity(cab, srcs, freqs, dirs).map((perDir) => perDir.map((row) => row.map((c, k) => (freqs[k]! >= lo && freqs[k]! <= hi ? c : { re: 0, im: 0 }))));
      this.onmessage?.({ data: { id: m.id, fields: f } });
    }
  }
  terminate() {
    this.terminated = true;
  }
}

const job = (x: number) => ({ cab: { w: 0.22, h: 0.38, d: 0.28 }, srcs: [{ x, y: 0.12, a: 0.07 }], freqs: [100, 1000, 5000], dirs: [[0, 0, 1]] as [number, number, number][] });

test("#1322: a newer directivity job ends the one on the workers; the replaced job never gets an answer", async () => {
  // Before directivityRun.ts makes its pool (made on first use).
  (globalThis as { Worker?: unknown }).Worker = SlowWorker;
  const { fieldsFor, ReplacedError } = await import("../src/directivityRun.ts");
  const first = fieldsFor(job(0.1));
  const firstPool = [...SlowWorker.all];
  assert.ok(firstPool.length >= 1 && firstPool.every((w) => w.inbox.length === 1));
  // The driver moved: a new job.
  const second = fieldsFor(job(0.11));
  await assert.rejects(first, (e: Error) => e instanceof ReplacedError);
  assert.ok(firstPool.every((w) => w.terminated), "the old pool is ended, not left working through the old job");
  const secondPool = SlowWorker.all.slice(firstPool.length);
  assert.equal(secondPool.length, firstPool.length, "a fresh pool for the new job");
  // A late answer from an ended worker changes nothing.
  firstPool.forEach((w) => w.answerAll());
  secondPool.forEach((w) => w.answerAll());
  assert.deepEqual(await second, cabinetDirectivity(job(0.11).cab, job(0.11).srcs, job(0.11).freqs, job(0.11).dirs));
  // The same job asked for again while it runs shares the run; once done it comes from the cache.
  const a = fieldsFor(job(0.12));
  assert.equal(fieldsFor(job(0.12)), a);
  SlowWorker.all.slice(-secondPool.length).forEach((w) => w.answerAll());
  await a;
  const made = SlowWorker.all.length;
  await fieldsFor(job(0.12));
  assert.equal(SlowWorker.all.length, made);
  delete (globalThis as { Worker?: unknown }).Worker;
});
