import { createContext, useContext } from "react";

/** Shows a short message in the app's toast. Outside the app (tests, the catalogue) it does nothing. */
export const NotifyContext = createContext<(text: string) => void>(() => {});

export const useNotify = () => useContext(NotifyContext);

/**
 * A click that lands on a toast's button within this long of it appearing is ignored: a toast
 * that replaces another (Size boxes for it → "Sized 3 boxes… Undo") puts its button under the
 * pointer, and the second click of a double click would undo what the first one did.
 */
export const TOAST_GUARD_MS = 400;
export const tooSoon = (shownAt: number, now = Date.now()) => now - shownAt < TOAST_GUARD_MS;
