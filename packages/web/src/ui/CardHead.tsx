import type { MouseEvent, ReactNode } from "react";
import { Button } from "./Button.tsx";

/** An open card's name is only as wide as its text with a subtitle beside it: a click anywhere on the line edits it, as on a name alone. */
const editTitle = (e: MouseEvent<HTMLElement>) => e.currentTarget.querySelector("input")?.focus();

/**
 * A card's header band: lead (a `Dot` or an icon) · title, then an optional subtitle (on its line; under it when folded) · actions ·
 * an optional fold chevron. It sits on the same half-strength well as a `Section` row, with the
 * same padding and columns, so the lead lines up with the section icons below it and the chevron
 * with theirs. Folded, the band is the whole card.
 */
export function CardHead(props: {
  /** In the icon column: a `Dot` (a design's colour) or an `Icon`. */
  lead?: ReactNode;
  /** A string becomes the card's h2; anything else (an inline name editor) is used as it is. */
  title?: ReactNode;
  /** Muted text after the title; under it on a folded card (its summary). */
  sub?: ReactNode;
  /** Icon buttons and a `Menu`, in that order. */
  actions?: ReactNode;
  /** Folds the card from a chevron at the end, in the section chevrons' column. */
  fold?: { open: boolean; onToggle: () => void; label: string; disabled?: boolean };
  className?: string;
}) {
  const f = props.fold;
  return (
    <div className={["ui-card-head", props.className].filter(Boolean).join(" ")} data-folded={f && !f.open ? true : undefined}>
      {props.lead && <span className="ui-card-head-lead">{props.lead}</span>}
      <div className="ui-card-head-text" onClick={props.sub && !(f && !f.open) ? editTitle : undefined}>
        {typeof props.title === "string" ? <h2 className="ui-card-title">{props.title}</h2> : props.title}
        {props.sub && <span className="ui-card-sub">{props.sub}</span>}
      </div>
      {props.actions && <div className="ui-card-head-actions">{props.actions}</div>}
      {f && (
        <span className="ui-card-head-lead ui-card-fold">
          <Button variant="ghost" icon="chevronDown" label={f.label} aria-expanded={f.open} disabled={f.disabled} onClick={f.onToggle} />
        </span>
      )}
    </div>
  );
}
