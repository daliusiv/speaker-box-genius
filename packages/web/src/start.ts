import { DEFAULT_STATE, savedOnly, type AppState } from "./state.ts";
import { decodeSharedAny, USES, type AssistantUse, type SharedResults } from "./assistant.ts";

/** The marker a new tab is opened with to start a fresh project in the design assistant. */
export const ASSISTANT_HASH = "#assistant";

/**
 * Whether this page starts in the design assistant: a tab opened with #assistant (New
 * project, or the assistant from a project that's in use), or the very first visit with no
 * link. Never for a shared link, nor for someone who has used the app before. Read once, as
 * the page loads, before the app writes its own design into the address.
 */
/** A shared list of assistant results ("#assistant=…"): the link's text, read once as the page loads. */
const SHARED_TEXT: string | null = (() => {
  if (typeof location === "undefined") return null;
  return /^#assistant=([\w-]+)$/.exec(location.hash)?.[1] ?? null;
})();
/**
 * A new project in the assistant with its goal already picked (`#assistant:car`, `#assistant:home`…;
 * the landing page's "What are you building?" tiles): the wizard opens on Limits for that use. Read once.
 */
export const ASSISTANT_USE: AssistantUse | null = (() => {
  if (typeof location === "undefined") return null;
  const u = /^#assistant:([a-z]+)$/.exec(location.hash)?.[1];
  return u && Object.hasOwn(USES, u) ? (u as AssistantUse) : null;
})();
/** Whether the page was opened from a shared list of results. */
export const SHARED_LINK = SHARED_TEXT !== null;
/** The shared list, decoded (a compressed link takes a moment); null if there's none or it's broken. */
export const SHARED_RESULTS: Promise<SharedResults | null> = SHARED_TEXT ? decodeSharedAny(SHARED_TEXT) : Promise.resolve(null);

/**
 * Whether this browser has opened the app before (null when browser storage can't be read). Read once,
 * as the page loads, before this visit marks it. Usage stats send it only as yes/no (`returning`).
 */
export const VISITED_BEFORE: boolean | null = (() => {
  try {
    return (
      localStorage.getItem("sbg.visited") !== null ||
      localStorage.getItem("sbg.tips-dismissed") !== null || // set by older versions
      localStorage.getItem("speaker-box-genius.projects") !== null
    );
  } catch {
    return null;
  }
})();
export const START_IN_ASSISTANT = (() => {
  if (typeof location === "undefined") return false;
  if (location.hash === ASSISTANT_HASH || SHARED_LINK || ASSISTANT_USE) return true;
  if (/(?:^#|&)[sz]=/.test(location.hash)) return false;
  return VISITED_BEFORE === false;
})();
try {
  localStorage.setItem("sbg.visited", "1");
} catch {
  /* unavailable */
}

/** Still the example project the app opens with (nothing changed): the assistant can start here. */
export const untouched = (s: AppState) => JSON.stringify(s, savedOnly) === JSON.stringify(DEFAULT_STATE);
