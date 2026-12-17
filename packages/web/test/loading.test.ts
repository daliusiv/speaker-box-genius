// #1286 item 4 (T-014): Isobaric with 2 drivers counted 2 pairs (4 drivers, 1 Ω).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLoading } from "../src/loading.ts";

test("switching to Isobaric halves an even count, switching back doubles it: the drivers you own stay the same", () => {
  assert.deepEqual(withLoading({ isobaric: false, drivers: 2 }, true), { isobaric: true, drivers: 1 });
  assert.deepEqual(withLoading({ isobaric: false, drivers: 4 }, true), { isobaric: true, drivers: 2 });
  assert.deepEqual(withLoading({ isobaric: true, drivers: 1 }, false), { isobaric: false, drivers: 2 });
  assert.deepEqual(withLoading({ isobaric: true, drivers: 3 }, false), { isobaric: false, drivers: 6 });
  // An odd count can't be halved: it stays (pairs).
  assert.deepEqual(withLoading({ isobaric: false, drivers: 3 }, true), { isobaric: true, drivers: 3 });
  // Unchanged loading, unchanged count; the stepper's 64 at most.
  assert.deepEqual(withLoading({ isobaric: true, drivers: 2 }, true), { isobaric: true, drivers: 2 });
  assert.deepEqual(withLoading({ isobaric: true, drivers: 40 }, false), { isobaric: false, drivers: 64 });
});
