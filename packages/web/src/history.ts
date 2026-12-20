/**
 * Undo/redo history for the whole app state. Every change is a step, except that
 * changes arriving close together (typing a number, dragging the power slider) merge
 * into one step, so one undo takes back the whole edit rather than one keystroke.
 */
export interface History<S> {
  past: S[];
  present: S;
  future: S[];
  /** Time of the last change, for merging bursts. */
  lastAt: number;
  /** Whether the last change may absorb the next one (false right after undo/redo or a marked step). */
  open: boolean;
  /** The field edit the last change came from (one focus of one box), if any. */
  group?: number;
  /** Whether the last change was an undo or a redo, not an edit. */
  stepped?: boolean;
}

export type HistoryAction<S> =
  | {
      type: "set";
      update: (s: S) => S;
      now: number;
      step?: boolean;
      /** Starts a new step but leaves it open, so a gesture's later changes (`hold`) join it. */
      start?: boolean;
      /** Joins the open step however long ago it changed (the rest of a drag, even after a pause). */
      hold?: boolean;
      /**
       * Not the user's change: something the app adds to the state as it stands (a driver's
       * curves arriving from the database). It becomes part of the present step, whatever that
       * is, and leaves undo and redo as they were: one undo takes back the change that asked
       * for it too, and an undo that lands on a state still waiting for it isn't trapped there
       * by a new step (#1215).
       */
      amend?: boolean;
      /**
       * The field edit this change comes from (one focus of one box): changes in the same group
       * merge however slowly they are typed, so one undo takes back the whole number.
       */
      group?: number;
    }
  | { type: "undo" }
  | { type: "redo" };

/** Changes this close together count as one step. */
export const MERGE_MS = 800;
export const MAX_STEPS = 100;

export const initHistory = <S>(present: S): History<S> => ({ past: [], present, future: [], lastAt: 0, open: false });

export function historyReducer<S>(h: History<S>, a: HistoryAction<S>): History<S> {
  switch (a.type) {
    case "set": {
      const next = a.update(h.present);
      if (Object.is(next, h.present)) return h;
      if (a.amend) return { ...h, present: next, stepped: false };
      // `step` forces a step of its own (deleting a design right after typing must stay separately undoable).
      // Typed in a box (`group`): one step per focus of that box, even where the screen marks each
      // change a step (a crossover part's value), and never merged with another box's changes.
      const grouped = a.group !== undefined;
      const merge = !a.start && h.open && h.past.length > 0 && (grouped ? a.group === h.group : !a.step && (a.hold || a.now - h.lastAt < MERGE_MS));
      return {
        past: merge ? h.past : [...h.past, h.present].slice(-MAX_STEPS),
        present: next,
        future: [],
        lastAt: a.now,
        open: grouped || !a.step,
        group: a.group,
        stepped: false,
      };
    }
    case "undo": {
      if (h.past.length === 0) return h;
      return {
        past: h.past.slice(0, -1),
        present: h.past[h.past.length - 1]!,
        future: [h.present, ...h.future],
        lastAt: 0,
        open: false,
        group: undefined,
        stepped: true,
      };
    }
    case "redo": {
      if (h.future.length === 0) return h;
      return {
        past: [...h.past, h.present],
        present: h.future[0]!,
        future: h.future.slice(1),
        lastAt: 0,
        open: false,
        group: undefined,
        stepped: true,
      };
    }
  }
}

