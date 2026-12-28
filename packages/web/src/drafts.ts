import { plainName } from "./driverName.ts";
import type { Saved } from "./formats/project.ts";
import { canonical, viewOf, wayCount, wayCountLabel } from "./speaker.ts";
import { encodeState, type AppState } from "./state.ts";
import { localStore, sessionStore } from "./browserStore.ts";

/**
 * Drafts: the last few projects, kept in this browser automatically (no name, no Save). Each tab
 * keeps its own draft (by a per-tab id), so two tabs never overwrite each other's work; opening
 * another project in a tab starts a new draft, so the one it replaces stays in Recent.
 */
const KEY = "sbg.drafts";
const TAB = "sbg.draft-id";
/** Drafts kept; the oldest go past this. */
export const MAX_DRAFTS = 5;

export interface Draft {
  /** The tab (or the resumed draft it took over) that writes it. */
  id: string;
  name: string;
  savedAt: string;
  /** When its tab last had it open (hidden or left), if later than the last change: the resume toast's age (T-087). */
  seenAt?: string;
  /** The same "z=…" (or "s=…") string a share link carries. */
  hash: string;
}

const local = localStore;
const session = sessionStore;

/** Browser storage can be missing, full or blocked (private mode): never let that break the app. */
export function readDrafts(store = local()): Draft[] {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? "[]");
    return Array.isArray(v)
      ? v.filter((x) => x && typeof x.id === "string" && typeof x.name === "string" && typeof x.hash === "string" && typeof x.savedAt === "string")
      : [];
  } catch {
    return [];
  }
}

function writeDrafts(list: Draft[], store = local()): boolean {
  if (!store) return false;
  try {
    store.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether drafts can be kept here (storage there and writable). With `entry`, the draft about to
 * be written is written and its result counts: a full store still accepts a rewrite of what it
 * already holds, but not a bigger entry (#1318).
 */
export function canKeepDrafts(entry?: Omit<Draft, "savedAt"> | null, store = local(), now = new Date()): boolean {
  if (entry) return putDraft(entry, now, store);
  if (!store) return false;
  try {
    store.setItem(KEY, store.getItem(KEY) ?? "[]");
    return true;
  } catch {
    return false;
  }
}

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** This tab's draft id (made on first use, kept for the tab's life). */
export function tabId(store = session()): string {
  try {
    const id = store?.getItem(TAB);
    if (id) return id;
    const made = newId();
    store?.setItem(TAB, made);
    return made;
  } catch {
    return (fallbackId ??= newId());
  }
}
let fallbackId: string | null = null;

/** Write into this draft from now on (a resumed or reopened draft carries on in place). */
export function takeDraftId(id: string, store = session()): void {
  fallbackId = id;
  try {
    store?.setItem(TAB, id);
  } catch {
    // this visit only
  }
}

/** A new draft for this tab: the project it held stays in Recent as it was. */
export function newDraft(store = session()): string {
  const id = newId();
  takeDraftId(id, store);
  return id;
}

/** Keep (or update) a draft: newest first, one per id, at most MAX_DRAFTS. */
export function putDraft(d: Omit<Draft, "savedAt">, now = new Date(), store = local()): boolean {
  const list = readDrafts(store);
  // Unchanged (same draft, same project): rewrite the list as it is, so its "autosaved" time and
  // Recent's order stay the last change's; the write still tests the store (#1318).
  const same = list.find((x) => x.id === d.id && x.hash === d.hash && x.name === d.name);
  if (same) return writeDrafts(list, store);
  const entry: Draft = { ...d, savedAt: now.toISOString() };
  return writeDrafts([entry, ...list.filter((x) => x.id !== d.id)].slice(0, MAX_DRAFTS), store);
}

/** The tab is hidden or left: its draft was open until now (Recent's order and "autosaved" time stay the last change's). */
export function seeDraft(id: string, now = new Date(), store = local()): boolean {
  const list = readDrafts(store);
  if (!list.some((x) => x.id === id)) return false;
  return writeDrafts(list.map((x) => (x.id === id ? { ...x, seenAt: now.toISOString() } : x)), store);
}

/** How long ago the draft was last open (the resume toast). */
export const lastOpenAt = (d: Draft): string => (d.seenAt && Date.parse(d.seenAt) > Date.parse(d.savedAt) ? d.seenAt : d.savedAt);

export function removeDraft(id: string, store = local()): Draft[] {
  const list = readDrafts(store).filter((x) => x.id !== id);
  writeDrafts(list, store);
  return list;
}

/**
 * What to keep when the page is hidden or closed. An edit's short link takes a moment (a 150 ms
 * wait, then the deflate), so an edit made just before the tab closes has none yet: its long
 * form, made at once, is kept instead (#1215). `linked` is the last state a short link was made
 * for; `waiting`: the project was only just opened (nothing of the user's to keep yet).
 */
export function draftOnHide(o: {
  state: AppState;
  linked: { state: AppState; hash: string } | null;
  pending: { hash: string; name: string } | null;
  waiting: boolean;
  untouched: boolean;
}): { hash: string; name: string } | null {
  if (o.waiting || o.untouched || !o.linked || o.linked.state === o.state) return o.pending;
  return { hash: encodeState(o.state), name: draftName(o.state) };
}

/** A driver's model without the brand or "(edited)"-style notes. */
function model(s: AppState): string {
  const name = plainName(s.driverName);
  const brand = s.driverBrand.trim();
  const m = brand && name.toLowerCase().startsWith(brand.toLowerCase() + " ") ? name.slice(brand.length).trim() : name;
  return m || "Untitled";
}

/** A draft's name, made from the project: "RSS315HF-4 · 3 boxes" or "SB17NRX + DC28FS 2-way". */
export function draftName(s: AppState): string {
  const c = canonical(s);
  const n = wayCount(c);
  if (n > 1) {
    const models = Array.from({ length: n }, (_, i) => model(viewOf(c, i)));
    return `${models.join(" + ")} ${wayCountLabel(c)}-way`;
  }
  const boxes = c.designs.length;
  return `${model(c)} · ${boxes} ${boxes === 1 ? "box" : "boxes"}`;
}

/** Recent projects: drafts and named saves together, newest first. */
export type RecentItem = { kind: "draft"; draft: Draft } | { kind: "saved"; saved: Saved };
export const recentAt = (r: RecentItem) => Date.parse(r.kind === "draft" ? r.draft.savedAt : r.saved.savedAt) || 0;
export const recentName = (r: RecentItem) => (r.kind === "draft" ? r.draft.name : r.saved.name);
export function recentItems(drafts: readonly Draft[], saved: readonly Saved[]): RecentItem[] {
  return [...drafts.map((draft) => ({ kind: "draft" as const, draft })), ...saved.map((s) => ({ kind: "saved" as const, saved: s }))].sort((a, b) => recentAt(b) - recentAt(a));
}
