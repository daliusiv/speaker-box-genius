import { test } from "node:test";
import assert from "node:assert/strict";
import { comparesSection, kindPlural, quantile, rankIn, rankOf, RANK_POOL_MIN, verdictLine, verdictText, type Rank, type Ranks } from "./driverRank.ts";
import { contentHash } from "./sitemap.ts";
import type { DriverPage } from "./drivers.ts";

/** A page with just what the ranks read. */
const page = (id: string, o: { size?: number; type?: string; f3?: number; xmax?: number; pe?: number; fs?: number; doubt?: boolean } = {}) =>
  ({
    id,
    rec: { type: o.type ?? "woofer", size_in: "size" in o ? o.size : 8, ts: { fs: o.fs ?? 30, qes: 0.4, vas_l: 60, re: 6, sd_cm2: 220, xmax_mm: o.xmax, pe_w: o.pe } },
    designs: o.f3 === undefined ? [] : [{ design: { kind: "vented" }, result: { summary: { f3: o.f3 } } }],
    flags: o.doubt ? [{ code: "xmax-high", message: "" }] : [],
  }) as unknown as DriverPage;
const group = (n: number, o: (i: number) => Parameters<typeof page>[1]) => Array.from({ length: n }, (_, i) => page(`p${i}`, o(i)));

test("rankIn: shares are strictly worse and strictly better, so drivers with the same value count as neither", () => {
  const r = rankIn(5, [1, 2, 5, 5, 5, 5, 8, 9, 10, 11]);
  assert.equal(r.worse, 20);
  assert.equal(r.better, 40);
  const low = rankIn(5, [1, 2, 5, 5, 5, 5, 8, 9, 10, 11], true);
  assert.equal(low.worse, 40, "lower is better: the higher ones are worse");
  assert.equal(low.better, 20);
});

test("rankIn: the bar runs from the 5th to the 95th percentile, the better end on the right, and stays inside", () => {
  const values = Array.from({ length: 101 }, (_, i) => i);
  assert.equal(rankIn(50, values).at, 50);
  assert.equal(rankIn(50, values).median, 50);
  assert.equal(rankIn(5, values).at, 0);
  assert.equal(rankIn(0, values).at, 0);
  assert.equal(rankIn(100, values).at, 100);
  assert.equal(rankIn(5, values, true).at, 100);
  assert.equal(rankIn(3, [3, 3, 3]).at, 50, "all the same: the middle");
  assert.equal(quantile([0, 10], 0.25), 2.5);
});

test("rankOf: the same size and type from 10 drivers, else the whole size, else nothing", () => {
  const woofers = group(RANK_POOL_MIN, (i) => ({ f3: 30 + i, xmax: 4 + i, pe: 100 + i }));
  const r = rankOf(woofers[0]!, woofers)!;
  assert.equal(r.group, "8-inch woofers");
  assert.equal(r.count, 10);
  assert.deepEqual(r.rows.map((x) => x.key), ["f3", "loudness", "xmax", "pe"]);
  // Nine woofers and one subwoofer of the size: compared with all ten.
  const mixed = [...woofers.slice(0, 9), page("sub", { type: "subwoofer", f3: 25, xmax: 12, pe: 300 })];
  assert.equal(rankOf(mixed[0]!, mixed)!.group, "8-inch drivers");
  assert.equal(rankOf(mixed[9]!, mixed)!.count, 10);
  assert.equal(rankOf(woofers[0]!, woofers.slice(0, 9)), null);
  assert.equal(rankOf(page("x", { size: undefined, f3: 30 }), woofers), null);
});

test("rankOf: a row without the driver's own value is left out, and so is a doubtful Xmax; fewer than two rows, no section", () => {
  const all = group(12, (i) => ({ f3: 30 + i, xmax: 4 + i, pe: 100 }));
  const keys = (p: DriverPage) => rankOf(p, [...all, p])!.rows.map((x) => x.key);
  assert.deepEqual(keys(page("a", { f3: 30, pe: 100 })), ["f3", "loudness", "pe"]);
  assert.deepEqual(keys(page("b", { f3: 30, xmax: 5 })), ["f3", "loudness", "xmax"]);
  assert.deepEqual(keys(page("c", { f3: 30, xmax: 50, doubt: true })), ["f3", "loudness"]);
  // Only the loudness row left.
  assert.equal(rankOf(page("d"), [...all, page("d")]), null);
  // Others' values are too few for the row.
  const few = group(12, (i) => ({ ...(i < 9 ? { f3: 30 + i } : {}), xmax: 5, pe: 100 }));
  assert.deepEqual(rankOf(few[0]!, few)!.rows.map((x) => x.key), ["loudness", "xmax", "pe"]);
});

const ranks = (...rows: [Rank["key"], number, number][]): Ranks => ({ count: 151, group: "8-inch woofers", rows: rows.map(([key, worse, better]) => ({ key, worse, better, value: 1, of: 151, at: 50, median: 50 })) });

test("verdict: the strongest from 75 %, the weakest to 25 %, one of each at most, else no line", () => {
  assert.equal(verdictText(ranks(["f3", 84, 15], ["loudness", 14, 85], ["xmax", 44, 25], ["pe", 25, 70])), "Goes deeper than 84&nbsp;% of the 8-inch woofers here, but plays quieter per watt than 85&nbsp;% of them.");
  assert.equal(verdictText(ranks(["f3", 75, 24], ["pe", 90, 5])), "Has a higher power rating than 90&nbsp;% of the 8-inch woofers here.");
  assert.equal(verdictText(ranks(["xmax", 25, 70], ["pe", 50, 40])), "Has less cone travel than 70&nbsp;% of the 8-inch woofers here.");
  assert.equal(verdictText(ranks(["f3", 74, 25], ["pe", 26, 70])), "");
  // Most of the group shares this value: nothing is weak about it.
  assert.equal(verdictText(ranks(["f3", 50, 49], ["pe", 10, 20])), "");
  assert.equal(verdictLine(null), "");
  assert.equal(comparesSection(null), "");
});

test("the section explains only the rows it shows", () => {
  const html = comparesSection(ranks(["loudness", 14, 85], ["xmax", 44, 25]));
  assert.match(html, /<h2 id="compares">How it compares<\/h2>/);
  assert.match(html, /Compared with all 151 of the 8-inch woofers in the database\./);
  assert.match(html, /Louder than 14&nbsp;%/);
  assert.doesNotMatch(html, /Bass depth|Makers rate power/);
});

test("a share stops at 99 %: the driver itself is one of those it is compared with (#1798)", () => {
  const values = Array.from({ length: 300 }, (_, i) => i);
  assert.equal(rankIn(299, values).worse, 99);
  assert.equal(rankIn(0, values).better, 99);
  assert.equal(rankIn(299, values, true).better, 99);
});

test("a row that compares fewer drivers than the group says how many (#1798)", () => {
  const all = group(20, (i) => ({ f3: 30 + i, xmax: 4 + i, ...(i < 12 ? { pe: 100 + i } : {}) }));
  const r = rankOf(all[3]!, all)!;
  assert.deepEqual(r.rows.map((x) => [x.key, x.of]), [["f3", 20], ["loudness", 20], ["xmax", 20], ["pe", 12]]);
  const html = comparesSection(r);
  assert.match(html, /Compared with all 20 of/);
  assert.equal((html.match(/class="rk-n"/g) ?? []).length, 1);
  assert.match(html, /aria-label="More than 25&nbsp;% of 12"/);
  assert.match(html, /More than 25&nbsp;%<i class="rk-n">of 12<\/i>/);
});

test("a rank change alone doesn't move a page's sitemap date", () => {
  const at = (r: Ranks) => contentHash(`<main><p>T/S</p>${verdictLine(r)}${comparesSection(r)}</main>`);
  assert.equal(at(ranks(["f3", 84, 15], ["pe", 14, 85])), at({ ...ranks(["f3", 80, 19], ["pe", 50, 49]), count: 152 }));
});

test("kinds in the plural", () => {
  const of = (type: string, size_in = 8) => kindPlural({ type, size_in } as Parameters<typeof kindPlural>[0]);
  assert.equal(of("woofer"), "woofers");
  assert.equal(of("midbass"), "midbass drivers");
  assert.equal(of("full-range"), "full-range drivers");
  assert.equal(of("car-audio", 12), "car audio subwoofers");
  assert.equal(of("car-audio", 6.5), "car audio woofers");
  assert.equal(of("other"), "drivers");
});
