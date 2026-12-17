import { test } from "node:test";
import assert from "node:assert/strict";
import { FILE_GRACE_MS, tidyPlan } from "../src/fileStore.ts";
import { usedFileIds } from "../src/fileTidy.ts";
import { addSpeakerFile, DEFAULT_SOURCE, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, encodeState, encodeStateShort, type AppState } from "../src/state.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const DAY = 86_400_000;

test("#1326: the file store drops a file only after a month unused; used and undated files get today's date", () => {
  const plan = tidyPlan(
    [
      { id: "used-old", seen: NOW - 90 * DAY },
      { id: "unused-old", seen: NOW - 31 * DAY },
      { id: "unused-recent", seen: NOW - 5 * DAY },
      { id: "undated" },
    ],
    new Set(["used-old"]),
    NOW,
  );
  assert.deepEqual(plan.drop, ["unused-old"]);
  assert.deepEqual(plan.date.sort(), ["undated", "used-old"]);
  assert.equal(FILE_GRACE_MS, 30 * DAY);
  // Run twice the same day: nothing more goes.
  assert.deepEqual(tidyPlan([{ id: "x", seen: NOW }], new Set(), NOW).drop, []);
});

test("#1326: the files in use are every file a draft (either link form) or a saved project holds; an unreadable one stops the tidy-up", async () => {
  const curve = { f: [100, 1000, 10000], v: [80, 85, 82] };
  // The way uses the file as its response (links keep only files in use).
  const withFile = (id: string) => setWayXo(addSpeakerFile(DEFAULT_STATE, id, { name: `${id}.frd`, kind: "frd", curve }) as AppState, 0, { source: { ...DEFAULT_SOURCE, kind: "datasheet", frd: id } });
  const a = withFile("aaaaaaaaaaaaaaaa");
  const b = withFile("bbbbbbbbbbbbbbbb");
  const drafts = [{ id: "t1", name: "A", savedAt: "2026-12-01T00:00:00Z", hash: await encodeStateShort(a) }];
  const saved = [{ name: "B", savedAt: "2026-12-01T00:00:00Z", hash: encodeState(b) }];
  assert.deepEqual([...(await usedFileIds(drafts, saved as never))!].sort(), ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"]);
  assert.equal(await usedFileIds([{ ...drafts[0]!, hash: "z=broken" }], []), null);
});
