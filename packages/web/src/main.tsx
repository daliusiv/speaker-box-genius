// First, so errors while the app starts are caught too (crash reports and usage stats, see /privacy/).
import { track } from "./telemetry.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { AppFallback } from "./ViewFallback.tsx";
import { decodeStateAny, hasProjectLink } from "./state.ts";
import "@fontsource-variable/inter/opsz.css";
import "./styles.css";
import "./ui/tokens.css";
import "./ui/ui.css";
import "./ui/theme.css";
import "./driver-card.css";
import "./boxes.css";
import "./signal.css";
import "./build.css";
import "./settings.css";
import "./library.css";
import "./speaker.css";
import "./checks.css";
import "./headroom.css";
import "./submit-dialog.css";
import "./fallback.css";
import { linkRef, referrerBucket, withoutRef } from "./telemetrySchema.ts";
import { nudgeTracker } from "./nudgeUsage.ts";
import { SHARED_LINK, VISITED_BEFORE } from "./start.ts";
import { guardDomForTranslation } from "./domGuard.ts";
import { markClassicScrollbars } from "./ui/scrollbars.ts";
import { readDrafts, takeDraftId, type Draft } from "./drafts.ts";
import { keepSavedAs } from "./formats/project.ts";
// Distances from where Build cuts ports and PRs (#1065): registered on load.
import "./ventPlace.ts";

// Before the first render: a page the browser translates must not blank the app (see domGuard.ts).
guardDomForTranslation();
markClassicScrollbars();

// A short link is compressed, and decompressing is asynchronous: read it before the first
// render so a shared design never flashes the defaults first. The plain address (or the
// installed app) opens the last project kept in this browser instead of the example.
start().then(
  ({ initial, resumed }) => render(initial, resumed),
  () => render(null, null),
);

async function start(): Promise<{ initial: Awaited<ReturnType<typeof decodeStateAny>>; resumed: Draft | null }> {
  const initial = await decodeStateAny(location.hash);
  // A damaged project link opens the last project, as the plain address does (#1301 item 4); the app says the link couldn't be opened.
  const damaged = !initial && hasProjectLink(location.hash);
  if (initial || SHARED_LINK || (location.hash && location.hash !== "#" && !damaged)) {
    // A reload keeps the save this tab's project is; a link to another project doesn't (#1152).
    keepSavedAs(initial ? location.hash.slice(1) : null);
    return { initial, resumed: null };
  }
  for (const d of readDrafts()) {
    const s = await decodeStateAny(d.hash).catch(() => null);
    if (!s) continue;
    takeDraftId(d.id);
    keepSavedAs(d.hash);
    return { initial: s, resumed: d };
  }
  keepSavedAs(null);
  return { initial: null, resumed: null };
}

// A link from the MCP server carries ?ref=mcp: count it as where the visit came from (GoatCounter gets it
// from the tag in index.html), then drop it so the address bar is the plain share link again.
const REF = linkRef(location.search);
if (REF) history.replaceState(history.state, "", `${location.pathname}${withoutRef(location.search)}${location.hash}`);

// ↑/↓ nudges in number boxes: one usage event per burst (nudgeUsage.ts).
const nudged = nudgeTracker();
document.addEventListener("keydown", (e) => {
  const n = nudged(e);
  if (n) track("value_nudged", n);
});

function render(initial: Awaited<ReturnType<typeof decodeStateAny>>, resumed: Draft | null) {
  const referrer = REF ?? referrerBucket(document.referrer, location.hostname);
  track("app_opened", {
    entry: resumed ? "resume" : initial ? "share_link" : SHARED_LINK ? "shared_results" : "new",
    referrer,
    ...(VISITED_BEFORE !== null && { returning: VISITED_BEFORE ? "yes" : "no" }),
  });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppFallback>
        <App initial={initial} resumed={resumed} badLink={hasProjectLink(location.hash) && (!initial || resumed !== null)} />
      </AppFallback>
    </StrictMode>,
  );
}

// Offline support: the service worker saves the app and the driver database.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
