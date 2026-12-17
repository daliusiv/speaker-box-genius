import type { ReactNode } from "react";
import { Icon, type IconName } from "../Icon.tsx";

/** A table's column title with an icon before it (in a `table.ui-table` head cell). */
export function ColumnTitle(props: { icon?: IconName; children: ReactNode; title?: string }) {
  return (
    <span className="ui-th" title={props.title}>
      {props.icon && <Icon name={props.icon} size={14} />}
      {props.children}
    </span>
  );
}
