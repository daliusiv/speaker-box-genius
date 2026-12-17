import { test } from "node:test";
import assert from "node:assert/strict";
import { xmaxText } from "../src/library.ts";

test("driver lists' Xmax (#1128): two decimals under 1 mm, one from 1 mm up", () => {
  assert.equal(xmaxText(0.25), "0.25");
  assert.equal(xmaxText(0.6), "0.60");
  assert.equal(xmaxText(0.999), "1.00");
  assert.equal(xmaxText(1), "1.0");
  assert.equal(xmaxText(4.25), "4.3");
  assert.equal(xmaxText(12), "12.0");
  assert.equal(xmaxText(undefined), "–");
});
