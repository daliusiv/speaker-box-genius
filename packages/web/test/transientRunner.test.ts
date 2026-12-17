import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type ObDesign } from "../src/state.ts";
import { runDesigns, solveDriver, transientsOf, type Design } from "../src/sim.ts";
import { inOrder, TransientsRunner, type TransientsReply, type TransientsRequest, type TransientWorkerLike } from "../src/transientRunner.ts";

/** A worker that answers when told to, with structuredClone both ways as postMessage does. */
class FakeWorker implements TransientWorkerLike {
  onmessage: ((e: { data: TransientsReply }) => void) | null = null;
  inbox: TransientsRequest[] = [];
  postMessage(m: TransientsRequest) {
    this.inbox.push(structuredClone(m));
  }
  /** Reply to request k; `empty` replies with no transients (for tests that only check which reply is used). */
  answer(k = this.inbox.length - 1, empty = false) {
    const m = this.inbox[k]!;
    const transients = empty ? [] : transientsOf(m.s, m.solved, m.designs as Design[]);
    this.onmessage?.({ data: structuredClone({ id: m.id, transients }) });
  }
  terminate() {}
}

// A small flat board keeps the open baffle quick here.
const ob = { ...(newDesign("ob", DEFAULT_STATE.designs) as ObDesign), id: "ob1", w_cm: 30, h_cm: 40, x_cm: 15, y_cm: 20, t_cm: 0 };
const S: AppState = { ...DEFAULT_STATE, designs: [ob, ...DEFAULT_STATE.designs] };
const solved = solveDriver(S);
const designs = runDesigns(S, solved);
const slowDesigns = designs.filter((d) => d.design.kind === "ob");
// The open baffle's transients worked out on the page, once: they take seconds.
let obHereOnce: ReturnType<typeof transientsOf> | undefined;
const obHere = () => (obHereOnce ??= transientsOf(S, solved, slowDesigns));

test("open-baffle transients in a worker: the same as on the page, after structuredClone (design results left behind)", () => {
  const w = new FakeWorker();
  const r = new TransientsRunner(() => w);
  const slow = designs.filter((d) => d.design.kind === "ob");
  assert.equal(slow.length, 1);
  let got: ReturnType<typeof transientsOf> | null = null;
  assert.equal(r.request(S, solved, slow, (t) => (got = t), () => assert.fail("failed")), true);
  assert.equal("result" in w.inbox[0]!.designs[0]!, false);
  w.answer();
  const here = obHere();
  assert.equal(got!.length, 1);
  assert.equal(got![0]!.label, here[0]!.label);
  assert.deepEqual(got![0]!.impulse, here[0]!.impulse);
});

test("transients: only the newest request's reply is used", () => {
  const w = new FakeWorker();
  const r = new TransientsRunner(() => w);
  const slow = designs.filter((d) => d.design.kind === "ob");
  const seen: number[] = [];
  r.request(S, solved, slow, () => seen.push(1), () => {});
  r.request(S, solved, slow, () => seen.push(2), () => {});
  w.answer(0, true);
  w.answer(1, true);
  assert.deepEqual(seen, [2]);
});

test("transients: boxes from the page and open baffles from the worker are drawn in the designs' order", () => {
  const main = designs.filter((d) => !d.compare);
  const quick = transientsOf(S, solved, main.filter((d) => d.design.kind !== "ob"));
  const later = obHere();
  assert.deepEqual(
    inOrder(main, [quick, later]).map((t) => t.label),
    main.map((d) => d.label),
  );
  // Still being worked out: the boxes alone.
  assert.deepEqual(inOrder(main, [quick, []]).map((t) => t.label), main.filter((d) => d.design.kind !== "ob").map((d) => d.label));
});

test("transients: no worker → request says so (worked out on the page)", () => {
  const r = new TransientsRunner(() => null);
  assert.equal(r.request(S, solved, designs, () => {}, () => {}), false);
});

test("open-baffle transients in a worker: a worker that fails to load hands the request back to the page", () => {
  const w = new FakeWorker() as FakeWorker & { onerror?: TransientWorkerLike["onerror"] };
  const r = new TransientsRunner(() => w);
  const seen: string[] = [];
  assert.equal(r.request(S, solved, slowDesigns, () => seen.push("ok"), () => seen.push("here")), true);
  w.onerror?.({});
  assert.deepEqual(seen, ["here"]);
  assert.equal(r.ready(), false);
});
