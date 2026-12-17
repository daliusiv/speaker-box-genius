/**
 * Folding a slot port that is longer than the box is deep (#776).
 *
 * The slot's opening sits on the baffle against the floor. The slot runs back along the floor
 * under a shelf; when it's too long for that, it turns up the back wall behind a riser; longer
 * still, it turns forward again under the top behind a top board. The box's floor, back and top
 * are the slot's other walls, so each leg needs one board (as wide as the slot). Each turn
 * leaves an h × w opening so the area doesn't pinch, and the open end stays at least one slot
 * height (h) clear of the wall it faces.
 *
 * Lengths are the slot's centre line, which is what the simulation takes as the port length.
 * All in mm. The fold frame: u = depth from the baffle's inner face, v = height above the floor
 * (inside faces).
 */

export type SlotFoldKind = "straight" | "L" | "L-top" | "U";

/** One board of the fold: its side section in the fold frame (u along the depth from the baffle, v up from the floor). */
export interface FoldBoard {
  name: string;
  /** What it does, in a few words for the cut list ("the shelf over the floor"). */
  role: string;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Cut size: its length along the slot (mm) by the slot's width. */
  length: number;
}

export interface SlotFold {
  kind: SlotFoldKind;
  boards: FoldBoard[];
  /** The slot's centre line as built (mm): the length asked for, except in the "L-top" band (see slotFold). */
  path: number;
  /** Air inside the slot (litres): width × height × centre line. */
  air_l: number;
  /** The boards' wood (litres). */
  boards_l: number;
  /** How the slot runs, in plain words, for the cut list. */
  text: string;
}

/**
 * The fold for one slot (width w across the box, height h, centre line `length`) in a box with
 * this inside size, with boards `board` mm thick. Null when no fold fits (a slot wider than the
 * box, or longer than a U allows).
 *
 * - straight: length ≤ D − h (one shelf; the cut list's usual slot wall).
 * - L: up to D + H − 2h: along the floor, up the back; the riser stops h under the top.
 * - L-top: up to D + H − h + T: the riser runs up to h under the top, where the slot turns
 *   forward and opens straight away (no third board). Its centre line is then D + H − h + T,
 *   up to h longer than asked: within the trim a slot along walls needs anyway.
 * - U: up to 2D + H − 3h: forward again under the top, ending h behind the baffle.
 */
export function slotFold(inside: { width: number; height: number; depth: number }, slot: { width: number; height: number }, length: number, board: number): SlotFold | null {
  const { width: W, height: H, depth: D } = inside;
  const { width: w, height: h } = slot;
  const T = Math.max(0, board);
  if (!(w > 0 && h > 0 && length > 0) || w > W || 3 * h + 2 * T > H || 2 * h + T > D) return null;
  const vol = (mm3: number) => mm3 / 1e6;
  const make = (kind: SlotFoldKind, boards: FoldBoard[], path: number, text: string): SlotFold => ({
    kind,
    boards,
    path,
    air_l: vol(w * h * path),
    boards_l: vol(boards.reduce((s, b) => s + b.length, 0) * w * T),
    text,
  });
  const shelf = (len: number): FoldBoard => ({ name: "Slot wall 1", role: "the shelf over the floor, from the baffle", u0: 0, u1: len, v0: h, v1: h + T, length: len });
  const riser = (top: number): FoldBoard => ({ name: "Slot wall 2", role: `up the back, ${Math.round(h)} mm in front of it`, u0: D - h - T, u1: D - h, v0: h, v1: top, length: top - h });

  if (length <= D - h) return make("straight", [shelf(length)], length, "The slot runs straight back along the floor; the floor is its other side.");
  const shelfLen = D - h - T;
  if (length <= D + H - 2 * h) {
    const top = length - D + h;
    return make("L", [shelf(shelfLen), riser(top)], length, "The slot folds as an L: along the floor and up the back. The floor and back are its other sides.");
  }
  if (length < D + H - h + T) {
    return make("L-top", [shelf(shelfLen), riser(H - h)], D + H - h + T, "The slot folds along the floor and up the back, and opens forward under the top. The floor, back and top are its other sides.");
  }
  if (length <= 2 * D + H - 3 * h) {
    const end = 2 * D + H - 2 * h - length;
    const top: FoldBoard = { name: "Slot wall 3", role: "under the top, from slot wall 2 forward", u0: end, u1: D - h - T, v0: H - h - T, v1: H - h, length: D - h - T - end };
    return make("U", [shelf(shelfLen), riser(H - h), top], length, "The slot folds as a U: along the floor, up the back and forward under the top. The floor, back and top are its other sides.");
  }
  return null;
}

/** The volume (litres) a folded slot takes from the box: its air and its boards. */
export const foldDisplacement = (f: SlotFold) => f.air_l + f.boards_l;

/**
 * The fold the cut list uses, or null: one slot (count 1) longer than the box's inside depth less
 * half its smaller side (where a straight slot stops fitting), folded when a fold fits.
 */
export function foldFor(inside: { width: number; height: number; depth: number }, slot: { width: number; height: number }, count: number, length: number, board: number): SlotFold | null {
  if (count !== 1 || !(length > inside.depth - Math.min(slot.width, slot.height) / 2)) return null;
  return slotFold(inside, slot, length, board);
}
