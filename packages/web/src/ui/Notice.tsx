import { useState, type ReactNode } from "react";
import { Icon } from "../Icon.tsx";

/**
 * A short message in the flow of a panel: info, warn (check this) or over (past a limit). Its buttons go in
 * `actions`: one row under the text, aligned with it.
 */
export function Notice(props: { tone?: "info" | "warn" | "over"; children: ReactNode; actions?: ReactNode }) {
  const tone = props.tone ?? "info";
  return (
    <div className="ui-notice" data-tone={tone} role={tone === "info" ? "note" : "status"}>
      <span className="ui-notice-icon" aria-hidden="true">
        <Icon name={tone === "info" ? "info" : "tip"} />
      </span>
      <div>{props.children}</div>
      {props.actions && <div className="ui-notice-actions">{props.actions}</div>}
    </div>
  );
}

/**
 * A notice that opens: its line, a chevron on the right; a click opens its explanation and its
 * buttons under it (a port's notes, #1345 item 50). Same look as `Notice`, all the same width in a stack.
 */
export function NoticeFold(props: { tone?: "info" | "warn" | "over"; children: ReactNode; more: ReactNode; actions?: ReactNode; defaultOpen?: boolean }) {
  const tone = props.tone ?? "info";
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  return (
    <div className="ui-notice ui-notice-fold" data-tone={tone} data-open={open ? "" : undefined}>
      <div className="ui-notice-fold-line">
        <span className="ui-notice-icon" aria-hidden="true">
          <Icon name={tone === "info" ? "info" : "tip"} />
        </span>
        <button type="button" className="ui-notice-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>{props.children}</span>
          <Icon name="chevronDown" />
        </button>
      </div>
      {open && <div className="ui-notice-fold-more">{props.more}</div>}
      {open && props.actions && <div className="ui-notice-actions">{props.actions}</div>}
    </div>
  );
}
