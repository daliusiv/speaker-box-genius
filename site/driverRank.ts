/**
 * "How it compares" on a driver page, and the one-line verdict made from it: how the driver does
 * against the other driver pages of its size and type, on four numbers the pages already have.
 *
 * The ranks move whenever a driver is added, so both parts are marked volatile: they stay out of
 * the sitemap's content hash (site/sitemap.ts), and a new driver doesn't date every other page.
 */
import { sensitivity1W } from "../packages/engine/src/index.ts";
import { doubtsXmax } from "../packages/db-tools/src/plausibility.ts";
import { sizeSlug, typeLabel, type DriverPage } from "./driverPage.ts";

/** Fewest drivers a comparison is made with: the group's, and each row's own. */
export const RANK_POOL_MIN = 10;
/** Fewest rows the section is shown with. */
const RANK_ROWS_MIN = 2;
/** The verdict names the strongest rank from this share up, and the weakest from its mirror down (%). */
const VERDICT_STRONG = 75;
const VERDICT_WEAK = 25;

type RankKey = "f3" | "loudness" | "xmax" | "pe";

interface RankRow {
  name: string;
  /** The page's own value, or undefined when the driver has none (the row is then left out). */
  value: (p: DriverPage) => number | undefined;
  text: (v: number) => string;
  /** A lower value ranks better (F3). */
  lowerBetter?: boolean;
  /** "Deeper" in "Deeper than 84 %". */
  better: string;
  /** The verdict's words, before "than 84 % of the 8-inch woofers here". */
  strong: string;
  weak: string;
}

const round1 = (v: number) => String(Math.round(v * 10) / 10);

const ROWS: Record<RankKey, RankRow> = {
  f3: {
    name: "Bass depth",
    value: (p) => p.designs.find((d) => d.design.kind === "vented")?.result.summary.f3 ?? undefined,
    text: (v) => `${round1(v)} Hz`,
    lowerBetter: true,
    better: "Deeper",
    strong: "goes deeper",
    weak: "goes less deep",
  },
  // At 1 W, not 2.83 V: there a 4 Ω driver would gain 3 dB for drawing twice the power.
  loudness: {
    name: "Loudness at 1 W",
    value: (p) => sensitivity1W(p.rec.ts) ?? undefined,
    text: (v) => `≈ ${round1(v)} dB`,
    better: "Louder",
    strong: "plays louder per watt",
    weak: "plays quieter per watt",
  },
  xmax: {
    name: "Cone travel (Xmax)",
    value: (p) => (doubtsXmax(p.flags.map((f) => f.code)) ? undefined : p.rec.ts.xmax_mm),
    text: (v) => `${Number(v.toPrecision(3))} mm`,
    better: "More",
    strong: "has more cone travel",
    weak: "has less cone travel",
  },
  pe: {
    name: "Power rating",
    value: (p) => p.rec.ts.pe_w,
    text: (v) => `${v >= 1 ? Math.round(v) : v} W`,
    better: "More",
    strong: "has a higher power rating",
    weak: "has a lower power rating",
  },
};
const KEYS = Object.keys(ROWS) as RankKey[];

export interface Rank {
  key: RankKey;
  value: number;
  /** Drivers the row compares, this one included: those of the group that have its value. */
  of: number;
  /** Share of them strictly worse, and strictly better (%), rounded, 99 at most: the driver itself is one of them. */
  worse: number;
  better: number;
  /** Where the driver and the group's median sit on the bar (%, right is better). */
  at: number;
  median: number;
}

export interface Ranks {
  /** Drivers in the group, this one included. */
  count: number;
  /** "8-inch woofers" */
  group: string;
  rows: Rank[];
}

/** The value at share t (0–1) of sorted values, interpolated. */
export function quantile(sorted: readonly number[], t: number): number {
  const i = t * (sorted.length - 1);
  const a = Math.floor(i);
  const b = Math.min(a + 1, sorted.length - 1);
  return sorted[a]! + (sorted[b]! - sorted[a]!) * (i - a);
}

/** One driver's rank among `values` (its own included): the bar runs from their 5th to 95th percentile. */
export function rankIn(value: number, values: readonly number[], lowerBetter = false): Omit<Rank, "key"> {
  const sorted = [...values].sort((a, b) => a - b);
  const lo = quantile(sorted, 0.05);
  const hi = quantile(sorted, 0.95);
  const place = (v: number) => {
    const t = hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0.5;
    return 100 * (lowerBetter ? 1 - t : t);
  };
  const below = sorted.filter((v) => v < value).length;
  const above = sorted.filter((v) => v > value).length;
  const share = (n: number) => Math.min(99, Math.round((100 * n) / sorted.length));
  return { value, of: sorted.length, worse: share(lowerBetter ? above : below), better: share(lowerBetter ? below : above), at: place(value), median: place(quantile(sorted, 0.5)) };
}

/** "woofers", "full-range drivers": a kind of driver, in the plural. */
export function kindPlural(rec: Parameters<typeof typeLabel>[0]): string {
  const one = typeLabel(rec);
  return one === "midbass" || one === "midrange" ? `${one} drivers` : `${one}s`;
}

interface Group {
  pages: DriverPage[];
  values: Record<RankKey, number[]>;
}
const groupsOnce = new WeakMap<readonly DriverPage[], Map<string, Group>>();

/** Every group the pages fall in, with its values: "8|woofer" (size and type) and "8|" (size alone). Made once per page list. */
function groupsOf(pages: readonly DriverPage[]): Map<string, Group> {
  let groups = groupsOnce.get(pages);
  if (groups) return groups;
  groups = new Map();
  for (const p of pages) {
    if (p.rec.size_in === undefined) continue;
    for (const key of [`${p.rec.size_in}|${p.rec.type}`, `${p.rec.size_in}|`]) {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { pages: [], values: { f3: [], loudness: [], xmax: [], pe: [] } }));
      g.pages.push(p);
      for (const k of KEYS) {
        const v = ROWS[k].value(p);
        if (v !== undefined) g.values[k].push(v);
      }
    }
  }
  groupsOnce.set(pages, groups);
  return groups;
}

/**
 * How a driver does among the drivers of its size and type (RANK_POOL_MIN of them or more; else
 * all of its size). Null with no group big enough, or fewer than two rows to show: a row needs
 * the driver's own value and RANK_POOL_MIN drivers that have one.
 */
export function rankOf(page: DriverPage, pages: readonly DriverPage[]): Ranks | null {
  const size = page.rec.size_in;
  if (size === undefined) return null;
  const groups = groupsOf(pages);
  const own = groups.get(`${size}|${page.rec.type}`);
  const sameType = (own?.pages.length ?? 0) >= RANK_POOL_MIN;
  const g = sameType ? own! : groups.get(`${size}|`);
  if (!g || g.pages.length < RANK_POOL_MIN) return null;
  const rows: Rank[] = [];
  for (const key of KEYS) {
    const value = ROWS[key].value(page);
    if (value === undefined || g.values[key].length < RANK_POOL_MIN) continue;
    rows.push({ key, ...rankIn(value, g.values[key], ROWS[key].lowerBetter) });
  }
  if (rows.length < RANK_ROWS_MIN) return null;
  return { count: g.pages.length, group: `${sizeSlug(size)} ${sameType ? kindPlural(page.rec) : "drivers"}`, rows };
}

const pct = (n: number) => `${n}&nbsp;%`;
const volatile = (html: string) => `<!--volatile-->${html}<!--/volatile-->`;

/**
 * One sentence from the ranks: the strongest (at least 75 % of the group is worse) and the weakest
 * (at most 25 % is worse, and most of it is better: many drivers can share one value). Empty when
 * nothing stands out.
 */
export function verdictText(r: Ranks): string {
  const strong = r.rows.filter((x) => x.worse >= VERDICT_STRONG).reduce<Rank | null>((b, x) => (b && b.worse >= x.worse ? b : x), null);
  const weak = r.rows.filter((x) => x.worse <= VERDICT_WEAK && x.better > 50).reduce<Rank | null>((b, x) => (b && b.better >= x.better ? b : x), null);
  const first = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  if (strong && weak) return `${first(ROWS[strong.key].strong)} than ${pct(strong.worse)} of the ${r.group} here, but ${ROWS[weak.key].weak} than ${pct(weak.better)} of them.`;
  if (strong) return `${first(ROWS[strong.key].strong)} than ${pct(strong.worse)} of the ${r.group} here.`;
  if (weak) return `${first(ROWS[weak.key].weak)} than ${pct(weak.better)} of the ${r.group} here.`;
  return "";
}

/** The verdict line under the page's button, with a link to the section it comes from. */
export function verdictLine(r: Ranks | null): string {
  const text = r ? verdictText(r) : "";
  return text ? volatile(`<p class="verdict">${text} <a href="#compares">How it compares</a></p>\n`) : "";
}

/** The "How it compares" section: a bar per row, the group's median as a tick. */
export function comparesSection(r: Ranks | null): string {
  if (!r) return "";
  const has = (k: RankKey) => r.rows.some((x) => x.key === k);
  const at = (v: number) => `left:${v.toFixed(1)}%`;
  const rows = r.rows
    .map((x) => {
      const row = ROWS[x.key];
      const rank = `${row.better} than ${pct(x.worse)}`;
      // Not every driver of the group has the value (#1798).
      const fewer = x.of < r.count;
      return `<li><span>${row.name}</span><span class="rk-v">${row.text(x.value)}</span><span class="rk-t" role="img" aria-label="${rank} of ${fewer ? x.of : "them"}"><i class="rk-m" style="${at(x.median)}"></i><i class="rk-d" style="${at(x.at)}"></i></span><span class="rk-p">${rank}${fewer ? `<i class="rk-n">of ${x.of}</i>` : ""}</span></li>`;
    })
    .join("");
  const notes = [
    has("f3") ? "Bass depth is the F3 of each driver's suggested ported box." : "",
    has("loudness") ? "Loudness is worked out from the T/S parameters." : "",
    has("pe") ? "Makers rate power in different ways, so read that row loosely." : "",
  ].filter(Boolean);
  return volatile(`<h2 id="compares">How it compares</h2>
<p>Compared with all ${r.count} of the ${r.group} in the database. Further right is better; the tick is the middle one.</p>
<ul class="rank">${rows}</ul>
<p class="muted">${notes.join(" ")}</p>
`);
}

export const RANK_STYLE = `
.verdict{margin:1.2rem 0 0}
.rank{margin:1.2rem 0;padding:.35rem 1rem;list-style:none;border:1px solid var(--border);border-radius:.7rem;background:var(--card)}
.rank li{display:grid;grid-template-columns:10rem 5.2rem minmax(0,1fr) 9.2rem;gap:.9rem;align-items:center;margin:0;padding:.6rem 0;font-size:.95rem;font-variant-numeric:tabular-nums}
.rank li+li{border-top:1px solid var(--border)}
.rk-v{color:var(--fg);font-weight:650;white-space:nowrap}
.rk-p{color:var(--muted);text-align:right;white-space:nowrap}
.rk-n{display:block;font-size:.85rem;font-style:normal}
.rk-t{position:relative;display:block;height:6px;border-radius:3px;background:#35404e}
.rk-m{position:absolute;top:-4px;width:2px;height:14px;margin-left:-1px;background:#acb6c3}
.rk-d{position:absolute;top:-4px;width:14px;height:14px;margin-left:-7px;border:2px solid var(--card);border-radius:50%;background:var(--accent)}
@media (max-width:600px){.rank li{grid-template-columns:minmax(0,1fr) 8.6rem;gap:.45rem .9rem}.rank .rk-v{text-align:right}}
`;
