/** A dragged drive slider updates the charts at most every DRIVE_COMMIT_MS, and always lands on where it stopped. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { throttle, type Clock } from "../src/throttle.ts";

function fakeClock() {
  let t = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  const clock: Clock = {
    now: () => t,
    set: (fn, ms) => {
      const id = next++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clear: (id) => {
      timers = timers.filter((x) => x.id !== id);
    },
  };
  const advance = (ms: number) => {
    t += ms;
    for (const due of timers.filter((x) => x.at <= t)) {
      timers = timers.filter((x) => x !== due);
      due.fn();
    }
  };
  return { clock, advance };
}

test("the first move goes out at once, the rest at most every ms, the last one always", () => {
  const { clock, advance } = fakeClock();
  const sent: number[] = [];
  const th = throttle<number>((v) => sent.push(v), 150, clock);
  th.push(1);
  assert.deepEqual(sent, [1], "leading edge");
  for (let i = 2; i <= 10; i++) {
    advance(20);
    th.push(i);
  }
  // 180 ms in: one held value went out at 150 ms.
  assert.deepEqual(sent, [1, 8]);
  advance(200);
  assert.deepEqual(sent, [1, 8, 10], "trailing edge lands on the last position");
});

test("flush sends a held value now; cancel drops it", () => {
  const { clock, advance } = fakeClock();
  const sent: number[] = [];
  const th = throttle<number>((v) => sent.push(v), 150, clock);
  th.push(1);
  th.push(2);
  th.flush();
  assert.deepEqual(sent, [1, 2]);
  th.flush();
  assert.deepEqual(sent, [1, 2], "nothing held, nothing sent");
  advance(10);
  th.push(3);
  th.cancel();
  advance(500);
  assert.deepEqual(sent, [1, 2]);
});

test("keyboard steps spaced out each go through at once", () => {
  const { clock, advance } = fakeClock();
  const sent: number[] = [];
  const th = throttle<number>((v) => sent.push(v), 150, clock);
  for (let i = 1; i <= 3; i++) {
    th.push(i);
    advance(300);
  }
  assert.deepEqual(sent, [1, 2, 3]);
});
