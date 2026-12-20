import { useCallback, useEffect, useReducer } from "react";
import { historyReducer, initHistory } from "./history.ts";

/** Counts focus moves, so one focus of one box is one field edit (history.ts `group`). */
let focusSeq = 0;
/**
 * The field edit a change comes from: the focused text box's current focus, for a change made by
 * typing in it (an input event). ↑/↓ nudges and other keys keep the usual timed bursts, so a typed
 * value and the nudges after it stay separate steps.
 */
export function fieldGroup(): number | undefined {
  if (typeof document === "undefined" || typeof window === "undefined") return undefined;
  const el = document.activeElement;
  const typing = window.event?.type === "input";
  return typing && el instanceof HTMLInputElement && el.type !== "range" ? focusSeq : undefined;
}

/**
 * useState with undo/redo. `setState(x, {step: true})` makes the change a separate step.
 * `normalize` runs on the first state and on every change (in the same step), returning its input when nothing needs doing.
 */
export function useUndoable<S>(initial: () => S, normalize: (s: S) => S = (s) => s) {
  const [h, dispatch] = useReducer(historyReducer<S>, undefined, () => initHistory(normalize(initial())));
  useEffect(() => {
    const bump = () => focusSeq++;
    addEventListener("focusin", bump);
    return () => removeEventListener("focusin", bump);
  }, []);
  const setState = useCallback(
    (v: S | ((s: S) => S), opts?: { step?: boolean; start?: boolean; hold?: boolean; amend?: boolean }) =>
      dispatch({
        type: "set",
        update: typeof v === "function" ? (s: S) => normalize((v as (s: S) => S)(s)) : () => normalize(v),
        now: Date.now(),
        step: opts?.step,
        start: opts?.start,
        hold: opts?.hold,
        amend: opts?.amend,
        group: fieldGroup(),
      }),
    [],
  );
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  return { state: h.present, setState, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0, stepped: !!h.stepped };
}
