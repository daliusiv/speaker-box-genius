import { Component, createElement, lazy, type ComponentProps, type ComponentType, type ReactNode } from "react";

/**
 * Code loaded on demand (the 3D view, the curve tracer) after a new deploy.
 *
 * A tab opened before a deploy still asks for the old build's file names (Box3D-<old hash>.js),
 * and the server only has the new ones, so the import fails and the view never loads. The page
 * reloads once instead: the project lives in the address (#…), so it comes back as it was, now
 * with the new build. A second failure within a minute is a real outage (offline, server down)
 * and is thrown as before.
 */

/** How the browsers word a lazy import whose file is missing (Chrome/Edge, Safari, Firefox). */
const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

export const isChunkLoadError = (e: unknown): boolean => e instanceof Error && CHUNK_ERROR.test(e.message);

/** sessionStorage key: when this tab last reloaded for a missing file. */
export const RELOAD_KEY = "sbg-chunk-reload";
const RELOAD_GAP_MS = 60_000;

export interface ChunkEnv {
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  reload: () => void;
  now: () => number;
}

function browserEnv(): ChunkEnv {
  let storage: ChunkEnv["storage"] = null;
  try {
    storage = sessionStorage;
  } catch {
    /* blocked storage: no reload, the error is thrown */
  }
  return { storage, reload: () => location.reload(), now: () => Date.now() };
}

/** Run `load`; when its file is gone after a deploy, reload the page once (a promise that never settles meanwhile). */
export async function loadChunk<T>(load: () => Promise<T>, env: ChunkEnv = browserEnv()): Promise<T> {
  try {
    return await load();
  } catch (e) {
    if (!isChunkLoadError(e) || !env.storage) throw e;
    let last = NaN;
    try {
      last = Number(env.storage.getItem(RELOAD_KEY));
    } catch {
      throw e;
    }
    if (Number.isFinite(last) && last > 0 && env.now() - last < RELOAD_GAP_MS) throw e;
    try {
      env.storage.setItem(RELOAD_KEY, String(env.now()));
    } catch {
      throw e; // can't remember the reload: don't risk a loop
    }
    env.reload();
    return new Promise<T>(() => {});
  }
}

/**
 * Around a window that is always there but closed (Save & Export): if its code can't load, it
 * stays as it is shown, closed, instead of taking the whole page down with it. The error still
 * goes to the page's error reporting.
 */
export class KeepClosedOnError extends Component<{ children?: ReactNode; /** Called once it has caught: close what asked for it. */ onError?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    if (typeof reportError === "function") reportError(error);
    // The next open loads the code again instead of failing at once.
    retryFailedChunks();
    this.props.onError?.();
  }
  render() {
    return this.state.failed ? null : (this.props.children ?? null);
  }
}

/** Views whose code failed to load: each one's `renew` makes a fresh loader (React.lazy keeps a failure forever). */
const failed = new Set<() => void>();

/** Let every view whose code failed to load try again on its next render (the fallbacks' Try again). */
export function retryFailedChunks() {
  for (const renew of failed) renew();
  failed.clear();
}

/** The file a failed lazy import asked for, from the browser's message (Chrome and Firefox name it; Safari doesn't). */
export const failedChunkUrl = (e: unknown): string | null => (isChunkLoadError(e) ? (/(https?:\/\/\S+?\.m?js)\b/.exec((e as Error).message)?.[1] ?? null) : null);

/**
 * React.lazy that survives a deploy (see loadChunk) and can try again after a failure (retryFailedChunks).
 * `pick` names the view's export: Chrome keeps a failed import failed for the page's life (the same file
 * is never fetched again), so a retry imports the file the browser named under a fresh address and takes
 * that export from it.
 */
export function lazyChunk<C extends ComponentType<any>>(load: () => Promise<{ default: C }>, pick?: string): ComponentType<ComponentProps<C>> {
  let tries = 0;
  const attempt = async (): Promise<{ default: C }> => {
    if (tries === 0) return loadChunk(load);
    try {
      return await load();
    } catch (e) {
      const url = failedChunkUrl(e);
      if (!url) throw e;
      const m = (await import(/* @vite-ignore */ `${url}${url.includes("?") ? "&" : "?"}retry=${tries}`)) as Record<string, unknown>;
      const view = (pick ? m[pick] : m.default) as C | undefined;
      if (!view) throw e;
      return { default: view };
    }
  };
  const make = () =>
    lazy(() =>
      attempt().catch((e: unknown) => {
        tries += 1;
        failed.add(renew);
        throw e;
      }),
    );
  let current = make();
  const renew = () => {
    current = make();
  };
  function Chunk(props: ComponentProps<C>) {
    return createElement(current, props);
  }
  return Chunk;
}
