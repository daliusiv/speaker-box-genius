import { test } from "node:test";
import assert from "node:assert/strict";
import { massFromSensitivity, sensitivityOf } from "../src/fit-tweeters.ts";

test("tweeter mass from sensitivity: the inverse of the piston's sensitivity", () => {
  // SB21SDC-C000-4's datasheet: Mms 0.25 g, Fs 720 Hz, Qes 1.55, Re 3.1 Ω, Sd 4.9 cm².
  const spl = sensitivityOf(0.25e-3, 3.1, 720, 1.55, 4.9e-4);
  assert.ok(spl > 85 && spl < 92, `${spl}`);
  assert.ok(Math.abs(massFromSensitivity(spl, 3.1, 720, 1.55, 4.9e-4) - 0.25e-3) < 1e-9);
});
