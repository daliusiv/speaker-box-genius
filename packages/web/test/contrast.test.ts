import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KIND_COLORS, LIMIT } from "../src/palette.ts";

// The dark theme's colour pairs, checked against WCAG 2.1: text 4.5:1 (1.4.3), the edges and
// icons that identify a control 3:1 (1.4.11). Disabled colours (--faint) are exempt.
const tokens = JSON.parse(readFileSync(new URL("../src/ui/tokens.json", import.meta.url), "utf8")) as { color: Record<string, string> };
const c = tokens.color;

function luminance(hex: string): number {
  const v = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const x = parseInt(v.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const SURFACES = ["bg", "card", "well", "raised"] as const;

test("text colours reach 4.5:1 on every surface", () => {
  for (const fg of ["fg", "muted", "accent", "over", "warn", "ok"]) {
    for (const bg of SURFACES) {
      const r = ratio(c[fg]!, c[bg]!);
      assert.ok(r >= 4.5, `--${fg} on --${bg} is ${r.toFixed(2)}:1`);
    }
  }
});

test("field edges and inactive icons reach 3:1 on cards and wells", () => {
  for (const fg of ["input-border", "inactive"]) {
    for (const bg of ["card", "well"]) {
      const r = ratio(c[fg]!, c[bg]!);
      assert.ok(r >= 3, `--${fg} on --${bg} is ${r.toFixed(2)}:1`);
    }
  }
});

test("the all-OK mark's green (--ok-solid, a graphic) reaches 3:1 on cards", () => {
  const r = ratio(c["ok-solid"]!, c.card!);
  assert.ok(r >= 3, `--ok-solid on --card is ${r.toFixed(2)}:1`);
});

test("index.html's boot colours match the tokens, so the page doesn't change colour as the app starts", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  assert.match(html, new RegExp(`<meta name="theme-color" content="${c.card}"`));
  assert.match(html, new RegExp(`html\\{background:${c.bg};color:${c.fg};`));
  assert.match(html, new RegExp(`\\.boot\\{[^}]*color:${c.muted}\\}`));
});

test("#993: a menu's separator shows on the open menu's surface", () => {
  const css = readFileSync(new URL("../src/ui/ui.css", import.meta.url), "utf8");
  const rule = /\.ui-menu-sep\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const line = /border-top:[^;]*var\(--([\w-]+)\)/.exec(rule)?.[1];
  assert.ok(line, "the separator draws a top border from a colour token");
  // --divider (table rows) on --raised was 1.01:1: not there at all.
  const r = ratio(c[line]!, c.raised!);
  assert.ok(r >= 1.4, `--${line} on --raised is ${r.toFixed(2)}:1`);
});

test("#1365: an open menu's own colours read on its surface and on the picked row", () => {
  // Text 4.5:1 on the menu surface (--raised): group headings, option titles, units and lines.
  for (const fg of ["menu-head", "menu-fg", "menu-muted"]) {
    const r = ratio(c[fg]!, c.raised!);
    assert.ok(r >= 4.5, `--${fg} on --raised is ${r.toFixed(2)}:1`);
  }
  // The picked row: its title 4.5:1, the tick (an icon) 3:1.
  const title = ratio(c["menu-fg"]!, c["menu-hover"]!);
  assert.ok(title >= 4.5, `--menu-fg on --menu-hover is ${title.toFixed(2)}:1`);
  const tick = ratio(c["menu-check"]!, c["menu-hover"]!);
  assert.ok(tick >= 3, `--menu-check on --menu-hover is ${tick.toFixed(2)}:1`);
});

test("#1367: the scrollbar thumb reaches 3:1 on cards and the canvas", () => {
  const css = readFileSync(new URL("../src/ui/ui.css", import.meta.url), "utf8");
  const rule = /::-webkit-scrollbar-thumb\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const thumb = /background:\s*var\(--([\w-]+)\)/.exec(rule)?.[1];
  assert.ok(thumb, "the thumb is drawn from a colour token");
  assert.match(css, new RegExp(`scrollbar-color:\\s*var\\(--${thumb}\\) transparent`), "Firefox gets the same thumb on a clear track");
  for (const bg of ["card", "bg"]) {
    const r = ratio(c[thumb]!, c[bg]!);
    assert.ok(r >= 3, `--${thumb} on --${bg} is ${r.toFixed(2)}:1`);
  }
});

/** Asserts each [foreground, background] token pair reaches `min`. */
function reaches(min: number, pairs: [string, string][]) {
  for (const [fg, bg] of pairs) {
    const r = ratio(c[fg]!, c[bg]!);
    assert.ok(r >= min, `--${fg} on --${bg} is ${r.toFixed(2)}:1`);
  }
}
const pairs = (fgs: string[], bgs: string[]) => fgs.flatMap((fg) => bgs.map((bg): [string, string] => [fg, bg]));

test("graphite: text tones reach 4.5:1 on the surfaces they sit on", () => {
  reaches(4.5, [
    ...pairs(["label", "head", "fg", "muted"], ["chart", "card-head", "well-half"]),
    ...pairs(["label", "fg", "tint-fg"], ["tint"]),
    ["on-primary", "primary"],
    ["over", "over-fill"],
    ...pairs(["accent", "over", "warn"], ["card-head", "well-half"]),
  ]);
});

test("graphite: edges that carry a state reach 3:1 on cards", () => {
  reaches(3, [...pairs(["tint-edge", "primary-border", "over-edge"], ["card"]), ["input-border", "well-half"]]);
});

/**
 * The edges a stylesheet gives a selector, in order: whole or one side, in any rule (one inside an @media counts as any other).
 * Not seen: border-width and border-style on their own, and a selector whose brackets hold a comma before more brackets (":is(.a, :not(.b))").
 */
function edgesOf(sheet: string, sel: string): string[] {
  const css = sheet.replace(/\/\*[\s\S]*?\*\//g, "");
  // Selectors part at commas outside brackets; a rule's last declaration may have no ";".
  const rules = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1]!.split(/,(?![^()]*\))/).map((x) => x.trim()), body: m[2]! }));
  const edge = /(?:^|[\s;])border(?:-(?:top|right|bottom|left|(?:block|inline)(?:-(?:start|end))?))?(?:-color)?:([^;]*)/g;
  return rules.filter((r) => r.sels.includes(sel)).flatMap((r) => [...r.body.matchAll(edge)].map((m) => m[1]!.trim()));
}

test("the scan for a field's edge finds it however the rule is written", () => {
  assert.deepEqual(edgesOf(".a,\n.b { border: 1px solid red; }", ".b"), ["1px solid red"]);
  assert.deepEqual(edgesOf(".a, .b:not(.c, .d) { border-color: red; }", ".a"), ["red"], "a one-line selector list");
  assert.deepEqual(edgesOf(".a { color: blue; border-color: red }", ".a"), ["red"], "a last declaration with no ;");
  assert.deepEqual(edgesOf("@media (x) { .a { border-top-color: red; border-left: 0; } }", ".a"), ["red", "0"], "one side only, in an @media");
  assert.deepEqual(edgesOf(".a { border-radius: 4px; /* border: 1px */ }", ".a"), [], "not a radius, not a comment");
});

test("every kind of field draws its edge with --input-border, so they all match", () => {
  const css = readFileSync(new URL("../src/ui/ui.css", import.meta.url), "utf8");
  // A button in a field's place (the last three) looks like a field too.
  for (const sel of [
    ".ui-number",
    ".ui-text",
    ".ui-stepper",
    ".ui-compact",
    ".ui-switch",
    ".ui-button.ui-menu-field",
    ".ui-button.ui-field-button",
    '.ui-field .ui-button:not([data-variant="ghost"]):not(:disabled)',
    ".ui-card-body .ui-menu-select .ui-button:not(:disabled)",
    '.ui-section-body .ui-menu > .ui-button:not([data-variant="ghost"]):not(:disabled)',
  ]) {
    const edges = edgesOf(css, sel);
    assert.ok(edges.length, `${sel} has an edge`);
    // Each of them, so a later rule can't give the same field another edge.
    for (const e of edges) assert.match(e, /var\(--input-border\)$/, `${sel}: ${e}`);
  }
});

test("graphite: every box type's first curve colour reaches 3:1 on the chart", () => {
  for (const [name, color] of [...Object.entries(KIND_COLORS).map(([kind, shades]) => [kind, shades[0]!]), ["the Xmax limit", LIMIT.xmax]] as [string, string][]) {
    const r = ratio(color, c.chart!);
    assert.ok(r >= 3, `${name} (${color}) on --chart is ${r.toFixed(2)}:1`);
  }
});

test("graphite: the printed workshop pack keeps its own light colours", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const at = css.indexOf("body.print-build #print-root .workshop-pack {");
  assert.ok(at >= 0, "the workshop pack has its own colours");
  const rule = css.slice(at, css.indexOf("}", at));
  // --chart, --label and --head: its charts are the app's, so they need the light values too.
  for (const decl of ["--bg: #fff;", "--card: #fff;", "--fg: #111;", "--chart: #fff;", "--label: #555;", "--head: #111;"]) assert.ok(rule.includes(decl), decl);
});

test("graphite: the stylesheet keeps the chart rules of the plan", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  /** The first rule whose selector stands alone at the start of a line. */
  const rule = (sel: string) => {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, `${sel} has a rule`);
    return css.slice(at, css.indexOf("}", at));
  };
  assert.match(rule("td.over"), /font-weight: 600;/);
  assert.match(rule(".limit-label"), /stroke: var\(--chart\);/);
  assert.match(rule(".cursor-dot"), /stroke: var\(--chart\);/);
  assert.match(rule(".guide-label"), /font-weight: 600;/);
  assert.match(rule(".grid.minor"), /opacity: 0\.6;/);
});
