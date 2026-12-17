import type { ReactNode } from "react";

/** One result as a card (a table row on a phone): title and chips, its values under them, one action at the right. */
export function RowCard(props: { title: ReactNode; chips?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="ui-rowcard">
      <div className="ui-rowcard-main">
        <div className="ui-rowcard-title">
          <span className="ui-rowcard-name">{props.title}</span>
          {props.chips}
        </div>
        {props.children}
      </div>
      {props.action && <div className="ui-rowcard-action">{props.action}</div>}
    </div>
  );
}
