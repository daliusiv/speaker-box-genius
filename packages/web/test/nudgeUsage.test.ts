import { test } from "node:test";
import assert from "node:assert/strict";
import { nudgeTracker } from "../src/nudgeUsage.ts";
import { MERGE_MS } from "../src/history.ts";

/** A stand-in for an input: its aria-keyshortcuts and whether it sits in the T/S editor. */
const box = (shortcuts: string | null, ts = false) => ({
  tagName: "INPUT",
  getAttribute: (n: string) => (n === "aria-keyshortcuts" ? shortcuts : null),
  closest: (sel: string) => (sel === ".ts-editor" && ts ? {} : null),
});
const key = (target: unknown, k: Partial<{ key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; defaultPrevented: boolean }> = {}) => ({
  key: "ArrowUp", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, defaultPrevented: true, target: target as EventTarget, ...k,
});

test("one value_nudged per burst on one box, with only the modifier and the kind of box (#1600)", () => {
  let t = 0;
  const seen = nudgeTracker(() => t);
  const a = box("ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown");
  assert.deepEqual(seen(key(a)), { modifier: "none", editor: "field" });
  t += 100;
  assert.equal(seen(key(a, { key: "ArrowDown" })), null, "the same burst");
  t += MERGE_MS + 1;
  assert.deepEqual(seen(key(a, { shiftKey: true })), { modifier: "shift", editor: "field" }, "a new burst after the undo step's gap");
  t += 10;
  assert.deepEqual(seen(key(box("ArrowUp ArrowDown", true), { altKey: true })), { modifier: "alt", editor: "ts" }, "another box starts its own");
});

test("not a nudge: other keys, Ctrl/⌘, a box that didn't move, inputs without the nudge keys", () => {
  const seen = nudgeTracker(() => 0);
  const a = box("ArrowUp ArrowDown");
  assert.equal(seen(key(a, { key: "Enter" })), null);
  assert.equal(seen(key(a, { ctrlKey: true })), null);
  assert.equal(seen(key(a, { metaKey: true })), null);
  assert.equal(seen(key(a, { defaultPrevented: false })), null, "empty, invalid, calculated or at its limit");
  assert.equal(seen(key(box(null))), null, "a search box or a menu");
  assert.equal(seen(key({ tagName: "DIV", getAttribute: () => "ArrowUp", closest: () => null })), null);
});
