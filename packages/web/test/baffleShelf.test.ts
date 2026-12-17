import { test } from "node:test";
import assert from "node:assert/strict";
import { BAFFLE_SHELF_ID, baffleShelf, setBaffleShelf } from "../src/baffleShelf.ts";
import { decodeState, encodeState, DEFAULT_STATE } from "../src/state.ts";
import type { EqItem } from "../src/state.ts";

const pk: EqItem = { id: "d1", on: true, target: "all", type: "peak", freq: 40, gain_db: -3, q: 2 };

test("baffle step compensation: picking again replaces the shelf, never stacks", () => {
  let eq = setBaffleShelf([pk], 136, 3);
  eq = setBaffleShelf(eq, 136, 6);
  assert.equal(eq.filter((e) => e.id === BAFFLE_SHELF_ID).length, 1);
  assert.deepEqual(baffleShelf(eq), { id: BAFFLE_SHELF_ID, on: true, target: "all", type: "lowshelf", freq: 136, gain_db: 6, q: 0.5 });
  assert.equal(eq[0], pk);
});

test("baffle step compensation: Off removes only its own shelf", () => {
  const eq = setBaffleShelf(setBaffleShelf([pk], 136, 3), 136, null);
  assert.deepEqual(eq, [pk]);
  assert.equal(baffleShelf(eq), null);
});

test("baffle step compensation: a new step or a shelf switched off in EQ is replaced in place", () => {
  const eq = setBaffleShelf([pk], 136, 3).map((e) => (e.id === BAFFLE_SHELF_ID ? { ...e, on: false } : e));
  const next = setBaffleShelf([...eq, { ...pk, id: "d3" }], 150, 3);
  assert.deepEqual(next.map((e) => e.id), ["d1", BAFFLE_SHELF_ID, "d3"]);
  assert.equal(baffleShelf(next)?.on, true);
  assert.equal(baffleShelf(next)?.freq, 150);
});

test("baffle step compensation: the shelf keeps its id through a share link", () => {
  const s = { ...DEFAULT_STATE, eq: setBaffleShelf([pk], 136, 3) };
  const back = decodeState(encodeState(s));
  assert.equal(baffleShelf(back!.eq)?.gain_db, 3);
});
