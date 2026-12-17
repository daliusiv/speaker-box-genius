import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packages = fileURLToPath(new URL("../..", import.meta.url));

/** Every file a module loads at once: its static imports and re-exports, theirs and so on (type-only ones and `import()` don't count). */
function loadedWith(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;"']*?\sfrom\s+)?["'](\.[^"']+)["']/gm)) todo.push(resolve(dirname(file), m[1]!));
  }
  return new Set([...seen].map((f) => relative(packages, f).replaceAll("\\", "/")));
}

test("the app's first download leaves out the submit form, the database's record checks and the XSim importer (#1043)", () => {
  const main = loadedWith(join(packages, "web/src/main.tsx"));
  assert.ok(main.has("web/src/App.tsx") && main.has("web/src/submitForm.ts"), "the walk follows imports");
  for (const f of ["web/src/SubmitDialog.tsx", "web/src/submitCheck.ts", "db-tools/src/submission.ts", "web/src/formats/xsim.ts"]) {
    assert.ok(existsSync(join(packages, f)), `${f} exists`);
    assert.ok(!main.has(f), `${f} loads when it's used`);
  }
});
