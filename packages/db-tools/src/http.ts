/**
 * The importers' GET (website importers that use fetch: Dayton Audio, Accuton, Bishop Sound):
 * each attempt has a time limit, and a network error, a timeout, 429 or a 5xx is retried with a
 * growing wait. 403 and 404 are final (a page that's gone or not allowed won't come back), and so
 * is anything else after the last attempt: the error names the address and what went wrong.
 */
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
