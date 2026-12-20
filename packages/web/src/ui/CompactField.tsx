import type { KeyboardEventHandler, ReactNode } from "react";
import { Icon } from "../Icon.tsx";

/**
 * A compact cell for a grid of related values (the T/S editor): one box with the label inside on
 * the left, the value right-aligned, then the unit. Takes text, so a value can be typed with a
 * unit ("1.9 ft³"). Typed: solid with an accent edge, bold. Calculated: dashed, the value as a
 * grey placeholder. `problem` draws the edge in the warning colour. With `onClear`, a × replaces
 * the unit while the cell is being edited. An empty `unit` ("") keeps the unit's space, so a value
 * with no unit ends where the others do.
 */
export function CompactField(props: {
  label: string;
  value: string;
  placeholder?: string;
  unit?: ReactNode;
  state: "typed" | "calculated";
  problem?: boolean;
  /** What the value is: listed in the card's ⓘ help sheet. */
  help?: string;
  keyShortcuts?: string;
  onChange: (text: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  onClear?: () => void;
}) {
  return (
    <label className="ui-compact" data-state={props.state} data-problem={props.problem || undefined} data-help={props.help} data-help-title={props.help ? props.label : undefined}>
      <span className="ui-compact-label">{props.label}</span>
      <input
        inputMode="decimal"
        value={props.value}
        placeholder={props.placeholder}
        aria-keyshortcuts={props.keyShortcuts}
        onKeyDown={props.onKeyDown}
        onChange={(e) => props.onChange(e.currentTarget.value)}
      />
      {props.onClear && (
        <button
          type="button"
          className="ui-compact-clear"
          title={`Clear ${props.label} (let it be calculated)`}
          aria-label={`Clear ${props.label}`}
          // Mouse convenience: keyboard users can simply delete the text, so keep it out of the tab order.
          tabIndex={-1}
          // Keep focus in the field: on phones the button only shows while the field has focus,
          // and moving focus away would hide it before the tap lands.
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.preventDefault()}
          onClick={props.onClear}
        >
          <Icon name="close" />
        </button>
      )}
      {props.unit !== undefined && <span className="ui-compact-unit">{props.unit}</span>}
    </label>
  );
}
