import type { EqItem } from "./state.ts";

/** The one low shelf that Listening → Baffle step → Compensate owns in Input → EQ. */
export const BAFFLE_SHELF_ID = "baffle-step";

/** The owned shelf, if it's in the EQ list (on or off). */
export function baffleShelf(eq: readonly EqItem[]): Extract<EqItem, { type: "lowshelf" }> | null {
  const e = eq.find((x) => x.id === BAFFLE_SHELF_ID);
  return e && e.type === "lowshelf" ? e : null;
}

/**
 * Set the compensation: `gain_db` null (or 0) removes the owned shelf; otherwise the shelf is
 * added, or replaced in place (so it never stacks), at `freq` and switched on.
 */
export function setBaffleShelf(eq: readonly EqItem[], freq: number, gain_db: number | null): EqItem[] {
  const rest = eq.filter((x) => x.id !== BAFFLE_SHELF_ID);
  if (!gain_db) return rest;
  const shelf: EqItem = { id: BAFFLE_SHELF_ID, on: true, target: "all", type: "lowshelf", freq, gain_db, q: 0.5 };
  const at = eq.findIndex((x) => x.id === BAFFLE_SHELF_ID);
  return at < 0 ? [...rest, shelf] : [...eq.slice(0, at), shelf, ...eq.slice(at + 1)];
}
