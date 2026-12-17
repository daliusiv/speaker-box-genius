import type { ReactNode } from "react";

/**
 * A calculated value in a field row: label left, value right, tabular figures. `note` is a
 * quieter aside after the value (regular weight, muted), e.g. "(Qts 0.37, +53 %)".
 */
export function Readout(props: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: "over" }) {
  return (
    <div className="ui-field ui-readout" data-wide data-tone={props.tone}>
      <span className="ui-field-label">{props.label}</span>
      <output>
        {props.value}
        {props.note != null && <span className="ui-readout-note"> {props.note}</span>}
      </output>
    </div>
  );
}
