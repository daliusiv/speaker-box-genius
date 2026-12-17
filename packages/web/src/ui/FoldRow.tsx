import type { ReactNode } from "react";
import { Icon } from "../Icon.tsx";

/** A whole-width row that folds what's under it: its content, then a chevron at the end. */
export function FoldRow(props: { open: boolean; onToggle: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" className={["ui-fold-row", props.className].filter(Boolean).join(" ")} aria-expanded={props.open} onClick={props.onToggle}>
      {props.children}
      <span className="ui-fold-row-chevron" aria-hidden="true">
        <Icon name={props.open ? "chevronUp" : "chevronDown"} />
      </span>
    </button>
  );
}
