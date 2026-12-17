import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The "Loading the simulator…" text in index.html is replaced by the app. A vertical margin on it
// collapses through #root into <body>, so the whole page moved when the app started (CLS ~0.12 on
// computers). Padding keeps body at the top.
// A first visit on a slow tablet showed the boot text for ~10 s with nothing moving, so the page looked like
// plain text. The boot screen is a loading bar (CSS only: it moves before any script arrives) and a status line.
test("boot screen shows a CSS loading bar and a status line, and a still-loading line later", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  assert.match(html, /<div class="boot-bar" aria-hidden="true"><i><\/i><\/div>/);
  assert.match(html, /\.boot-bar i\{[^}]*animation:boot-run /);
  assert.match(html, /<p class="boot-msg" role="status">Loading the simulator…<\/p>/);
  assert.match(html, /\.boot-slow\{[^}]*opacity:0;animation:boot-show [^}]* 8s forwards\}/);
});

test("boot text spaces itself with padding, not a margin that moves body", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  const rule = /\.boot\{([^}]*)\}/.exec(html)?.[1];
  assert.ok(rule, "no .boot rule in index.html");
  const margin = /(?:^|;)margin:([^;]*)/.exec(rule)?.[1]?.trim().split(/\s+/) ?? [];
  assert.ok(margin.length === 0 || ["0", "0px"].includes(margin[0]!), `.boot margin-top must be 0, got "${margin.join(" ")}"`);
  assert.ok(!/margin-top:\s*[1-9]/.test(rule), ".boot has a margin-top");
});
