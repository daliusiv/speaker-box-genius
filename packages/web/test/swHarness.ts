import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

/**
 * public/sw.js run against in-memory caches and a fake network (serviceWorker.test.ts, and the app
 * matrix's network faults, rule 44). Its waits run 100× faster than in a browser.
 */
export const ORIGIN = "https://sbg.test";
export const APP = `<!doctype html><title>App</title><script src="/assets/main-abc.js"></script><a href="/guides/">Guides</a>`;
export const page = (title: string) => `<!doctype html><title>${title}</title>`;

/** A network response, as the browser types one ("basic": same origin), so the worker keeps it. */
export class Basic extends Response {
  override get type(): ResponseType {
    return "basic";
  }
}

export function makeWorker(extra: Record<string, string> = {}) {
  const site: Record<string, string> = {
    "/": page("Landing"),
    "/app/": APP,
    "/assets/main-abc.js": "app()",
    "/guides/": page("Guides"),
    "/guides/port-tuning/": page("Port tuning"),
    "/drivers/": page("Drivers"),
    "/validation/": page("Validation"),
    "/about/": page("About"),
    "/privacy/": page("Privacy"),
    "/db/index.json": JSON.stringify({ brands: {} }),
    ...extra,
  };
  let online = true;
  /** Paths whose request never answers, and paths that answer with a status of their own. */
  const stalled = new Set<string>();
  const statusOf = new Map<string, number>();
  /** Paths whose answer comes late, in real milliseconds. */
  const delayed = new Map<string, number>();
  /** Every wait the worker starts, in its own milliseconds. */
  const timers: number[] = [];
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: Request | string) => (typeof r === "string" ? r : r.url);
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      return {
        async match(r: Request | string, o?: { ignoreSearch?: boolean }) {
          let k = key(r);
          if (o?.ignoreSearch) k = k.split("?")[0]!;
          return m.get(k)?.clone();
        },
        async put(r: Request | string, res: Response) {
          m.set(key(r), res.clone());
        },
        async add(r: string) {
          const res = await fetchFn(r);
          m.set(r, res);
        },
        async addAll(rs: string[]) {
          for (const r of rs) m.set(r, await fetchFn(r));
        },
        async keys() {
          return [...m.keys()].map((u) => new Request(u));
        },
        async delete(r: Request | string) {
          return m.delete(key(r));
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
    async match(r: Request | string) {
      for (const m of stores.values()) {
        const hit = m.get(key(r));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
  async function fetchFn(input: Request | URL | string): Promise<Response> {
    if (!online) throw new TypeError("Failed to fetch");
    const path = new URL(typeof input === "string" || input instanceof URL ? input : input.url).pathname;
    if (stalled.has(path)) return new Promise(() => {});
    const delay = delayed.get(path);
    if (delay) await new Promise((d) => setTimeout(d, delay));
    const status = statusOf.get(path);
    if (status) return new Basic("Server error page", { status, headers: { "Content-Type": "text/html" } });
    const body = site[path];
    return body === undefined ? new Basic("missing", { status: 404 }) : new Basic(body, { headers: { "Content-Type": "text/html" } });
  }
  /** Every promise a navigation kept alive, for tests that wait for work finishing late. */
  const lateWaits: Promise<unknown>[] = [];
  /** waitUntil calls refused because they came after the navigation had settled. */
  let refused = 0;
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (t: string, f: (e: unknown) => void) => (listeners[t] = f),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self,
    caches,
    fetch: fetchFn,
    // The worker's waits run 100× faster here (its 4 s network limit for site pages and the database is 40 ms; the app page's 1 s limit is 10 ms).
    setTimeout: (f: () => void, ms: number) => (timers.push(ms), setTimeout(f, ms / 100)),
    clearTimeout,
    URL,
    Request,
    Response,
    Set,
    Promise,
    Object,
  });

  async function lifecycle(type: "install" | "activate") {
    const waits: Promise<unknown>[] = [];
    listeners[type]!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  /** A page navigation; resolves to the page's <title>. */
  async function navigate(path: string): Promise<{ title: string; status: number; html: string }> {
    let res: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    const request = { url: `${ORIGIN}${path}`, method: "GET", mode: "navigate" };
    // As in a browser: once the answer and every kept promise have settled, waitUntil throws.
    let pending = 0;
    const hold = (p: Promise<unknown>) => {
      pending++;
      const done = () => void pending--;
      p.then(done, done);
    };
    let dispatching = true;
    listeners.fetch!({
      request,
      respondWith: (r: Promise<Response>) => (hold(r), (res = r)),
      waitUntil: (p: Promise<unknown>) => {
        if (!dispatching && pending === 0) {
          // The browser may stop the worker then, so the work it asked to finish is lost.
          refused++;
          throw new Error("InvalidStateError: waitUntil after the event settled");
        }
        hold(p);
        waits.push(p);
      },
    });
    dispatching = false;
    const r = await res!;
    const html = await r.text();
    await new Promise((d) => setTimeout(d, 0));
    // A stalled request keeps its promise pending for good: don't wait for that one.
    await Promise.race([Promise.all(waits), new Promise((d) => setTimeout(d, 200))]);
    lateWaits.push(...waits);
    return { title: /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "", status: r.status, html };
  }
  /** A file request (script, style); resolves to its body, or null when it fails. */
  async function get(path: string): Promise<string | null> {
    let res: Promise<Response> | undefined;
    listeners.fetch!({ request: { url: `${ORIGIN}${path}`, method: "GET", mode: "cors" }, respondWith: (r: Promise<Response>) => (res = r), waitUntil: () => {} });
    try {
      const r = await res!;
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    }
  }
  /** A file request that also waits for the work it leaves running (a background refresh). */
  async function getAndSettle(path: string): Promise<string | null> {
    let res: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    listeners.fetch!({ request: new Request(`${ORIGIN}${path}`), respondWith: (r: Promise<Response>) => (res = r), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    const r = await res!;
    const text = r.ok ? await r.text() : null;
    await Promise.all(waits);
    return text;
  }
  return { lifecycle, navigate, get, getAndSettle, setOnline: (v: boolean) => (online = v), site, stalled, statusOf, delayed, timers, lateWaits, refused: () => refused };
}
