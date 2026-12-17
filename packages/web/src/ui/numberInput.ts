import type { FocusEvent, MouseEvent } from "react";

/**
 * A click or tap into a number box selects the whole number, so one click is enough to type
 * over it (people clicked two or three times to select it: PostHog counted those as rage
 * clicks, #631). A second click places the caret as usual. Tab already selects the text.
 */
export const selectOnFocus = {
  onFocus: (e: FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    el.select();
    el.dataset.focusClick = "";
  },
  onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (el.dataset.focusClick === undefined) return;
    delete el.dataset.focusClick;
    // Keep the selection the focus made; the mouse-up would otherwise drop a caret in it.
    if (el.selectionStart === 0 && el.selectionEnd === el.value.length) e.preventDefault();
  },
  onBlur: (e: FocusEvent<HTMLInputElement>) => {
    delete e.currentTarget.dataset.focusClick;
  },
};

/** A press on the box around the input (its unit, its padding) goes to the input. */
export function focusInputIn(e: MouseEvent<HTMLElement>) {
  if (e.target instanceof HTMLInputElement) return;
  const input = e.currentTarget.querySelector("input");
  if (!input || input.disabled) return;
  e.preventDefault();
  input.focus();
}
