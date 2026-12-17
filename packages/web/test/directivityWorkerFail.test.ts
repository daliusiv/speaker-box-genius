import { test } from "node:test";
import assert from "node:assert/strict";
import { cabinetDirectivity } from "@sbg/engine";

/** A worker whose file never loads: it takes messages and only ever fires an error. */
class DeadWorker {
  static made = 0;
  onmessage: ((e: unknown) => void) | null = null;
  onerror: ((e: { preventDefault: () => void }) => void) | null = null;
  terminated = false;
  constructor() {
    DeadWorker.made++;
  }
  postMessage() {
    setTimeout(() => this.onerror?.({ preventDefault() {} }), 0);
  }
  terminate() {
    this.terminated = true;
  }
}

test("directivity: workers that fail to load hand the job back to the page instead of waiting forever", async () => {
  // Before directivityRun.ts makes its pool (it's made on first use).
  (globalThis as { Worker?: unknown }).Worker = DeadWorker;
  const { fieldsFor } = await import("../src/directivityRun.ts");
  const job = { cab: { w: 0.22, h: 0.38, d: 0.28 }, srcs: [{ x: 0.11, y: 0.12, a: 0.07 }], freqs: [100, 1000, 5000], dirs: [[0, 0, 1]] as [number, number, number][] };
  const timeout = new Promise<"stuck">((r) => setTimeout(() => r("stuck"), 5000).unref());
  const got = await Promise.race([fieldsFor(job), timeout]);
  assert.notEqual(got, "stuck");
  assert.deepEqual(got, cabinetDirectivity(job.cab, job.srcs, job.freqs, job.dirs));
  // From then on the page does the work: no new workers are made.
  const made = DeadWorker.made;
  await fieldsFor({ ...job, freqs: [200] });
  assert.equal(DeadWorker.made, made);
  delete (globalThis as { Worker?: unknown }).Worker;
});
