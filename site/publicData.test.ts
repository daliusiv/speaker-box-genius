// The rule behind merge-public-data.yml: which driver data from the public repo merges by itself (#1629).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dataProblems, type ChangedFile } from "../scripts/public-data.ts";

const entry = (ts: Record<string, number>, key = "ts") => JSON.stringify({ model: "X", [key]: ts });
const modified = (before: string, after: string, filename = "drivers/a/x.json"): ChangedFile => ({ filename, status: "modified", before, after });

test("new entries and small corrections merge by themselves", () => {
  assert.deepEqual(
    dataProblems([
      { filename: "drivers/a/new.json", status: "added" },
      { filename: "drivers/a/_brand.json", status: "modified" },
      modified(entry({ fs: 40, qts: 0.4 }), entry({ fs: 46, qts: 0.34, re: 5.6 })), // exactly 15 %, and a value filled in
      modified(entry({ le_mh: 1 }), entry({ le_mh: 3 })), // not a watched value
    ]),
    [],
  );
});

test("a deleted or renamed file, a value that goes away and one that moves more than 15 % wait for a person", () => {
  assert.deepEqual(
    dataProblems([
      { filename: "drivers/a/old.json", status: "removed" },
      { filename: "drivers/a/moved.json", status: "renamed" },
      modified(entry({ fs: 40, qts: 0.4, bl: 10 }), entry({ fs: 47, qts: 0.33 })),
      modified(entry({ mms_g: 30 }, "params"), entry({ mms_g: 60 }, "params"), "passive-radiators/a/p.json"),
      modified(entry({ fs: 40 }), "{"),
    ]),
    ["drivers/a/old.json: deleted", "drivers/a/moved.json: renamed", "drivers/a/x.json: fs 40 → 47", "drivers/a/x.json: qts 0.4 → 0.33", "drivers/a/x.json: bl 10 is gone", "passive-radiators/a/p.json: mms_g 30 → 60", "drivers/a/x.json: can't be read"],
  );
});
