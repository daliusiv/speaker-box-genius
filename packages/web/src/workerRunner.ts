/**
 * One request at a time to a Web Worker, latest wins: while one is being worked on, a newer
 * request waits (replacing any request already waiting) and is sent when the worker answers, and
 * the answer to a replaced one is ignored. The worker works through every message it's sent, so
 * sending each edit at once queued them all (#1322: a second of dragging left seconds of work). Shared by the charts' designs runner and the time chart's transients runner. The worker
 * is made on first use; once it can't be made, its file fails to load, or it is handed something
 * it can't take (structuredClone), every later run goes back to the page.
 */

/** A reply from the worker: the result, or an error (the run then goes to the page). */
export type WorkerReply<K extends string, T> = { id: number } & ({ [P in K]: T } | { error: string });

/** The part of a worker the runner uses (a fake one in tests). */
export interface RunnerWorker<Req, Reply> {
  postMessage(m: Req): void;
  onmessage: ((e: { data: Reply }) => void) | null;
  /** The worker's file couldn't load or threw outside a request (offline, a stale deploy, an old browser). */
  onerror?: ((e: { preventDefault?: () => void }) => void) | null;
  terminate(): void;
}

export class WorkerRunner<Req extends { id: number }, K extends string, T> {
  private worker: RunnerWorker<Req, WorkerReply<K, T>> | null = null;
  private failed = false;
  private seq = 0;
  /** The request the worker is working on (its id), or null when it's free. */
  private posted: number | null = null;
  /** Who gets the answer to the posted request; null once it was replaced or cancelled. */
  private handlers: { ok: (t: T) => void; fail: () => void } | null = null;
  /** The newest request, waiting for the worker to be free. */
  private next: { body: Omit<Req, "id">; ok: (t: T) => void; fail: () => void } | null = null;
  private readonly make: () => RunnerWorker<Req, WorkerReply<K, T>> | null;
  private readonly key: K;

  constructor(make: () => RunnerWorker<Req, WorkerReply<K, T>> | null, key: K) {
    this.make = make;
    this.key = key;
  }

  /** Whether runs can go to a worker: makes it on first ask; false once it couldn't be made or took a request it couldn't clone. */
  ready(): boolean {
    if (this.failed) return false;
    if (this.worker) return true;
    try {
      this.worker = this.make();
    } catch {
      this.worker = null;
    }
    if (!this.worker) {
      this.failed = true;
      return false;
    }
    this.worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== this.posted) return;
      this.posted = null;
      const h = this.handlers;
      this.handlers = null;
      const n = this.next;
      this.next = null;
      // A newer request was waiting: this answer is out of date, send that one.
      if (n) {
        if (!this.post(n.body, n.ok, n.fail)) n.fail();
        return;
      }
      if (!h) return;
      if (this.key in m) h.ok((m as { [P in K]: T })[this.key]);
      else h.fail();
    };
    // A worker that never loads sends no reply: without this the charts would wait for one forever.
    // Everything runs on the page from then on, starting with the request in flight.
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.worker?.terminate();
      this.worker = null;
      this.failed = true;
      this.posted = null;
      const h = this.handlers;
      const n = this.next;
      this.handlers = null;
      this.next = null;
      h?.fail();
      n?.fail();
    };
    return true;
  }

  /**
   * Sends the request to the worker, or, while it's busy, keeps it as the next one (a request
   * already waiting is dropped: its callbacks never run). False when it can't go (run it on the page instead).
   */
  protected send(body: Omit<Req, "id">, ok: (t: T) => void, fail: () => void): boolean {
    if (!this.ready()) return false;
    if (this.posted !== null) {
      this.handlers = null;
      this.next = { body, ok, fail };
      return true;
    }
    return this.post(body, ok, fail);
  }

  /** Posts the request with a fresh id; false when the worker can't take it. */
  private post(body: Omit<Req, "id">, ok: (t: T) => void, fail: () => void): boolean {
    if (!this.worker) return false;
    const id = ++this.seq;
    try {
      this.worker.postMessage({ ...body, id } as Req);
    } catch {
      // Something in the request a worker can't take (structuredClone): run on the page from now on.
      this.failed = true;
      this.handlers = null;
      return false;
    }
    this.posted = id;
    this.handlers = { ok, fail };
    return true;
  }

  /** Drops the request in flight (its reply is ignored) and any waiting one. */
  cancel(): void {
    this.handlers = null;
    this.next = null;
  }

  dispose(): void {
    this.cancel();
    this.posted = null;
    this.worker?.terminate();
    this.worker = null;
  }
}
