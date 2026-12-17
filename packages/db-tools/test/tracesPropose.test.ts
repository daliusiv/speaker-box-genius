import { test } from "node:test";
import assert from "node:assert/strict";
import { fitAxis, findCharts, num, snap } from "../src/traces-propose.ts";
import type { Pixels } from "../../engine/src/trace.ts";

test("num reads tick labels and their usual OCR misreads", () => {
  assert.equal(num("100"), 100);
  assert.equal(num("2k"), 2000);
  assert.equal(num("1.5k"), 1500);
  assert.equal(num("10h"), 10000); // h read for k
  assert.equal(num("S0"), 50); // S read for 5
  assert.equal(num("l0k"), 10000); // l read for 1
  assert.equal(num("-6"), -6);
  assert.equal(num("90,"), 90);
  assert.equal(num("Hz"), null);
  assert.equal(num(""), null);
});

test("snap moves labels onto the nearest gridline and drops the ones too far", () => {
  assert.deepEqual(
    snap([[100, 52], [1000, 248], [50, 400]], [50, 250, 450], 5),
    [[50, 100], [250, 1000]],
  );
});

test("fitAxis finds a log axis through the agreeing labels and ignores a misread", () => {
  // 100 px a decade from 100 Hz at x = 50.
  const pairs: [number, number][] = [[50, 100], [150, 1000], [250, 10000], [80, 200], [200, 3000]]; // 3000 at 200 px is wrong (should be 3162)
  const ax = fitAxis([...pairs, [120, 9]], true)!;
  assert.ok(ax);
  assert.equal(ax.log, true);
  assert.ok(Math.abs(ax.v1 - 100) / 100 < 0.01 && Math.abs(ax.v2 - 10000) / 10000 < 0.01, JSON.stringify(ax));
  assert.ok(ax.n >= 3);
});

test("fitAxis finds a linear dB axis and needs three agreeing labels", () => {
  const ax = fitAxis([[300, 60], [200, 80], [100, 100]], false)!;
  assert.equal(ax.log, false);
  assert.equal(ax.v1, 100);
  assert.equal(ax.v2, 60);
  assert.equal(fitAxis([[300, 60], [200, 80]], false), null);
});

test("findCharts finds a gridded chart box on a white page", () => {
  const w = 400, h = 300, data = new Uint8Array(w * h * 4).fill(255);
  const dark = (x: number, y: number) => data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  // A 300 × 200 frame at (50, 50) with 4 inner vertical and 3 inner horizontal gridlines.
  for (let x = 50; x <= 350; x++) for (const y of [50, 100, 150, 200, 250]) dark(x, y);
  for (let y = 50; y <= 250; y++) for (const x of [50, 110, 170, 230, 290, 350]) dark(x, y);
  const charts = findCharts({ width: w, height: h, data } satisfies Pixels);
  assert.equal(charts.length, 1, JSON.stringify(charts));
  const c = charts[0]!;
  assert.ok(Math.abs(c.x0 - 50) <= 2 && Math.abs(c.x1 - 350) <= 2 && Math.abs(c.y0 - 50) <= 2 && Math.abs(c.y1 - 250) <= 2, JSON.stringify(c));
  assert.equal(c.h.length, 5);
  assert.equal(c.v.length, 6);
});

test("findCharts reads faint dotted gridlines when the brand draws them (PHL Audio)", () => {
  const w = 400, h = 300, data = new Uint8Array(w * h * 4).fill(255);
  const dot = (x: number, y: number) => data.fill(240, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (let x = 50; x <= 350; x += 3) for (const y of [50, 100, 150, 200, 250]) dot(x, y);
  for (let y = 50; y <= 250; y += 3) for (const x of [50, 110, 170, 230, 290, 350]) dot(x, y);
  assert.equal(findCharts({ width: w, height: h, data }).length, 0);
  const [c] = findCharts({ width: w, height: h, data }, true);
  assert.ok(c && Math.abs(c.x0 - 50) <= 2 && Math.abs(c.x1 - 350) <= 2, JSON.stringify(c));
});

test("findCharts splits two charts stacked close together only when the brand asks (Faital Pro)", () => {
  const w = 400, h = 420, data = new Uint8Array(w * h * 4).fill(255);
  const dark = (x: number, y: number) => data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (const [top, bottom] of [[40, 200], [240, 400]] as const) {
    for (let x = 50; x <= 350; x++) for (let y = top; y <= bottom; y += 40) dark(x, y);
    for (let y = top; y <= bottom; y++) for (const x of [50, 110, 170, 230, 290, 350]) dark(x, y);
  }
  assert.equal(findCharts({ width: w, height: h, data }, false, true).length, 2);
});

test("num doesn't read a lone k; ocrRect's join makes \"10 k\" one label (checked through num)", () => {
  assert.equal(num("k"), null);
  assert.equal(num("10k"), 10000);
});

test("num reads a signed dB label (Sica, 18 Sound: +110)", () => {
  assert.equal(num("+110"), 110);
});

test("frameX: the x range whose log gridlines fall on the chart's vertical lines", async () => {
  const { frameX } = await import("../src/traces-propose.ts");
  const make = (a: number, b: number) => {
    const x0 = 100, x1 = 700, v: number[] = [x0, x1];
    for (let k = 0; k <= 5; k++) for (let n = 1; n <= 9; n++) {
      const f = n * 10 ** k;
      if (f > a && f < b) v.push(x0 + ((Math.log10(f) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * (x1 - x0));
    }
    return { x0, x1, y0: 0, y1: 400, h: [], v: v.sort((p, q) => p - q) };
  };
  const ranges: [number, number][] = [[10, 30000], [20, 30000], [20, 20000], [10, 20000]];
  assert.deepEqual(frameX(make(20, 30000), ranges), [20, 30000]);
  assert.deepEqual(frameX(make(10, 20000), ranges), [10, 20000]);
  assert.equal(frameX(make(15, 40000), ranges), null);
});

/** A 20 Hz – 20 kHz chart's vertical gridlines between x0 and x1, to the pixel. */
const logGrid = (x0: number, x1: number, a = 20, b = 20000) => {
  const v: number[] = [];
  for (let k = 0; k <= 5; k++) for (let n = 1; n <= 9; n++) {
    const f = n * 10 ** k;
    if (f >= a && f <= b) v.push(Math.round(x0 + ((Math.log10(f) - Math.log10(a)) / (Math.log10(b) - Math.log10(a))) * (x1 - x0)));
  }
  return { x0, x1, y0: 100, y1: 500, h: [100, 200, 300, 400, 500], v };
};

test("gridX: the frequency axis from the gridlines, the decade from a label read under its line", async () => {
  const { gridX } = await import("../src/traces-propose.ts");
  const ch = logGrid(150, 1142);
  const at = (f: number) => 150 + ((Math.log10(f) - Math.log10(20)) / 3) * 992;
  // One label read; "5k" lost its k and "10k" came out as 100: neither can name a decade a loudspeaker chart shows.
  const ax = gridX(ch, [{ text: "100", x: at(100), y: 510 }, { text: "5", x: at(5000), y: 510 }, { text: "100", x: at(10000) + 300, y: 510 }])!;
  assert.ok(Math.abs(ax.v1 - 20) < 0.3 && Math.abs(ax.v2 - 20000) < 300, `${ax.v1}–${ax.v2}`);
  // No label read at all: 20 Hz – 20 kHz is the one audio band these lines can be.
  const blind = gridX(ch, [])!;
  assert.ok(Math.abs(blind.v1 - 20) < 0.3 && Math.abs(blind.v2 - 20000) < 300);
  // Labels that each lost a zero (100 read as 10, 200 as 20, 500 as 50) name 2 Hz – 2 kHz, which no chart shows: the audio band stands.
  const cut = gridX(ch, [{ text: "10", x: at(100), y: 510 }, { text: "20", x: at(200), y: 510 }, { text: "50", x: at(500), y: 510 }])!;
  assert.ok(Math.abs(cut.v1 - 20) < 0.3 && Math.abs(cut.v2 - 20000) < 300);
  // 10 Hz – 1 kHz or 100 Hz – 10 kHz: the same lines, and nothing read: not guessed.
  assert.equal(gridX(logGrid(100, 700, 10, 1000), []), null);
  assert.equal(gridX(logGrid(100, 700, 10, 1000), [], true), null);
  // … until a label says which: a band that stops at 1 kHz is a subwoofer's only.
  const sub = gridX(logGrid(100, 700, 10, 1000), [{ text: "100", x: 400, y: 510 }], true)!;
  assert.ok(Math.abs(sub.v1 - 10) < 0.2 && Math.abs(sub.v2 - 1000) < 20);
  assert.equal(gridX(logGrid(100, 700, 10, 1000), [{ text: "100", x: 400, y: 510 }]), null);
  // Two labels a decade apart: a misread loses digits, so the higher band is the chart's.
  const high = gridX(logGrid(100, 700, 10, 1000), [{ text: "100", x: 400, y: 510 }, { text: "100", x: 100, y: 510 }], true)!;
  assert.ok(Math.abs(high.v1 - 100) < 2 && Math.abs(high.v2 - 10000) < 200);
  // A subwoofer's 20 Hz – 2 kHz chart, or a 200 Hz – 20 kHz one whose labels lost a digit: not told apart, not guessed.
  assert.equal(gridX(logGrid(100, 700, 200, 20000), [{ text: "20", x: 100, y: 510 }, { text: "100", x: 100 + (Math.log10(5) / 2) * 600, y: 510 }], true), null);
  // Evenly spaced lines aren't a log grid.
  assert.equal(gridX({ ...ch, v: Array.from({ length: 12 }, (_, i) => 150 + i * 90) }, []), null);
});

test("voteY: two labels read exactly beside evenly spaced gridlines give the scale; a lone 0 or a tie doesn't", async () => {
  const { voteY } = await import("../src/traces-propose.ts");
  const h = [292, 348, 405, 461, 517, 574, 630, 687, 744, 801];
  const tok = (text: string, y: number) => ({ text, x: 120, y });
  // B&C's pasted-in chart: +105 and +100 read, the rest of the column garbled.
  const ax = voteY(h, [tok("105", 292), tok("100", 347), tok("0", 460), tok("7", 630), tok("20", 688), tok("4", 745)])!;
  assert.deepEqual([ax.v1, ax.v2, ax.p1, ax.p2], [105, 60, 292, 801]);
  // One label and a "0" left of a misread 90: 150 / 100 / 50 / 0 would fit them, and isn't taken.
  assert.equal(voteY([299, 340, 381, 422, 463], [tok("100", 340), tok("0", 422)]), null);
  // Two scales with two labels each: neither.
  assert.equal(voteY([100, 200, 300, 400, 500], [tok("90", 200), tok("80", 300), tok("50", 400), tok("25", 500)]), null);
  // Uneven gridlines (minor lines, a log axis): not this reader's.
  assert.equal(voteY([100, 150, 300, 400, 500], [tok("100", 100), tok("90", 150)]), null);
  // A label far from any gridline doesn't count.
  assert.equal(voteY([100, 200, 300, 400], [tok("100", 100), tok("90", 240)]), null);
});

test("readAxes: ten labels on a linear scale beat three misreads that happen to lie on a log one", async () => {
  const { readAxes } = await import("../src/traces-propose.ts");
  const ch = { ...logGrid(100, 700), y0: 100, y1: 550, h: Array.from({ length: 10 }, (_, i) => 100 + i * 50) };
  // 70 … 25 ohms in fives, top to bottom; three labels misread onto an exact log line (80 → 40 → 20 over two gridlines each).
  const col = ch.h.map((y, i) => ({ text: String(70 - 5 * i), x: 80, y }));
  const wrong = [{ text: "80", x: 80, y: 150 }, { text: "40", x: 80, y: 250 }, { text: "20", x: 80, y: 350 }];
  const left = [...col.filter((t) => ![150, 250, 350].includes(t.y)), ...wrong];
  const under = [20, 100, 1000, 10000].map((f) => ({ text: f >= 1000 ? `${f / 1000}k` : String(f), x: 100 + ((Math.log10(f) - Math.log10(20)) / 3) * 600, y: 560 }));
  const { x, y } = await readAxes(ch, async (_a, y0) => (y0 > 500 ? under : left));
  assert.equal(y!.log, false);
  assert.ok(Math.abs(y!.v1 - 70) < 0.1 && x!.log);
  // Four frequency labels that each lost a digit lie on a line too, a decade low: the band isn't one a chart shows, and the gridlines put it right.
  const low = [2, 10, 100, 1000].map((f) => ({ text: String(f), x: 100 + ((Math.log10(f * 10) - Math.log10(20)) / 3) * 600, y: 560 }));
  const again = await readAxes(ch, async (_a, y0) => (y0 > 500 ? low : left));
  assert.ok(Math.abs(again.x!.v1 - 20) < 0.3 && Math.abs(again.x!.v2 - 20000) < 300, `${again.x!.v1}–${again.x!.v2}`);
});

test("plausibleBand: what a chart can span", async () => {
  const { plausibleBand } = await import("../src/traces-propose.ts");
  assert.equal(plausibleBand(20, 20000), true);
  assert.equal(plausibleBand(1, 20000), true); // an impedance sweep from 1 Hz
  assert.equal(plausibleBand(2, 2000), false);
  assert.equal(plausibleBand(10, 1000), false);
  assert.equal(plausibleBand(10, 1000, true), true); // a subwoofer's
  assert.equal(plausibleBand(2, 2000, true), false);
  assert.equal(plausibleBand(0.5, 20000), false);
});
