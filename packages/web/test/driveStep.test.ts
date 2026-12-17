import { test } from "node:test";
import assert from "node:assert/strict";
import { powerAt, powerKeyStep } from "../src/driveStep.ts";

/** What the browser does with one arrow key: the value on the slider's 0.01 grid, one step on. */
const arrow = (from: number, dir: 1 | -1) => Math.min(4, Math.max(0, (Math.round(from * 100) + dir) / 100));

test("#1681: from 1 W every arrow key raises the power, and the way back ends at 1 W", () => {
  let at = 0;
  const up = [powerAt(at)];
  while (at < 4) {
    at = powerKeyStep(arrow(at, 1), at);
    assert.ok(powerAt(at) > up.at(-1)!, `stuck at ${up.at(-1)} W`);
    up.push(powerAt(at));
  }
  assert.deepEqual(up.slice(0, 4), [1, 1.1, 1.2, 1.3]);
  assert.equal(up.at(-1), 10000);
  let power = powerAt(at);
  while (at > 0) {
    at = powerKeyStep(arrow(at, -1), at);
    assert.ok(powerAt(at) < power, `stuck at ${power} W`);
    power = powerAt(at);
  }
  assert.equal(power, 1);
});

test("#1681: a bigger key step lands where the browser put it", () => {
  assert.equal(powerAt(powerKeyStep(0.4, 0)), powerAt(0.4));
  assert.equal(powerAt(powerKeyStep(0, 2)), 1);
  assert.equal(powerAt(powerKeyStep(4, 2)), 10000);
});

test("#1681: the browser's rounding of the position it was given isn't a step", () => {
  const at = Math.log10(1.1);
  assert.equal(powerKeyStep(0.04, at), at);
});
