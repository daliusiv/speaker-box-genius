/** A tap on the drive slider's track doesn't jump the drive on a phone; a drag still moves it (#830). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TAP_SLOP_PX, tapGuard } from "../src/tapGuard.ts";

test("touch: a tap changes nothing, a sideways drag does", () => {
  const g = tapGuard();
  g.down("touch", 300);
  assert.equal(g.allows(), false, "the jump on touch-down is ignored");
  g.move(303);
  assert.equal(g.allows(), false, "a wobble is still a tap");
  g.up();
  g.down("touch", 300);
  g.move(300 - TAP_SLOP_PX);
  assert.equal(g.allows(), true, "dragging follows the finger");
  g.up();
});

test("mouse, pen and the keyboard work as before", () => {
  const g = tapGuard();
  assert.equal(g.allows(), true, "keyboard, no pointer");
  g.down("mouse", 100);
  assert.equal(g.allows(), true);
  g.up();
  g.down("pen", 100);
  assert.equal(g.allows(), true);
});
