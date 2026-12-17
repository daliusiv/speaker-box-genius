import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { clearPrefs, KEPT_KEYS, PREF_KEYS, PREF_PREFIXES, SESSION_PREF_KEYS } from "../src/prefs.ts";

class Mem {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

test("Reset settings clears preferences and keeps projects, drafts and first-visit notes", () => {
  const local = new Mem();
  const session = new Mem();
  for (const k of PREF_KEYS) local.setItem(k, "x");
  local.setItem("sbg.fold.way.crossover", "1");
  for (const k of KEPT_KEYS) local.setItem(k, "keep");
  local.setItem("someone-else", "keep");
  for (const k of SESSION_PREF_KEYS) session.setItem(k, "[]");
  session.setItem("sbg.draft-id", "keep");
  clearPrefs(local, session);
  assert.deepEqual([...local.m.keys()].sort(), [...KEPT_KEYS, "someone-else"].sort());
  assert.deepEqual([...session.m.keys()], ["sbg.draft-id"]);
});

test("storage that is missing or refuses never breaks the reset", () => {
  const bad = new Mem();
  bad.removeItem = () => {
    throw new Error("SecurityError");
  };
  assert.doesNotThrow(() => clearPrefs(bad, bad));
  assert.doesNotThrow(() => clearPrefs(null, null));
});

test("every key the app keeps in the browser is a preference or listed as kept", () => {
  const known = new Set<string>([...PREF_KEYS, ...SESSION_PREF_KEYS, ...KEPT_KEYS]);
  const src = new URL("../src/", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f)) files.push(p);
    }
  };
  walk(src);
  const unknown = new Set<string>();
  for (const f of files) {
    for (const m of readFileSync(f, "utf8").matchAll(/["'`](sbg[.-][A-Za-z][\w.-]*|speaker-box-genius\.[a-z]+)["'`]/g)) {
      const k = m[1]!;
      if (!known.has(k) && !PREF_PREFIXES.some((p) => k.startsWith(p))) unknown.add(`${k} (${f.slice(src.length)})`);
    }
    // Keys built at run time (`sbg.x.${id}`, "sbg.x." + id): what's fixed must fall under a listed prefix.
    for (const m of readFileSync(f, "utf8").matchAll(/`(sbg[.-][\w.-]*)\$\{|["'`](sbg[.-][\w.-]*)["'`]\s*\+/g)) {
      const k = (m[1] ?? m[2])!;
      if (!PREF_PREFIXES.some((p) => k.startsWith(p))) unknown.add(`${k}… (${f.slice(src.length)})`);
    }
  }
  assert.deepEqual([...unknown], [], "add new browser keys to PREF_KEYS or KEPT_KEYS in src/prefs.ts");
});
