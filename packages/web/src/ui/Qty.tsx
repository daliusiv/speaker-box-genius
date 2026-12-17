/**
 * A number with its unit: the number in the text colour (`tone="accent"`: a value that differs
 * from the built one; `strong`: semibold), the unit smaller and muted after it.
 */
export function Qty(props: { value: string; unit?: string; tone?: "accent"; strong?: boolean }) {
  return (
    <span className="ui-qty" data-tone={props.tone} data-strong={props.strong ? "" : undefined}>
      <span className="ui-qty-value">{props.value}</span>
      {props.unit && <span className="ui-qty-unit">{props.unit}</span>}
    </span>
  );
}
