import { test } from "node:test";
import assert from "node:assert/strict";
import { readMedia, subscribeMedia } from "../src/ui/useMedia.ts";

test("one matchMedia listener however many subscribers", () => {
  let matches = false;
  let added = 0;
  let removed = 0;
  let made = 0;
  const listeners = new Set<() => void>();
  const g = globalThis as { window?: unknown };
  const before = g.window;
  g.window = {
    matchMedia: () => {
      made++;
      return {
        get matches() {
          return matches;
        },
        addEventListener: (_: string, f: () => void) => {
          added++;
          listeners.add(f);
        },
        removeEventListener: (_: string, f: () => void) => {
          removed++;
          listeners.delete(f);
        },
      };
    },
  };
  try {
    const q = "(max-width: 767.98px)";
    let calls = 0;
    const offs = Array.from({ length: 20 }, () => subscribeMedia(q, () => calls++));
    assert.equal(added, 1);
    assert.equal(made, 1);
    assert.equal(readMedia(q), false);
    matches = true;
    listeners.forEach((f) => f());
    assert.equal(calls, 20);
    assert.equal(readMedia(q), true);
    offs.forEach((off) => off());
    assert.equal(removed, 1);
    assert.equal(listeners.size, 0);
  } finally {
    g.window = before;
  }
});

test("no matchMedia (Node, old browsers): never matches, subscribing does nothing", () => {
  const off = subscribeMedia("(max-width: 1px)", () => {});
  off();
  assert.equal(readMedia("(max-width: 1px)"), false);
});
