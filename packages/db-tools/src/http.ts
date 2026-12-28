/**
 * The importers' GETs.
 *
 * `getBytes` / `getText` (website importers that use fetch: Dayton Audio, Accuton, Bishop Sound):
 * each attempt has a time limit, and a network error, a timeout, 429 or a 5xx is retried with a
 * growing wait. 403 and 404 are final (a page that's gone or not allowed won't come back), and so
 * is anything else after the last attempt: the error names the address and what went wrong.
 *
 * `plainGetBytes` / `plainGetText` (SB Acoustics, SEAS, Sica): plain headers through node:https.
 */
import https from "node:https";

export interface GetOptions {
  headers?: Record<string, string>;
  attempts?: number;
  /** Per attempt, headers and body together. */
  timeoutMs?: number;
  /** Wait before attempt n + 1 (ms). */
  backoffMs?: (n: number) => number;
  fetch?: typeof fetch;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, url: string) {
    super(`${status} ${url}`);
    this.status = status;
  }
}

/** The body of a successful GET, as bytes. */
export async function getBytes(url: string, opts: GetOptions = {}): Promise<Buffer> {
  const { attempts = 3, timeoutMs = 60_000, backoffMs = (n) => 5000 * n, fetch: doFetch = fetch } = opts;
  for (let n = 1; ; n++) {
    let why: string;
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const r = await doFetch(url, { headers: opts.headers, signal });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (r.status === 403 || r.status === 404 || (r.status < 500 && r.status !== 429) || n >= attempts) throw new HttpError(r.status, url);
      why = String(r.status);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      why = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? `no answer in ${timeoutMs / 1000} s` : e instanceof Error ? e.message : String(e);
      if (n >= attempts) throw new Error(`${url}: ${why} (after ${attempts} tries)`);
    }
    console.error(`  ${url}: ${why}, trying again (${n + 1}/${attempts})`);
    await sleep(backoffMs(n));
  }
}

/** The body of a successful GET, as text. */
export async function getText(url: string, opts: GetOptions = {}): Promise<string> {
  return (await getBytes(url, opts)).toString("utf8");
}

interface PlainAnswer {
  status: number;
  body: Buffer;
  location?: string;
}

export interface PlainGetOptions {
  headers: Record<string, string>;
  /** Per request. */
  timeoutMs?: number;
  /** Wait before attempt n + 1 (ms). */
  backoffMs?: (n: number) => number;
}

function plainRequest(url: string, headers: Record<string, string>, timeout: number): Promise<PlainAnswer> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers, timeout }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), ...(res.headers.location ? { location: res.headers.location } : {}) }));
    });
    req.on("timeout", () => req.destroy(new Error(`timeout ${url}`)));
    req.on("error", reject);
  });
}

/**
 * The body of a GET with plain headers, for sites whose firewall refuses fetch()'s browser-style
 * ones. Follows up to 5 redirects; any other answer is tried 3 times, except 403 and 404. A
 * network error or a timeout isn't retried.
 */
export async function plainGetBytes(url: string, { headers, timeoutMs = 40_000, backoffMs = (n) => 5000 * n }: PlainGetOptions): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    let r = await plainRequest(url, headers, timeoutMs);
    for (let hops = 0; r.status >= 300 && r.status < 400 && r.location && hops < 5; hops++) r = await plainRequest(new URL(r.location, url).toString(), headers, timeoutMs);
    if (r.status >= 200 && r.status < 300) return r.body;
    if (attempt >= 3 || r.status === 404 || r.status === 403) throw new HttpError(r.status, url);
    await sleep(backoffMs(attempt));
  }
}

/** `plainGetBytes`, as text. */
export async function plainGetText(url: string, opts: PlainGetOptions): Promise<string> {
  return (await plainGetBytes(url, opts)).toString("utf8");
}
