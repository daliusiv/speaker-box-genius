import { test } from "node:test";
import assert from "node:assert/strict";
import { canKeepDrafts, draftName, draftOnHide, lastOpenAt, MAX_DRAFTS, newDraft, putDraft, readDrafts, recentItems, removeDraft, seeDraft, tabId, takeDraftId } from "../src/drafts.ts";
import { decodeState, DEFAULT_STATE, type AppState } from "../src/state.ts";

class Mem {
  m = new Map<string, string>();
  full = false;
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.full) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
}

test("one draft per id, newest first, at most MAX_DRAFTS", () => {
  const st = new Mem();
  for (let i = 0; i < MAX_DRAFTS + 2; i++) putDraft({ id: `t${i}`, name: `P${i}`, hash: `z=${i}` }, new Date(2026, 0, 1, 0, i), st);
  putDraft({ id: "t6", name: "P6 again", hash: "z=6b" }, new Date(2026, 0, 2), st);
  const list = readDrafts(st);
  assert.equal(list.length, MAX_DRAFTS);
  assert.deepEqual(
    list.map((d) => d.id),
    ["t6", "t5", "t4", "t3", "t2"],
  );
  assert.equal(list[0]!.hash, "z=6b", "the same id is replaced, not repeated");
  assert.deepEqual(
    removeDraft("t4", st).map((d) => d.id),
    ["t6", "t5", "t3", "t2"],
  );
});

test("full or broken storage never throws", () => {
  const st = new Mem();
  st.full = true;
  assert.equal(putDraft({ id: "a", name: "A", hash: "z=1" }, new Date(), st), false);
  const bad = new Mem();
  bad.m.set("sbg.drafts", "{not json");
  assert.deepEqual(readDrafts(bad), []);
  bad.m.set("sbg.drafts", JSON.stringify([{ id: 1 }, { id: "x", name: "X", hash: "z=1", savedAt: "2026-01-01T00:00:00Z" }]));
  assert.deepEqual(
    readDrafts(bad).map((d) => d.id),
    ["x"],
  );
});

test("a tab keeps its id until it opens another project or takes over a draft", () => {
  const ses = new Mem();
  const a = tabId(ses);
  assert.equal(tabId(ses), a);
  const b = newDraft(ses);
  assert.notEqual(b, a);
  assert.equal(tabId(ses), b);
  takeDraftId("old", ses);
  assert.equal(tabId(ses), "old");
});

test("names: model and box count, or the ways' models", () => {
  const s: AppState = { ...DEFAULT_STATE, driverName: "Dayton Audio RSS315HF-4 (edited)", driverBrand: "Dayton Audio" };
  assert.equal(draftName(s), `RSS315HF-4 · ${DEFAULT_STATE.designs.length} boxes`);
  assert.equal(draftName({ ...s, designs: DEFAULT_STATE.designs.slice(0, 1) }), "RSS315HF-4 · 1 box");
  assert.equal(draftName({ ...DEFAULT_STATE, driverName: "", driverBrand: "" }), `Untitled · ${DEFAULT_STATE.designs.length} boxes`);
});

test("recent: drafts and saves together, newest first", () => {
  const r = recentItems(
    [
      { id: "a", name: "A", hash: "z=1", savedAt: "2026-01-03T00:00:00Z" },
      { id: "b", name: "B", hash: "z=2", savedAt: "2026-01-01T00:00:00Z" },
    ],
    [{ name: "Kept", hash: "s=1", savedAt: "2026-01-02T00:00:00Z" }],
  );
  assert.deepEqual(
    r.map((x) => (x.kind === "draft" ? x.draft.name : x.saved.name)),
    ["A", "Kept", "B"],
  );
});

test("T-087: the resume toast's age is when the project was last open, not its last change; Recent keeps the change's time and order", () => {
  const st = new Mem();
  putDraft({ id: "a", name: "A", hash: "z=1" }, new Date(2026, 0, 1, 10, 0), st);
  putDraft({ id: "b", name: "B", hash: "z=2" }, new Date(2026, 0, 1, 10, 5), st);
  // Tab a stays open, unchanged, until 10:30.
  assert.equal(seeDraft("a", new Date(2026, 0, 1, 10, 30), st), true);
  const [b, a] = readDrafts(st);
  assert.deepEqual([b!.id, a!.id], ["b", "a"]);
  assert.equal(a!.savedAt, new Date(2026, 0, 1, 10, 0).toISOString());
  assert.equal(lastOpenAt(a!), new Date(2026, 0, 1, 10, 30).toISOString());
  assert.equal(lastOpenAt(b!), b!.savedAt);
  // A change after that: its own time.
  putDraft({ id: "a", name: "A", hash: "z=3" }, new Date(2026, 0, 1, 11, 0), st);
  assert.equal(lastOpenAt(readDrafts(st)[0]!), new Date(2026, 0, 1, 11, 0).toISOString());
  assert.equal(seeDraft("nope", new Date(), st), false);
});

test("hiding the page keeps an edit too new to have its short link, as its long form (#1215)", () => {
  const opened = { ...DEFAULT_STATE, power: 20 };
  const edited = { ...opened, power: 35 };
  const linked = { state: opened, hash: "z=opened" };
  const base = { linked, pending: null, waiting: false, untouched: false };
  // The edit's link isn't made yet: the long form is kept, and it opens as the edit.
  const kept = draftOnHide({ ...base, state: edited })!;
  assert.match(kept.hash, /^s=/);
  assert.equal(decodeState(kept.hash)!.power, 35);
  assert.equal(kept.name, draftName(edited));
  // It replaces an older pending draft of an earlier edit.
  assert.equal(draftOnHide({ ...base, state: edited, pending: { hash: "z=older", name: "x" } })!.hash, kept.hash);
  // Nothing newer than the last link: the pending draft (or nothing) as before.
  assert.equal(draftOnHide({ ...base, state: opened }), null);
  assert.deepEqual(draftOnHide({ ...base, state: opened, pending: { hash: "z=p", name: "x" } }), { hash: "z=p", name: "x" });
  // A project only just opened, the untouched example, or no link yet: nothing of the user's to keep.
  assert.equal(draftOnHide({ ...base, state: edited, waiting: true }), null);
  assert.equal(draftOnHide({ ...base, state: edited, untouched: true }), null);
  assert.equal(draftOnHide({ ...base, state: edited, linked: null }), null);
});

/** A store with a size limit, like the browser's: a write that would take it past `limit` characters throws. */
class Quota extends Mem {
  limit: number;
  constructor(limit: number) {
    super();
    this.limit = limit;
  }
  used() {
    let n = 0;
    for (const [k, v] of this.m) n += k.length + v.length;
    return n;
  }
  override setItem(k: string, v: string) {
    const after = this.used() - (this.m.get(k)?.length ?? 0) - (this.m.has(k) ? k.length : 0) + k.length + v.length;
    if (after > this.limit) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
}

/** A 5,000-character store already holding 4,900 (other keys, as Saved projects do). */
function nearlyFull(): Quota {
  const st = new Quota(5000);
  st.m.set("sbg.other", "x".repeat(4900 - "sbg.other".length));
  return st;
}
const big = { id: "tab", name: "Big 2-way", hash: "z=" + "a".repeat(400) };

test("#1318: a full store fails the draft check when the draft itself doesn't fit (a rewrite of what's there still would)", () => {
  const st = nearlyFull();
  assert.equal(canKeepDrafts(big, st), false, "the real entry is tried");
  assert.equal(readDrafts(st).length, 0);
  const roomy = new Quota(5000);
  assert.equal(canKeepDrafts(big, roomy), true);
  assert.deepEqual(
    readDrafts(roomy).map((d) => d.id),
    ["tab"],
    "a draft that fits is kept by the check",
  );
});

test("#1318: the launcher replaces the project in use only once its draft is written", () => {
  // A start tile and a Recent row both go through this: false sends the pick to a new tab.
  assert.equal(canKeepDrafts(big, nearlyFull()), false, "full store: not kept, so not replaced here");
  const st = new Quota(5000);
  assert.equal(canKeepDrafts(big, st), true);
  assert.equal(readDrafts(st)[0]?.hash, big.hash, "kept in Recent before it is replaced");
});

test("#1318: an autosave into a full store reports that nothing was kept", () => {
  const st = nearlyFull();
  assert.equal(putDraft(big, new Date(), st), false);
  assert.equal(readDrafts(st).length, 0);
});

test("#1318: the launcher's draft check keeps an unchanged draft's time and place in Recent", () => {
  const st = new Quota(5000);
  putDraft({ id: "a", name: "A", hash: "z=1" }, new Date(2026, 0, 1, 10, 0), st);
  putDraft({ id: "b", name: "B", hash: "z=2" }, new Date(2026, 0, 1, 10, 5), st);
  assert.equal(canKeepDrafts({ id: "a", name: "A", hash: "z=1" }, st, new Date(2026, 0, 2)), true);
  const list = readDrafts(st);
  assert.deepEqual(list.map((d) => d.id), ["b", "a"], "order unchanged");
  assert.equal(list.find((d) => d.id === "a")?.savedAt, new Date(2026, 0, 1, 10, 0).toISOString(), "still the last change's time");
  assert.equal(canKeepDrafts({ id: "a", name: "A", hash: "z=9" }, st, new Date(2026, 0, 2)), true);
  assert.equal(readDrafts(st)[0]?.savedAt, new Date(2026, 0, 2).toISOString(), "a changed draft is stamped and moved up");
});
