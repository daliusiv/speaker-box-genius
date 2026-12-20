import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TOKENS_CSS, generate, readTokens } from "../scripts/tokens.ts";
import {
  compare,
  fileBudget,
  isCustomProperty,
  measure,
  readBudget,
  readLists,
  placementIn, reservedIn,
  sortFiles,
  stylesCss,
  styleKeys,
  uncheckedIn,
  type Budget,
} from "../scripts/uiBudget.ts";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("tokens.css is generated from tokens.json (run pnpm tokens)", () => {
  assert.equal(readFileSync(TOKENS_CSS, "utf8"), generate(readTokens()));
});

test("tokens.json colours match styles.css :root, the guides' source", () => {
  const root = read("src/styles.css").match(/:root\s*\{([^}]*)\}/)![1]!;
  const css = Object.fromEntries([...root.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));
  assert.deepEqual(readTokens().color, css);
});

test("scales: a 4 px space grid; on touch, controls 34 px to see and 44 px to tap", () => {
  const t = readTokens();
  for (const [k, v] of Object.entries(t.space)) assert.equal(v % 4, 0, `--space-${k} is ${v} px`);
  assert.ok(t.size.control!.touch >= 34 && t.size.tap!.touch >= 44 && t.size.row!.touch >= t.size.tap!.touch);
  assert.ok(t.size.tap!.touch >= 44, "touch keeps 44 px tap areas");
  assert.ok(t.size.tap!.default >= t.size.control!.default, "the tap area is never smaller than the control");
  // Inputs on touch screens use 16 px text or larger, or iOS zooms the page in on focus.
  const field = t.text.field!;
  assert.ok(typeof field !== "number" && field.touch >= 16);
  const sizes = new Set(Object.values(t.text).flatMap((v) => (typeof v === "number" ? [v] : [v.default, v.touch])));
  assert.ok(sizes.size <= 7, "seven text sizes at most");
});

test("numbers use tabular figures: every numeric input and readout", () => {
  const ui = read("src/ui/ui.css");
  const rule = ui.match(/([^{}]+)\{\s*font-variant-numeric: var\(--font-numeric\);\s*\}/)![1]!;
  for (const sel of ['input[inputmode="decimal"]', 'input[inputmode="numeric"]', "output", "td.num", ".tnum", "[data-numeric]"]) assert.ok(rule.includes(sel), `${sel} is tabular`);
  assert.equal(readTokens().numeric, "tabular-nums");
  // The numeric components set an inputmode, so the rule reaches them.
  assert.match(read("src/ui/NumberField.tsx"), /inputMode=\{props\.inputMode \?\? "decimal"\}/);
  assert.match(read("src/ui/Stepper.tsx"), /inputMode="numeric"/);
  assert.match(read("src/ui/Readout.tsx"), /<output>/);
});

test("migrated screens use src/ui/ components, not raw form elements", () => {
  const { tsx } = readLists();
  const files = tsx.flatMap((g) => globSync(g, { cwd: WEB }));
  assert.ok(files.length > 0, "the list matches files");
  for (const f of files) {
    const src = readFileSync(`${WEB}/${f}`, "utf8");
    const raw = src.match(/<(button|input|select|textarea)[\s>]/);
    assert.equal(raw, null, `${f} has a raw <${raw?.[1]}>: use the src/ui/ component`);
  }
});

test("migrated screens set inline styles only through CSS custom properties", () => {
  for (const f of sortFiles().migrated) {
    if (!/^src\/[^/]+\.tsx$/.test(f)) continue; // the /ui catalogue draws the tokens themselves
    for (const keys of styleKeys(readFileSync(`${WEB}/${f}`, "utf8")))
      for (const k of keys) assert.ok(isCustomProperty(k), `${f}: style={{ ${k}: … }}; set a --custom-property and use it in the stylesheet`);
  }
});

test("every screen file is migrated, exempt or frozen legacy: new files are born migrated", () => {
  const { all, migrated, exempt } = sortFiles();
  const budget = readBudget();
  for (const f of exempt) assert.ok(!migrated.has(f), `${f} is both migrated and exempt`);
  for (const f of all) {
    if (migrated.has(f) || exempt.has(f)) continue;
    assert.ok(budget.legacy[f], `${f} is new: add it to lint-migrated.json "tsx" and build it from src/ui/`);
  }
});

test("UI freeze: styles.css, legacy screens and reserved class names stay within lint-budget.json", () => {
  const { up, down } = compare(measure(), readBudget());
  assert.deepEqual(up, [], "Over budget: build it from src/ui/ instead of adding to the legacy code.");
  assert.deepEqual(down, [], "Under budget, well done: run pnpm ui:budget --write to lower it.");
});

test("UI freeze: the measures catch one more rule, raw button, inline style or reserved class", () => {
  const legacy = new Set(["tune", "secondary"]);
  const tsx = `<div className="tune card"><button className={x ? "secondary" : \`tune \${y}\`} style={{ color: c }} /><Button className="ok" /></div>`;
  assert.deepEqual(fileBudget(tsx, legacy), { raw: 1, style: 1, legacyClasses: 3 });
  assert.equal(fileBudget(`${tsx}<select>`, legacy).raw, 2);

  assert.deepEqual(styleKeys(`<a style={{ "--way": c, ["--x" as string]: f(a, b) }} /><b style={{ background: c }} />`), [['"--way"', '["--x" as string]'], ["background"]]);
  assert.ok(isCustomProperty('"--way"') && isCustomProperty('["--x" as string]') && !isCustomProperty("background"));

  assert.equal(reservedIn(".a .hint, .b { x: 1 } .ui-hint {} .row-x {} @media (x) { .chip {} }"), 2);
  assert.deepEqual(stylesCss(".a {}\n@media (x) {\n  .b {}\n}"), { lines: 4, rules: 2 });

  const base: Budget = {
    stylesCss: { lines: 10, rules: 2 },
    legacy: { "src/A.tsx": { raw: 1, style: 0, legacyClasses: 3 } },
    reservedClasses: { "src/a.css": 1 },
    placement: { "src/a.css": 2 },
    migratedClasses: { "src/M.tsx": 2 },
    exempt: { "src/C.tsx": { raw: 1, style: 1 } },
    unchecked: ["old"],
  };
  const now = structuredClone(base);
  assert.deepEqual(compare(now, base), { up: [], down: [] });
  now.stylesCss.rules = 3;
  now.legacy["src/A.tsx"]!.raw = 2;
  now.legacy["src/B.tsx"] = { raw: 0, style: 0, legacyClasses: 0 };
  now.reservedClasses["src/b.css"] = 1;
  now.placement["src/b.css"] = 1;
  now.migratedClasses["src/M.tsx"] = 3;
  now.migratedClasses["src/N.tsx"] = 1;
  now.exempt["src/C.tsx"]!.style = 2;
  now.unchecked.push("new");
  assert.equal(compare(now, base).up.length, 9);
  assert.equal(compare(base, now).down.length, 9);

  // A surface marked check: false is listed; checked ones and nested objects are not.
  const surfaces = `export const SURFACES: Record<string, Surface> = {\n  a: { files: [], check: true, open },\n  "b-c": {\n    files: [],\n    check: false,\n    open: async () => { const x = { check: false }; },\n  },\n  d: {\n    check: true,\n  },\n};`;
  assert.deepEqual(uncheckedIn(surfaces), ["b-c"]);

  // #942: text and outer spacing are counted; background-color, border-color and padding are not.
  assert.equal(placementIn(".a { font-size: 1px; margin-top: 0; color: red; background-color: x; border-color: y; padding: 0 } .b{line-height:1;font-weight:6}"), 5);
});

test("kit parts draw icons with <Icon>, never a text glyph (▾ ▼ × ‹ › ⌕) on its own", () => {
  for (const f of globSync("src/ui/*.tsx", { cwd: WEB })) {
    const src = readFileSync(`${WEB}/${f}`, "utf8");
    assert.doesNotMatch(src, />\s*[▾▼×‹›⌕]\s*</, `${f}: a glyph used as an icon`);
  }
});

test("section spacing is the kit's alone: no screen stylesheet pads or spaces a section's body (#1725)", () => {
  const kit = read("src/ui/ui.css");
  assert.match(kit, /\.ui-section-body \{[^}]*padding: var\(--size-section-top\) var\(--space-4\) var\(--size-section-bottom\);/);
  // A rule whose last part is the body, or that picks out the body's first or last child.
  const BODY = /\.ui-section-body(?:[^\s>+~,{]*|\s*[>\s]\s*[^\s>+~,{]*:(?:first|last)-child[^\s>+~,{]*)\s*(?:,|$)/;
  const spaces = (css: string) =>
    [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => m[1]!.split(",").some((sel) => BODY.test(sel.trim())) && /(?:^|[;\s])(?:padding|margin)(?:-[a-z-]+)?\s*:/.test(m[2]!))
      .map((m) => m[1]!.trim());
  for (const f of globSync("src/**/*.css", { cwd: WEB })) if (f !== "src/ui/ui.css") assert.deepEqual(spaces(read(f)), [], f);
  // The check catches what it is for, and leaves the grid and corner rules alone.
  assert.equal(spaces(".sg-list .ui-section-body { padding-bottom: var(--space-6); }").length, 1);
  assert.equal(spaces(".a, .sg-list .ui-section-body > :first-child { margin-top: 0; }").length, 1);
  assert.equal(spaces(".sg-list .ui-section-body { display: grid; }").length, 0);
  assert.equal(spaces(".ui-section-body .row { margin: 0; }").length, 0);
});

test("Split and InlineFields: ui.css's @container widths are tokens.json's `container` widths", () => {
  const t = JSON.parse(read("src/ui/tokens.json")) as { container: Record<string, number> };
  const css = read("src/ui/ui.css");
  const at = (sel: string) => [...css.matchAll(/@container \(min-width: (\d+)px\) \{\s*([^{]+)\{/g)].filter((m) => m[2]!.includes(sel)).map((m) => Number(m[1]));
  assert.deepEqual(at('[data-kind="even"]'), [t.container["split-even"]]);
  assert.deepEqual(at('[data-kind="aside"]'), [t.container["split-aside"]]);
  assert.deepEqual(at(".ui-inline-fields"), [t.container["inline-fields"]]);
});
