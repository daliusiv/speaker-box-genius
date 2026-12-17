import type { InputHTMLAttributes } from "react";
import { focusInputIn, selectOnFocus } from "./numberInput.ts";
import type { NumberState } from "./NumberField.tsx";

/**
 * The number box itself (the unit inside, right-aligned, tabular), for a field that keeps its own
 * typing rules (units converted on the fly, a blank that means "no limit", commit on Enter).
 * Most fields want NumberField, which has the rules built in.
 */
export function NumberBox({
  unit,
  unitAction,
  invalid,
  state = "plain",
  onFocus,
  onMouseUp,
  onBlur,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  unit?: string;
  /** The unit is a button that switches it (W ↔ V): `title` is its tooltip, `label` its accessible name. */
  unitAction?: { label: string; title: string; onClick: () => void };
  invalid?: boolean;
  state?: NumberState;
}) {
  return (
    <span className="ui-number" data-ph-capture-attribute-ui_part="number" data-state={state} data-invalid={invalid || undefined} onMouseDown={focusInputIn}>
      <input
        inputMode="decimal"
        {...input}
        aria-invalid={invalid || undefined}
        onFocus={(e) => {
          selectOnFocus.onFocus(e);
          onFocus?.(e);
        }}
        onMouseUp={(e) => {
          selectOnFocus.onMouseUp(e);
          onMouseUp?.(e);
        }}
        onBlur={(e) => {
          selectOnFocus.onBlur(e);
          onBlur?.(e);
        }}
      />
      {unit &&
        (unitAction ? (
          <button
            type="button"
            className="ui-number-unit ui-number-unit-button"
            title={unitAction.title}
            aria-label={unitAction.label}
            // Not the box's own press, which puts the caret in the number.
            onMouseDown={(e) => e.stopPropagation()}
            onClick={unitAction.onClick}
          >
            {unit}
          </button>
        ) : (
          <span className="ui-number-unit" aria-hidden="true">
            {unit}
          </span>
        ))}
    </span>
  );
}
