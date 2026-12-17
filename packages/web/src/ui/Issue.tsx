import type { CSSProperties, MouseEvent, ReactNode, Ref } from "react";
import { Icon } from "../Icon.tsx";

/** An issue's tone: over a limit, worth a look, data missing, or accepted by the user. */
export type IssueTone = "over" | "warn" | "missing" | "accepted";

/** The icon each tone carries (colour is never the only cue). */
export const issueIcon = (t: IssueTone | null | undefined) => (t === "accepted" ? "accepted" : t === "missing" ? "info" : "alert");

/** The marker beside a value: a triangle with "!" in the issue's tone (a tick once ignored); `label` is its name and tooltip. Styles: checks.css. */
export function IssueMarker(props: { tone: IssueTone; label: string; onClick: (e: MouseEvent) => void }) {
  return (
    <button type="button" className="ck-mark" data-tone={props.tone} aria-label={props.label} title={props.label} onClick={props.onClick}>
      <Icon name={props.tone === "accepted" ? "accepted" : "problem"} size={16} />
    </button>
  );
}

/** A one-line issue in place: marker, its title (a link to more), and its own buttons. */
export function IssueLineView(props: { tone: IssueTone; marker: ReactNode; text: ReactNode; onOpen: () => void; children?: ReactNode }) {
  return (
    <div className="ck-inline" data-tone={props.tone}>
      {props.marker}
      <button type="button" className="ck-inline-text" onClick={props.onOpen}>
        {props.text}
      </button>
      {props.children && <div className="ck-inline-acts">{props.children}</div>}
    </div>
  );
}

/** The count of open issues in the worst tone. `compact`: the count only (phones). */
export function IssueBadge(props: { tone: IssueTone | null; count: number; label: string; compact?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={["ck-badge", props.compact ? "sm" : "", props.className].filter(Boolean).join(" ")}
      data-tone={props.tone ?? undefined}
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      <Icon name={props.tone === "missing" ? "info" : "alert"} size={16} />
      {!props.compact && <span>Checks</span>}
      <span className="n">{props.count}</span>
    </button>
  );
}

/** An issue's row in a list: tone icon · title over where · value · chevron; opens its details below. */
export function IssueRowButton(props: { tone: IssueTone; title: ReactNode; where: ReactNode; value?: ReactNode; open: boolean; onToggle: () => void; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" ref={props.ref} className="ck-line" aria-expanded={props.open} onClick={props.onToggle}>
      <span className="ck-ico">
        <Icon name={issueIcon(props.tone)} size={16} />
      </span>
      <span className="tt">
        <span className="t">{props.title}</span>
        {props.where}
      </span>
      {props.value !== undefined && props.value !== null && props.value !== false && <span className="v">{props.value}</span>}
      <span className="chev">
        <Icon name={props.open ? "chevronUp" : "chevronDown"} size={16} />
      </span>
    </button>
  );
}

/** A group heading that folds its rows: title, a short summary, chevron. */
export function IssueFold(props: { title: ReactNode; summary: ReactNode; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="ck-fold" aria-expanded={props.open} onClick={props.onToggle}>
      <span>{props.title}</span>
      <span className="here">{props.summary}</span>
      <Icon name={props.open ? "chevronUp" : "chevronDown"} size={16} />
    </button>
  );
}

/**
 * A box's colour dot (the one it has on the charts); `hollow`: a ring (the compare driver in the same box).
 * With `onToggle` it is the button that shows or hides that design on the charts: `on` false dims it.
 */
export function Dot(props: { color: string; hollow?: boolean; size?: "sm" | "md"; className?: string; on?: boolean; onToggle?: () => void; label?: string; title?: string }) {
  const dot = (
    <span
      className={["ui-dot", props.onToggle ? undefined : props.className].filter(Boolean).join(" ")}
      data-hollow={props.hollow || undefined}
      data-size={props.size === "md" ? "md" : undefined}
      style={{ "--c": props.color } as CSSProperties}
      aria-hidden="true"
    />
  );
  if (!props.onToggle) return dot;
  const on = props.on ?? true;
  return (
    <button type="button" className={["ui-dot-toggle", props.className].filter(Boolean).join(" ")} aria-pressed={on} aria-label={props.label} title={props.title} data-off={on ? undefined : true} onClick={props.onToggle}>
      {dot}
    </button>
  );
}
