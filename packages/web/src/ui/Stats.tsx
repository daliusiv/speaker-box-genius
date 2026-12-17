import type { ReactNode } from "react";

/** A few labelled values in a 3-across grid on a well (a table row's details). */
export function Stats(props: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="ui-stats">
      {props.items.map((it) => (
        <div key={it.label}>
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
