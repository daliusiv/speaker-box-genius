import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SURFACES } from "../e2e/surfaces.ts";

const WEB = fileURLToPath(new URL("..", import.meta.url));

test("every migrated screen file is on a surface, so the layout check reaches it", () => {
  const { tsx } = JSON.parse(readFileSync(`${WEB}lint-migrated.json`, "utf8")) as { tsx: string[] };
  const migrated = tsx.flatMap((g) => globSync(g, { cwd: WEB }));
  const listed = new Map(Object.entries(SURFACES).flatMap(([name, s]) => s.files.map((f) => [f, name] as const)));
  for (const f of migrated) assert.ok(listed.has(f), `${f} is migrated but on no surface in e2e/surfaces.ts`);
  for (const f of listed.keys()) assert.ok(globSync(f, { cwd: WEB }).length === 1, `e2e/surfaces.ts lists ${f}, which doesn't exist`);
});

test("a surface showing a migrated file is checked, or says why not", () => {
  const { tsx } = JSON.parse(readFileSync(`${WEB}lint-migrated.json`, "utf8")) as { tsx: string[] };
  const migrated = new Set(tsx.flatMap((g) => globSync(g, { cwd: WEB })));
  for (const [name, s] of Object.entries(SURFACES))
    if (!s.check && !s.uncheckedBecause && s.files.some((f) => migrated.has(f))) assert.fail(`${name} renders a migrated file: set check: true`);
});
