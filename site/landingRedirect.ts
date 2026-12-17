/**
 * The landing page at / sends some visits straight on to the app at /app/, before anything is
 * drawn. The app lived at / until the landing page, so every old link still has to open it:
 *
 * - a design or a shared list in the address (`#s=…`, `#z=…`, `#assistant=…`, or any hash with `=`),
 *   a new project in the design assistant (`#assistant`, `#assistant:<goal>`);
 * - `?view=…` (the System view, from /crossover/) and `?ref=…` (links from the MCP server);
 * - the installed app (display-mode standalone; its start address was / before it moved).
 *
 * Everything else stays on the landing page, returning visitors included (Dalius, 3 Dec: / with no
 * project in the address is the landing page; the app and its last project are at /app/).
 * Section anchors on this page (`#examples`, `#faq` …) never contain `=` or start with `#assistant`.
 * Crawlers and browsers without JavaScript see the landing page.
 */

/** The inline script, first in the landing page's <head>. Plain ES5 so it runs anywhere. */
export const LANDING_REDIRECT = `<script>(function(){try{var l=location,h=l.hash,q=l.search,w=window,go=/=/.test(h)||/^#assistant(:[\\w-]+)?$/.test(h)||/[?&](view|ref)=/.test(q)||w.matchMedia&&w.matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;if(go)l.replace("/app/"+q+h)}catch(e){}})();</script>`;
