/**
 * The original text of a speaker's response and impedance files, kept in this browser
 * (IndexedDB) by content id, so browser saves keep full resolution while links carry packed
 * copies. Asks for persistent storage when the first file is stored. Without IndexedDB
 * (private modes, old browsers) the files live for this visit only.
 */
const DB = "sbg-files";
const STORE = "files";
/** Beside each file, when a project here last used it (ms): "seen:<id>" → number (#1326). */
const SEEN = "seen:";
/** How long a file no draft or saved project refers to is kept before it goes (a tab whose draft wasn't written can still need it). */
export const FILE_GRACE_MS = 30 * 86_400_000;

/** A file's id: the first 16 hex digits of the SHA-256 of its text. */
export async function fileId(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const memory = new Map<string, string>();
let opened: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  opened ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opened;
}

const done = (t: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });

let persistAsked = false;

/** Keep these files (id → original text). Resolves false if they're kept for this visit only. */
export async function putFiles(files: Record<string, string>): Promise<boolean> {
  for (const [id, text] of Object.entries(files)) memory.set(id, text);
  const db = await open();
  if (!db) return false;
  try {
    const t = db.transaction(STORE, "readwrite");
    const st = t.objectStore(STORE);
    const now = Date.now();
    for (const [id, text] of Object.entries(files)) {
      st.put(text, id);
      st.put(now, SEEN + id);
    }
    await done(t);
  } catch {
    return false;
  }
  if (!persistAsked) {
    persistAsked = true;
    // Ask once; browsers may say no, and Safari can still clear everything after 7 days unvisited.
    void navigator.storage?.persist?.().catch(() => false);
  }
  return true;
}

/** The original text of the files this browser has (ids it doesn't have are left out). */
export async function getFiles(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const need = ids.filter((id) => {
    const m = memory.get(id);
    if (m !== undefined) out.set(id, m);
    return m === undefined;
  });
  if (!need.length) return out;
  const db = await open();
  if (!db) return out;
  try {
    const t = db.transaction(STORE, "readonly");
    const st = t.objectStore(STORE);
    await Promise.all(
      need.map(
        (id) =>
          new Promise<void>((resolve) => {
            const r = st.get(id);
            r.onsuccess = () => {
              if (typeof r.result === "string") {
                out.set(id, r.result);
                memory.set(id, r.result);
              }
              resolve();
            };
            r.onerror = () => resolve();
          }),
      ),
    );
  } catch {
    // unreadable store: the packed copies stand in
  }
  return out;
}

/** The files already read this visit (loaded, opened or fetched by getFiles): for exports that can't wait. */
export function knownFiles(ids: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const t = memory.get(id);
    if (t !== undefined) out[id] = t;
  }
  return out;
}

/**
 * Which stored files go and which get today's date (#1326: the store never shrank). A file a
 * draft, a saved project or this visit uses is dated now; one with no date yet (stored before
 * dates were kept) gets one; one unused for longer than FILE_GRACE_MS goes.
 */
export function tidyPlan(stored: readonly { id: string; seen?: number }[], used: ReadonlySet<string>, now: number, grace = FILE_GRACE_MS): { drop: string[]; date: string[] } {
  const drop: string[] = [];
  const date: string[] = [];
  for (const f of stored) {
    if (used.has(f.id) || typeof f.seen !== "number" || !Number.isFinite(f.seen)) date.push(f.id);
    else if (now - f.seen > grace) drop.push(f.id);
  }
  return { drop, date };
}

/** Drop the stored files nothing here has used for FILE_GRACE_MS (`used`: ids the drafts and saved projects refer to). Resolves the number dropped. */
export async function tidyFiles(used: ReadonlySet<string>, now = Date.now()): Promise<number> {
  const db = await open();
  if (!db) return 0;
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const r = db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const names = keys.filter((k): k is string => typeof k === "string");
    const ids = names.filter((k) => !k.startsWith(SEEN));
    const seenOf = new Map<string, number>();
    {
      const t = db.transaction(STORE, "readonly");
      const st = t.objectStore(STORE);
      await Promise.all(
        names
          .filter((k) => k.startsWith(SEEN))
          .map(
            (k) =>
              new Promise<void>((resolve) => {
                const r = st.get(k);
                r.onsuccess = () => {
                  if (typeof r.result === "number") seenOf.set(k.slice(SEEN.length), r.result);
                  resolve();
                };
                r.onerror = () => resolve();
              }),
          ),
      );
    }
    // This visit's files are in use whatever the drafts say.
    const inUse = new Set([...used, ...memory.keys()]);
    const plan = tidyPlan(
      ids.map((id) => ({ id, seen: seenOf.get(id) })),
      inUse,
      now,
    );
    if (!plan.drop.length && !plan.date.length) return 0;
    const t = db.transaction(STORE, "readwrite");
    const st = t.objectStore(STORE);
    for (const id of plan.date) st.put(now, SEEN + id);
    for (const id of plan.drop) {
      st.delete(id);
      st.delete(SEEN + id);
    }
    // Dates left behind by files already gone.
    for (const id of seenOf.keys()) if (!ids.includes(id)) st.delete(SEEN + id);
    await done(t);
    return plan.drop.length;
  } catch {
    return 0;
  }
}
