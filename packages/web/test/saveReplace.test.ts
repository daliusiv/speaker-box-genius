import { test } from "node:test";
import assert from "node:assert/strict";
import { browserFormat, followSavedAs, keepSavedAs, markSavedAs, projectSteps, readSaved, replacesOther, savedAs, saveInBrowser } from "../src/formats/project.ts";
import { newDraft } from "../src/drafts.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

/** Save in this browser asks before a name replaces a different project's save (#1152). */
class Mem {
  m = new Map<string, string>();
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
const g = globalThis as unknown as { localStorage: Mem; sessionStorage: Mem };

function fresh() {
  g.localStorage = new Mem();
  g.sessionStorage = new Mem();
}
const sub: AppState = { ...DEFAULT_STATE, driverName: "Sub" };
const other: AppState = { ...DEFAULT_STATE, driverName: "Other", power: 50 };
const ctx = (state: AppState) => ({ state, designs: [], shareUrl: "" });

test("a free name, or the same project, saves without asking", () => {
  fresh();
  assert.equal(browserFormat.confirm!(sub, { name: "My sub" }), null, "nothing under that name yet");
  saveInBrowser(sub, "My sub");
  assert.equal(replacesOther(sub, "My sub"), false, "the save holds this very project");
});

test("a name holding another project's save asks first, naming it", () => {
  fresh();
  saveInBrowser(sub, "My sub");
  newDraft(); // another project in this tab
  const q = browserFormat.confirm!(other, { name: " My sub " });
  assert.deepEqual(q, { title: "Replace “My sub”?", text: "“My sub” is already saved in this browser with a different project. Saving replaces it.", action: "Replace" });
});

test("the project saved or opened under the name in this tab is no replacement, even once changed", () => {
  fresh();
  browserFormat.run(ctx(sub), [], { name: "My sub" });
  assert.equal(readSaved()[0]!.name, "My sub");
  const changed: AppState = { ...sub, power: 100 };
  assert.equal(replacesOther(changed, "My sub"), false, "saved under it in this tab");
  newDraft(); // the tab moved on to another project
  assert.equal(replacesOther(changed, "My sub"), true);
  markSavedAs("My sub"); // opened from that save
  assert.equal(replacesOther(changed, "My sub"), false);
});

test("a page load keeps the save this tab's project is only when the same project opens", () => {
  fresh();
  saveInBrowser(sub, "My sub");
  markSavedAs("My sub", "z=a");
  keepSavedAs("z=a"); // a reload
  assert.equal(savedAs(), "My sub");
  followSavedAs("z=a2"); // an edit, then a reload
  keepSavedAs("z=a2");
  assert.equal(savedAs(), "My sub");
  keepSavedAs("z=b"); // a link to another project in the same tab: the draft id stays
  assert.equal(savedAs(), null);
  assert.equal(replacesOther(other, "My sub"), true);

  markSavedAs("My sub", "z=a");
  keepSavedAs(null); // the plain address, opening the example
  assert.equal(savedAs(), null);

  markSavedAs("My sub"); // just opened: the address is still the project's before it
  keepSavedAs("z=b");
  assert.equal(savedAs(), null);
});

test("projectSteps: undo and redo past an opened project are another project, edits aren't", () => {
  const step = projectSteps();
  const [b, b2, a, a2, b3] = [{}, {}, {}, {}, {}];
  assert.equal(step(b, "1"), false);
  assert.equal(step(b2, "1"), false, "an edit");
  assert.equal(step(b, "1"), false, "its undo");
  assert.equal(step(a, "2"), false, "another project opened");
  assert.equal(step(a2, "2"), false);
  assert.equal(step(a, "2"), false);
  assert.equal(step(b, "2"), true, "undone: the one before shows, the draft id stays");
  assert.equal(step(a, "2"), true, "redone");
  assert.equal(step(b, "2"), true);
  assert.equal(step(b3, "2"), false, "an edit of it");
  assert.equal(step(b, "2"), false, "still the same project");
});
