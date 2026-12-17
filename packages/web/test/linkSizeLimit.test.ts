import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { DEFAULT_STATE, MAX_INFLATED_BYTES, decodeStateAny, encodeStateShort, inflateFromB64Url } from "../src/state.ts";

const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

test("a link that inflates past the limit is refused, not expanded", async () => {
  // ~64 MB of spaces deflates to ~60 KB: small enough for a URL, far past the limit.
  const bomb = b64url(deflateRawSync(Buffer.alloc(MAX_INFLATED_BYTES * 4, 0x20), { level: 9 }));
  assert.ok(bomb.length < 200_000);
  assert.equal(await decodeStateAny("#z=" + bomb), null);
  await assert.rejects(inflateFromB64Url(bomb), /size limit/);
});

test("a normal link still opens", async () => {
  const s = await decodeStateAny("#" + (await encodeStateShort(DEFAULT_STATE)));
  assert.ok(s);
});
