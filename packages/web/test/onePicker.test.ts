import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * One part for picking a value (#1529): every dropdown is the kit's `MenuSelect`, in a row or a
 * chart header. `Menu` can't draw a field or a header pill (the compiler refuses it); these tests
 * keep the other ways round that out of the screens.
 */
const SRC = join(import.meta.dirname, "..", "src");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith(".tsx") ? [join(dir, f)] : []));
const rel = (f: string) => relative(SRC, f).split(sep).join("/");
const inKit = (f: string) => rel(f).startsWith("ui/");
const all = files(SRC);

test("the app has no native <select>: every dropdown is the kit's MenuSelect", () => {
  const found = all.filter((f) => /<select[\s>]/.test(readFileSync(f, "utf8")));
  assert.deepEqual(found, []);
});

test("no native <datalist> outside Submit a driver's brand field (its type-or-pick MenuSelect is #1530)", () => {
  const found = all.filter((f) => rel(f) !== "SubmitDialog.tsx" && /<datalist[\s>]/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("MenuBase (Menu with its field and header looks) is used inside the kit only", () => {
  const found = all.filter((f) => !inKit(f) && /\bMenuBase\b/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});

test("no hand-built listbox, combobox or option roles outside the kit", () => {
  const found = all.filter((f) => !inKit(f) && /role=["{]?["'`]?(listbox|combobox|option)["'`]/.test(readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(found, []);
});
