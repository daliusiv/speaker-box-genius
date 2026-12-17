// T-088 (#1254): /crossover/ sends the visit on to the app's System view and keeps its query
// (?internal=1 marks Dalius's own visits; ?ref= the MCP server's links) and its hash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../public/crossover/index.html", import.meta.url), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
const go = (search: string, hash: string): string => {
  let to = "";
  runInNewContext(script, { location: { search, hash, replace: (u: string) => (to = u) } });
  return to;
};

test("/crossover/ keeps the query and the hash on the way to /app/?view=system", () => {
  assert.equal(go("", "#s=abc"), "/app/?view=system#s=abc");
  assert.equal(go("?internal=1", "#s=abc"), "/app/?view=system&internal=1#s=abc");
  assert.equal(go("?ref=mcp&internal=1", ""), "/app/?view=system&ref=mcp&internal=1");
  // One view: the page's own.
  assert.equal(go("?view=build&internal=1", ""), "/app/?view=system&internal=1");
});
