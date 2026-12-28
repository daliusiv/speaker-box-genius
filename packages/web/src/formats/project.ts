import { localStore, sessionStore } from "../browserStore.ts";
import { draftName, removeDraft, tabId } from "../drafts.ts";
import { knownFiles } from "../fileStore.ts";
import { canonical, wayCount } from "../speaker.ts";
import { DESIGN_KINDS, decodeState, encodeState, savedOnly, type AppState } from "../state.ts";
import { safeName, type ExportFormat } from "./types.ts";
import { PROJECT_EXT, PROJECT_MIME } from "./imports.ts";

const KEY = "speaker-box-genius.projects";
/** Saves kept in this browser; the oldest go past this. */
const MAX_SAVED = 50;

export interface Saved {
  name: string;
  savedAt: string;
  /** The same "s=…" string a share link carries. */
  hash: string;
}

/** Browser storage can be missing, full or blocked (private mode): never let that break the app. */
export function readSaved(): Saved[] {
  try {
    const v = JSON.parse(localStore()?.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === "string" && typeof x.hash === "string") : [];
  } catch {
    return [];
  }
}

export function writeSaved(list: Saved[]): boolean {
  const store = localStore();
  if (!store) return false;
  try {
    store.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Said when the browser won't keep what the page writes (storage full or blocked): saving by name, and an autosave (#1319). */
export const SAVE_BLOCKED = "This browser won't let the page save. Save a project file (.sbgenius) instead.";

/** Save in this browser under a name (the same name is replaced); the message to show. */
export function saveInBrowser(state: AppState, name: string): { ok: boolean; message: string } {
  const n = name.trim();
  if (!n) return { ok: false, message: "Give the project a name." };
  const entry: Saved = { name: n, savedAt: new Date().toISOString(), hash: encodeState(state) };
  const list = [entry, ...readSaved().filter((x) => x.name !== n)].slice(0, MAX_SAVED);
  return writeSaved(list)
    ? { ok: true, message: `Saved “${n}” in this browser.` }
    : { ok: false, message: SAVE_BLOCKED };
}

/**
 * This tab's project and the save it was opened from or last saved as (#1152). It holds only while
 * the tab keeps the same draft (`id`) and, across a page load, only when the project that opens is
 * the one the address last showed (`hash`): a link opened in the same tab keeps the draft id.
 */
const SAVED_AS = "sbg.saved-as";
interface Mark {
  id: string;
  name: string;
  /** The project's address ("z=…"); null until it has been written. */
  hash: string | null;
}

function readMark(): Mark | null {
  try {
    const v = JSON.parse(sessionStore()?.getItem(SAVED_AS) ?? "null");
    return v && typeof v.id === "string" && typeof v.name === "string" ? { id: v.id, name: v.name, hash: typeof v.hash === "string" ? v.hash : null } : null;
  } catch {
    return null;
  }
}

function writeMark(m: Mark | null): void {
  try {
    sessionStore()?.setItem(SAVED_AS, JSON.stringify(m));
  } catch {
    // this visit only: the next save under a taken name asks
  }
}

/** Mark this tab's project as the save of this name. `hash`: its address, if that is already this project's (a project just opened has none yet). */
export const markSavedAs = (name: string, hash: string | null = null): void => writeMark({ id: tabId(), name, hash });

/** The tab's project is no longer that save: the next save under a taken name asks. */
export function forgetSavedAs(): void {
  if (readMark()) writeMark(null);
}

/** The address now shows this tab's project as `hash`: the mark follows it. */
export function followSavedAs(hash: string): void {
  const m = readMark();
  if (m && m.id === tabId() && m.hash !== hash) writeMark({ ...m, hash });
}

/** A page load opens the project `hash` (null: the example): the mark stays only if it is that project's. */
export function keepSavedAs(hash: string | null): void {
  const m = readMark();
  if (m && (hash === null || m.hash !== hash)) writeMark(null);
}

/** The save this tab's project is, if any. */
export function savedAs(): string | null {
  const m = readMark();
  return m && m.id === tabId() ? m.name : null;
}

/**
 * Tells when undo or redo went to another project (opening one is an undo step, and the draft id
 * doesn't go back with it): called with each state shown and the tab's draft id, true when that
 * state belongs to another project than the one before it.
 */
export function projectSteps(): (state: object, id: string) => boolean {
  const of = new WeakMap<object, number>();
  let last: string | null = null;
  let made = 0;
  let now = 0;
  return (state, id) => {
    const known = of.get(state);
    if (known === undefined) {
      // A new state after an undo belongs to the project shown, unless another one was opened since.
      if (id !== last) now = ++made;
      last = id;
      of.set(state, now);
      return false;
    }
    const crossed = known !== now;
    now = known;
    return crossed;
  };
}

/** The name holds a save of a different project, so saving under it would replace another project (#1152). */
export function replacesOther(state: AppState, name: string): boolean {
  const n = name.trim();
  const there = readSaved().find((x) => x.name === n);
  return !!there && there.hash !== encodeState(state) && savedAs() !== n;
}

export function removeSaved(name: string): Saved[] {
  const list = readSaved().filter((y) => y.name !== name);
  writeSaved(list);
  return list;
}

/** A saved project's state, or null if it can't be read. */
export const openSavedState = (x: Saved): AppState | null => decodeState(x.hash);

/**
 * The project file's contents. A multi-way speaker's files go in as their original text
 * (`files`: id → text) wherever this browser has it; the state keeps their packed copies too.
 */
export function projectJson(state: AppState, date = new Date(), files: Record<string, string> = knownFiles(fileIds(state))): string {
  const c = canonical(state);
  const own = Object.fromEntries(Object.entries(files).filter(([id]) => c.speaker.files?.[id]));
  return JSON.stringify({ app: "speaker-box-genius", saved: date.toISOString(), state: c, ...(Object.keys(own).length ? { files: own } : {}) }, savedOnly, 2);
}

/** The ids of a project's files. */
export const fileIds = (s: AppState): string[] => Object.keys(canonical(s).speaker.files ?? {});

/** Largest original file a project file may carry (a dense REW export is ~1 MB). */
const MAX_FILE_CHARS = 4_000_000;

/** A project file back to a state (migrated and checked like a share link), or null. */
export function readProjectJson(text: string): AppState | null {
  return readProjectFile(text)?.state ?? null;
}

/**
 * A project file back to a state, and how many of its boxes were left out because this version
 * doesn't know their type (the rest opens rather than the whole file failing). Null when it
 * isn't a project file.
 */
export function readProjectFile(text: string): { state: AppState; dropped: number; files: Record<string, string> } | null {
  try {
    const file = JSON.parse(text);
    if (file?.app !== "speaker-box-genius" || !file.state) return null;
    const state = decodeState(encodeState(file.state));
    if (!state) return null;
    const raw: unknown[] = Array.isArray(file.state.designs) ? file.state.designs : [];
    const dropped = raw.filter((d) => !DESIGN_KINDS.includes((d as { kind?: string } | null)?.kind ?? "")).length;
    // Original files: only those the state uses, as text of sane size.
    const files: Record<string, string> = {};
    const ids = new Set(fileIds(state));
    if (file.files && typeof file.files === "object") {
      for (const [id, t] of Object.entries(file.files as Record<string, unknown>)) if (ids.has(id) && typeof t === "string" && t.length <= MAX_FILE_CHARS) files[id] = t;
    }
    return { state, dropped, files };
  } catch {
    return null;
  }
}

/** The name a save or project file is offered: the driver's, or "A + B 2-way" (as Recent shows) for two or more ways. */
export const projectName = (s: AppState): string => (wayCount(s) > 1 ? draftName(s) : s.driverName);

export const browserFormat: ExportFormat = {
  id: "browser",
  group: "project",
  label: "Save in this browser",
  ext: "this device",
  icon: "browser",
  help: "Kept on this device only. The same name replaces the earlier save. Open it again from Open / Import.",
  scope: "workspace",
  options: [{ key: "name", label: "Name", kind: "text" }],
  defaults: (s) => ({ name: projectName(s) }),
  action: "Save",
  confirm: (state, o) => {
    const n = (o.name ?? "").trim();
    return replacesOther(state, n) ? { title: `Replace “${n}”?`, text: `“${n}” is already saved in this browser with a different project. Saving replaces it.`, action: "Replace" } : null;
  },
  run({ state }, _ids, o) {
    const r = saveInBrowser(state, o.name ?? "");
    // Saved under a name: this tab's draft of it would only repeat it in Recent.
    if (r.ok) {
      removeDraft(tabId());
      markSavedAs((o.name ?? "").trim(), typeof location === "undefined" ? null : location.hash.slice(1));
    }
    return r.ok ? { message: r.message } : r.message;
  },
};

export const projectFormat: ExportFormat = {
  id: "json",
  group: "project",
  label: "Project file",
  ext: PROJECT_EXT,
  icon: "file",
  help: "The whole project as a file: back it up, or open it on another device.",
  scope: "workspace",
  run({ state }) {
    return { files: [{ name: `${safeName(projectName(state))}${PROJECT_EXT}`, data: projectJson(state), type: PROJECT_MIME }] };
  },
};
