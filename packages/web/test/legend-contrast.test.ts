import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Faded legend rows (the comparison driver, faded curves) dim by opacity. Grey --muted text at
// that opacity read 2.6:1 on the card, below WCAG AA's 4.5:1 (#489), so faded rows colour their
// small text with a token that still passes once dimmed.
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const root = css.match(/:root\s*\{([^}]*)\}/)![1]!;
const token = (name: string) => root.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))![1]!;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: number[], b: number[]) => {
  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
  return (hi! + 0.05) / (lo! + 0.05);
};
const blend = (fg: number[], bg: number[], alpha: number) => fg.map((v, i) => v * alpha + bg[i]! * (1 - alpha));

test("faded legend rows keep their small text at ≥ 4.5:1", () => {
  const opacity = Number(css.match(/\.legend tr\.faint\s*\{\s*opacity:\s*([\d.]+)/)![1]);
  const rule = css.match(/((?:\.legend tr\.faint[^{,]*,\s*)*\.legend tr\.faint[^{,]*)\{\s*color:\s*var\(--([a-z-]+)\)/);
  assert.ok(rule, "a colour rule for text in faded rows");
  for (const part of [".legend-sub", ".lead", ".part th", ".part td"]) {
    assert.ok(rule[1]!.replace(/\.faint\.part/g, ".faint .part").includes(part), `faded rows recolour ${part}`);
  }
  for (const bg of ["card", "bg"]) {
    const back = rgb(token(bg));
    const shown = ratio(blend(rgb(token(rule[2]!)), back, opacity), back);
    assert.ok(shown >= 4.5, `faded text on --${bg}: ${shown.toFixed(2)}:1`);
  }
});
