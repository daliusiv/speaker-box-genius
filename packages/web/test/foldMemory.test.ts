import { test } from "node:test";
import assert from "node:assert/strict";
import { foldKey, readFold, writeFold } from "../src/ui/foldMemory.ts";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

test("a fold opens as its default until this browser folds or opens it", () => {
  const s = memory();
  assert.equal(readFold("way.crossover", true, s), true);
  assert.equal(readFold("way.crossover", false, s), false);
  writeFold("way.crossover", false, s);
  assert.equal(s.m.get(foldKey("way.crossover")), "0");
  assert.equal(readFold("way.crossover", true, s), false);
  writeFold("way.crossover", true, s);
  assert.equal(readFold("way.crossover", false, s), true);
});

test("no storage, refused storage or a stray value: the default, and nothing throws", () => {
  assert.equal(readFold("x", true, null), true);
  const refusing = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("QuotaExceededError"); } };
  assert.equal(readFold("x", false, refusing), false);
  assert.doesNotThrow(() => writeFold("x", true, refusing));
  const s = memory();
  s.setItem(foldKey("x"), "maybe");
  assert.equal(readFold("x", true, s), true);
});

test("fold state is kept per browser only: no project or share-link code reads it", async () => {
  const { readFileSync, globSync } = await import("node:fs");
  const files = globSync("src/**/*.{ts,tsx}", { cwd: new URL("..", import.meta.url).pathname }).filter((f) => !f.startsWith("src/ui/"));
  for (const f of files) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.ok(!text.includes("sbg.fold."), `${f} reads fold memory directly`);
  }
});
