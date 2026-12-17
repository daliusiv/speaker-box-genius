/**
 * The UI freeze: what the legacy screens and styles.css hold today, so nothing gets worse while
 * screens move onto src/ui/ one at a time (test/ui-kit.test.ts compares it with lint-budget.json).
 *
 *   pnpm ui:budget           print today's numbers next to the budget
 *   pnpm ui:budget --write   lower lint-budget.json to today's numbers (after a migration)
 *
 * --write refuses to raise a number: a budget only goes down.
 */
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const WEB = fileURLToPath(new URL("..", import.meta.url));
export const BUDGET_JSON = `${WEB}lint-budget.json`;
export const MIGRATED_JSON = `${WEB}lint-migrated.json`;

/** Class names the kit or styles.css own: no other stylesheet may define them. */
export const RESERVED_CLASSES = ["hint", "row", "secondary", "link", "chip"];

export interface FileBudget {
  /** Raw <button>, <input>, <select> and <textarea>. */
  raw: number;
  /** Inline `style={{ … }}` objects. */
  style: number;
  /** className words that are classes defined in styles.css. */
  legacyClasses: number;
}
export interface Budget {
  stylesCss: { lines: number; rules: number };
  legacy: Record<string, FileBudget>;
  reservedClasses: Record<string, number>;
  /**
   * Screen stylesheets are for placement (#942): declarations that set text or outer spacing
   * (font-size, font-weight, line-height, margin*, color) belong to kit parts. Counted per file;
   * a new stylesheet has none.
   */
  placement: Record<string, number>;
  /**
   * Migrated files: className words that are styles.css classes (its look, not the kit's).
   * Counted per file; a new file has none, so new screens take their look from src/ui/.
   */
  migratedClasses: Record<string, number>;
  /** Exempt files (charts, diagrams): raw form elements and inline styles, which only fall. */
  exempt: Record<string, { raw: number; style: number }>;
  /** Surfaces in e2e/surfaces.ts the layout check skips (`check: false`): the list only shrinks. */
  unchecked: string[];
}
export interface Lists {
  tsx: string[];
  exempt: string[];
}

const read = (f: string) => readFileSync(`${WEB}${f}`, "utf8");
const noComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Selector preludes of a stylesheet's rules (at-rule preludes left out). */
export function selectors(css: string): string[] {
  return [...noComments(css).matchAll(/([^{};]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => !s.startsWith("@"));
}

export function stylesCss(css: string) {
  return { lines: css.split("\n").length, rules: selectors(css).length };
}

/** Every class name a stylesheet's selectors use. */
export function classesIn(css: string): Set<string> {
  const out = new Set<string>();
  for (const s of selectors(css)) for (const m of s.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.add(m[1]!);
  return out;
}

/** How many selectors define one of the reserved class names. */
export function reservedIn(css: string): number {
  const re = new RegExp(`\\.(${RESERVED_CLASSES.join("|")})(?![\\w-])`);
  return selectors(css).filter((s) => re.test(s)).length;
}

/** The text of a balanced `{ … }` starting at `src[at] === "{"`, without the outer braces. */
function braced(src: string, at: number): string {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at + 1, i);
  }
  return src.slice(at + 1);
}

/** The static words of every className={…} / className="…" in a TSX file. */
export function classWords(tsx: string): string[] {
  const words: string[] = [];
  for (const m of tsx.matchAll(/className=(["{])/g)) {
    const at = m.index! + "className=".length;
    const expr = m[1] === '"' ? tsx.slice(at, tsx.indexOf('"', at + 1) + 1) : braced(tsx, at);
    for (const s of expr.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)) {
      const text = (s[1] ?? s[2] ?? s[3] ?? "").replace(/\$\{[^}]*\}/g, " ");
      words.push(...text.split(/\s+/).filter(Boolean));
    }
  }
  return words;
}

/** The keys of each inline `style={{ … }}` object, one array per object. */
export function styleKeys(tsx: string): string[][] {
  const out: string[][] = [];
  for (const m of tsx.matchAll(/style=\{\{/g)) {
    const body = braced(tsx, m.index! + "style={".length);
    const keys: string[] = [];
    let depth = 0;
    let part = "";
    for (const ch of body + ",") {
      if ("([{".includes(ch)) depth++;
      if (")]}".includes(ch)) depth--;
      if (ch === "," && depth === 0) {
        const key = part.split(/:(?![^[]*\])/)[0]!.trim();
        if (key) keys.push(key);
        part = "";
      } else part += ch;
    }
    out.push(keys);
  }
  return out;
}

/** A key that sets a CSS custom property: `"--x"`, `'--x'` or `["--x" as string]`. */
export const isCustomProperty = (key: string) => /^\[?\s*["'`]--[\w-]+["'`]/.test(key);

export function fileBudget(tsx: string, legacy: Set<string>): FileBudget {
  return {
    raw: tsx.match(/<(button|input|select|textarea)[\s>]/g)?.length ?? 0,
    style: tsx.match(/style=\{\{/g)?.length ?? 0,
    legacyClasses: classWords(tsx).filter((w) => legacy.has(w)).length,
  };
}

export const readBudget = (): Budget => JSON.parse(readFileSync(BUDGET_JSON, "utf8"));
export const readLists = (): Lists => JSON.parse(readFileSync(MIGRATED_JSON, "utf8"));
const expand = (globs: string[]) => new Set(globs.flatMap((g) => globSync(g, { cwd: WEB })));

/** The screen files (src/*.tsx) sorted into migrated, exempt and the rest (legacy). */
export function sortFiles(lists = readLists()) {
  const migrated = expand(lists.tsx);
  const exempt = expand(lists.exempt);
  const all = globSync("src/*.tsx", { cwd: WEB }).sort();
  return { all, migrated, exempt, legacy: all.filter((f) => !migrated.has(f) && !exempt.has(f)) };
}

/** Declarations a placement-only stylesheet leaves to the kit: text and outer spacing. */
export function placementIn(css: string): number {
  return [...noComments(css).matchAll(/(?:^|[;{\s])(?:font-size|font-weight|line-height|margin(?:-[a-z-]+)?|color)\s*:/g)].length;
}

/** The names of the surfaces in e2e/surfaces.ts marked `check: false`. */
export function uncheckedIn(surfacesTs: string): string[] {
  const at = surfacesTs.indexOf("SURFACES");
  const body = at < 0 ? "" : braced(surfacesTs, surfacesTs.indexOf("{", surfacesTs.indexOf("=", at)));
  const out: string[] = [];
  for (const m of body.matchAll(/^ {2}("?)([\w-]+)\1: \{/gm)) {
    if (/^\s*check: false/m.test(braced(body, m.index! + m[0].length - 1))) out.push(m[2]!);
  }
  return out.sort();
}

/** Today's numbers, in the budget's shape. */
export function measure(): Budget {
  const styles = read("src/styles.css");
  const legacyClasses = classesIn(styles);
  const legacy: Record<string, FileBudget> = {};
  for (const f of sortFiles().legacy) legacy[f] = fileBudget(read(f), legacyClasses);
  const reservedClasses: Record<string, number> = {};
  const placement: Record<string, number> = {};
  for (const f of globSync("src/**/*.css", { cwd: WEB }).sort()) {
    if (f === "src/styles.css" || f === "src/ui/tokens.css") continue;
    const n = reservedIn(read(f));
    if (n > 0) reservedClasses[f] = n;
    // The kit's own stylesheets (src/ui/, the /ui catalogue) set text; screens place things.
    if (f.startsWith("src/ui/")) continue;
    const p = placementIn(read(f));
    if (p > 0) placement[f] = p;
  }
  const files = sortFiles();
  const migratedClasses: Record<string, number> = {};
  for (const f of [...files.migrated].sort()) {
    const n = fileBudget(read(f), legacyClasses).legacyClasses;
    if (n > 0) migratedClasses[f] = n;
  }
  const exempt: Record<string, { raw: number; style: number }> = {};
  for (const f of [...files.exempt].sort()) {
    const { raw, style } = fileBudget(read(f), legacyClasses);
    if (raw + style > 0) exempt[f] = { raw, style };
  }
  return { stylesCss: stylesCss(styles), legacy, reservedClasses, placement, migratedClasses, exempt, unchecked: uncheckedIn(read("e2e/surfaces.ts")) };
}

/** Where today's numbers differ from the budget: `up` must be fixed, `down` lowers the budget. */
export function compare(now: Budget, budget: Budget) {
  const up: string[] = [];
  const down: string[] = [];
  const check = (where: string, n: number, max: number | undefined) => {
    if (max === undefined ? n > 0 : n > max) up.push(`${where}: ${n}, budget ${max ?? 0}`);
    else if (max !== undefined && n < max) down.push(`${where}: ${n}, budget ${max}`);
  };
  check("src/styles.css lines", now.stylesCss.lines, budget.stylesCss.lines);
  check("src/styles.css rules", now.stylesCss.rules, budget.stylesCss.rules);
  for (const f of new Set([...Object.keys(now.legacy), ...Object.keys(budget.legacy)])) {
    const b = budget.legacy[f];
    if (!now.legacy[f]) {
      down.push(`${f}: no longer legacy`);
      continue;
    }
    if (!b) {
      up.push(`${f}: a new legacy file (new files are born migrated: add it to lint-migrated.json tsx)`);
      continue;
    }
    for (const k of ["raw", "style", "legacyClasses"] as const) check(`${f} ${k}`, now.legacy[f][k], b[k]);
  }
  for (const f of new Set([...Object.keys(now.reservedClasses), ...Object.keys(budget.reservedClasses)]))
    check(`${f} rules defining .${RESERVED_CLASSES.join("/.")}`, now.reservedClasses[f] ?? 0, budget.reservedClasses[f]);
  for (const f of new Set([...Object.keys(now.placement), ...Object.keys(budget.placement ?? {})]))
    check(`${f} text/margin declarations (screen CSS is placement only, #942)`, now.placement[f] ?? 0, budget.placement?.[f]);
  for (const f of new Set([...Object.keys(now.migratedClasses), ...Object.keys(budget.migratedClasses ?? {})]))
    check(`${f} styles.css classes (take the look from src/ui/; a placement class goes in the screen's own stylesheet)`, now.migratedClasses[f] ?? 0, budget.migratedClasses?.[f]);
  for (const f of new Set([...Object.keys(now.exempt), ...Object.keys(budget.exempt ?? {})]))
    for (const k of ["raw", "style"] as const) check(`${f} (exempt) ${k}`, now.exempt[f]?.[k] ?? 0, budget.exempt?.[f]?.[k]);
  const allowed = new Set(budget.unchecked ?? []);
  for (const s of now.unchecked) if (!allowed.has(s)) up.push(`surface ${s}: check: false (new surfaces are checked; make the screen pass the layout check)`);
  for (const s of allowed) if (!now.unchecked.includes(s)) down.push(`surface ${s}: now checked`);
  return { up, down };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const now = measure();
  const budget = readBudget();
  const { up, down } = compare(now, budget);
  if (!process.argv.includes("--write")) {
    console.log(up.length || down.length ? [...up.map((l) => `up   ${l}`), ...down.map((l) => `down ${l}`)].join("\n") : "On budget.");
  } else if (up.length) {
    console.error(`Not written: a budget only goes down.\n${up.join("\n")}`);
    process.exit(1);
  } else {
    const comment = (budget as Budget & { $comment?: string }).$comment;
    writeFileSync(BUDGET_JSON, `${JSON.stringify({ $comment: comment, ...now }, null, 2)}\n`);
    console.log(down.length ? `lint-budget.json lowered:\n${down.join("\n")}` : "On budget; nothing to lower.");
  }
}
