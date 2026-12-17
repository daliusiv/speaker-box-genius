import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropDateOnly, onlyDatesChanged } from "../src/dropDateOnly.ts";

const entry = (retrieved: string, fs = 30) =>
  JSON.stringify({ name: "X", ts: { fs }, sources: [{ url: "https://example.com", retrieved }], traced: { retrieved } }, null, 2) + "\n";

test("only retrieved dates differ → date-only; any other value → a real change", () => {
  assert.equal(onlyDatesChanged(entry("2026-11-30"), entry("2026-12-06")), true);
  assert.equal(onlyDatesChanged(entry("2026-11-30"), entry("2026-12-06", 31)), false);
  assert.equal(onlyDatesChanged(entry("2026-11-30"), "not json"), false);
});

test("puts back date-only files, keeps real changes and new files", () => {
  const dir = mkdtempSync(join(tmpdir(), "dropdate-"));
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "drivers/b"), { recursive: true });
  writeFileSync(join(dir, "drivers/b/a.json"), entry("2026-11-30"));
  writeFileSync(join(dir, "drivers/b/c.json"), entry("2026-11-30"));
  git("add", ".");
  git("commit", "-qm", "base");
  writeFileSync(join(dir, "drivers/b/a.json"), entry("2026-12-06"));
  writeFileSync(join(dir, "drivers/b/c.json"), entry("2026-12-06", 31));
  writeFileSync(join(dir, "drivers/b/new.json"), entry("2026-12-06"));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    assert.deepEqual(dropDateOnly(["drivers"]), { restored: 1, kept: 1 });
  } finally {
    process.chdir(cwd);
  }
  assert.equal(readFileSync(join(dir, "drivers/b/a.json"), "utf8"), entry("2026-11-30"));
  assert.equal(readFileSync(join(dir, "drivers/b/c.json"), "utf8"), entry("2026-12-06", 31));
  assert.equal(git("status", "--porcelain", "--", "drivers/b/new.json").trim(), "?? drivers/b/new.json");
});
