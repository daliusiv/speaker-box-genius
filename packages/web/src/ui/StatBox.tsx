import type { ReactNode } from "react";

/** Labelled values in boxes side by side, one equal column each (a result card's numbers). */
export function StatBoxes(props: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="ui-statboxes">
      {props.items.map((it) => (
        <div key={it.label}>
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
