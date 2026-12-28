import { test } from "node:test";
import assert from "node:assert/strict";
import { setBuilt, takeBuilt } from "../src/builtCrossover.ts";
import { pageLeft } from "../src/pageLeft.ts";

test("a build's usage event is settled once as the page is left, before a queue sent on pagehide, however late it was hooked in", () => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const log: string[] = [];
  const onLeft = pageLeft(win, doc);
  win.addEventListener("pagehide", () => log.push("flush"));
  onLeft(() => {
    const e = takeBuilt();
    if (e) log.push(e.kept!);
  });
  const build = (kept: boolean) => setBuilt({ goal: "balanced", from: "parts", locks: 2, tilted: true, ways: 2, ms: 900, kept: () => kept });
  build(true);
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(log, [], "still visible");
  win.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(log, ["yes", "flush"]);
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(log, ["yes", "flush"], "sent once");
  build(false);
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(log, ["yes", "flush", "no"]);
});
