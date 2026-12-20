// Reads the site's example projects (site/examples.ts), so it's left out of this package's
// typecheck like headless's app-parity test: the site's types come with the site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { treeDatabase } from "@sbg/headless";
import { EXAMPLES } from "../../../site/examples.ts";
import { encodeStateShort } from "../../web/src/state.ts";
import { createServer } from "../src/server.ts";

async function connect() {
  const server = createServer(treeDatabase());
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const json = (r: unknown) => JSON.parse(((r as { content: { text: string }[] }).content)[0]!.text);

test("read_share_link says a multi-way link is read as its lowest way", async () => {
  const c = await connect();
  const two = json(await c.callTool({ name: "read_share_link", arguments: { url: `https://speakerboxgenius.com/app/#${await encodeStateShort(EXAMPLES["two-way"]!())}` } }));
  assert.match(two.result.notes[0], /^This link is a 2-way speaker\. Only its lowest way \(.+\) and that way's box are simulated here/);
  const one = json(await c.callTool({ name: "read_share_link", arguments: { url: `https://speakerboxgenius.com/app/#${await encodeStateShort(EXAMPLES["pr-example"]!())}` } }));
  assert.ok(!one.result.notes.some((n: string) => /-way speaker/.test(n)));
});

test("read_share_link gives no low-pass note for a multi-way link: the returned request leaves the low-pass out (#1756)", async () => {
  const c = await connect();
  // Its lowest way isn't a subwoofer, so the same low-pass on a one-way link does get the note (server.test.ts).
  const two = { ...EXAMPLES["two-way"]!(), lowPass: { on: true, type: "butterworth" as const, order: 2, freq: 60 } };
  const r = json(await c.callTool({ name: "read_share_link", arguments: { url: `https://speakerboxgenius.com/app/#${await encodeStateShort(two)}` } }));
  assert.equal(r.request.lowPass, undefined);
  assert.deepEqual(r.result.notes.filter((n: string) => n.startsWith("`lowPass` ")), []);
});
