import type { ReactNode } from "react";

/** Text for screen readers only: no pixels (an empty table header's name, #1216). */
export function SrOnly(props: { children: ReactNode }) {
  return <span className="ui-sr-only">{props.children}</span>;
}
