import { Children, useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Layout parts: screens are assembled from these, not styled. Spacing, sizes and alignment
 * live here (ui.css); a screen's own stylesheet only places things (grid, flex, widths).
 */

/** A space token name: the gap between a Stack's children. */
export type Space = "1" | "2" | "3" | "4" | "6" | "8" | "section";

/** Blocks one under another with one gap. The only way to space blocks vertically. */
export function Stack(props: { gap?: Space; children: ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <div className={cx("ui-stack", props.className)} data-gap={props.gap ?? "3"} aria-label={props["aria-label"]}>
      {props.children}
    </div>
  );
}

/**
 * A row of buttons. Wraps as one unit; on phones keep it to 3 buttons (more go into a Menu).
 * `end` puts it under the field it acts on, on the control column's right edge.
 */
export function ActionRow(props: { align?: "start" | "end" | "between"; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!import.meta.env?.DEV || !ref.current || !window.matchMedia("(max-width: 767px)").matches) return;
    const shown = [...ref.current.querySelectorAll(".ui-button")].filter((b) => b.checkVisibility());
    if (shown.length > 3) console.warn(`ActionRow: ${shown.length} buttons on a phone (3 at most; put the rest in a Menu)`, ref.current);
  });
  return (
    <div ref={ref} className={cx("ui-action-row", props.className)} data-align={props.align ?? "start"}>
      {props.children}
    </div>
  );
}

/** Quiet links (ghost ButtonLinks or ghost Buttons) with an even gap; wraps. */
export function LinkRow(props: { children: ReactNode; className?: string }) {
  return <div className={cx("ui-link-row", props.className)}>{props.children}</div>;
}

/** Chips under their label (never beside it, so a wrapping row keeps its left edge). */
export function ChipGroup(props: { label: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cx("ui-chip-group", props.className)} role="group" aria-labelledby={id}>
      <span className="ui-chip-group-label" id={id}>
        {props.label}
      </span>
      <div className="ui-chip-group-chips">{props.children}</div>
    </div>
  );
}

/** A heading inside a card or section: one size, weight, colour and gap above. */
export function Subheading(props: {
  children: ReactNode;
  level?: 3 | 4;
  id?: string;
  /** A hairline above it: a new group inside the same row or card. */
  divider?: boolean;
  /** One small control at its right end: an icon button that goes somewhere, or a small text button (it never shrinks; the title wraps beside it). */
  action?: ReactNode;
  /** With `divider`: no margin of its own above the hairline (a title row inside a Stack: the Stack's gap is the space). */
  tight?: boolean;
}) {
  const H = props.level === 4 ? "h4" : "h3";
  const head = (
    <H className="ui-subheading" id={props.id}>
      {props.children}
    </H>
  );
  if (!props.divider && !props.action) return head;
  return (
    <div className="ui-subheading-row" data-divider={props.divider ? "" : undefined} data-tight={props.tight ? "" : undefined}>
      {head}
      {props.action}
    </div>
  );
}

/** Info-only text: a plain muted line, never a collapsible panel. */
export function Hint(props: {
  children: ReactNode;
  id?: string;
  className?: string;
  /** "end": under a value on the right (a ValueRow's note). */
  align?: "end";
  /** "xs": small print (a licence line). */
  size?: "xs";
}) {
  return (
    <p className={cx("ui-hint", props.className)} id={props.id} data-align={props.align} data-size={props.size}>
      {props.children}
    </p>
  );
}

/**
 * Label left, value right on the field-row grid, so its right edge lines up with the controls
 * above and below. The value may be text, a link, a chip and a button.
 */
export function ValueRow(props: { label: ReactNode; children: ReactNode; tone?: "over" | "warn"; /** A remark in words, not a worked-out value: regular weight. */ remark?: boolean; /** What the value is: listed in the card's Help under the label. */ help?: string }) {
  return (
    <div className="ui-field ui-value-row" data-wide data-tone={props.tone} data-remark={props.remark || undefined} data-help={props.help} data-help-title={props.help && typeof props.label === "string" ? props.label : undefined}>
      <span className="ui-field-label">{props.label}</span>
      <span className="ui-value-row-value">{props.children}</span>
    </div>
  );
}

/**
 * One item in a list: a lead (icon, swatch, dot), a title that ellipsises (the full name is in
 * its tooltip), an optional second line, and at most two trailing actions plus a Menu.
 */
export function ListRow(props: { lead?: ReactNode; title: string; sub?: ReactNode; trailing?: ReactNode; current?: boolean }) {
  if (import.meta.env?.DEV && Children.count(props.trailing) > 3) console.warn(`ListRow "${props.title}": at most two actions plus a Menu`);
  return (
    <div className="ui-list-row" aria-current={props.current || undefined}>
      {props.lead && <span className="ui-list-row-lead">{props.lead}</span>}
      <span className="ui-list-row-text">
        <span className="ui-list-row-title" title={props.title}>
          {props.title}
        </span>
        {props.sub && <span className="ui-list-row-sub">{props.sub}</span>}
      </span>
      {props.trailing && <span className="ui-list-row-trailing">{props.trailing}</span>}
    </div>
  );
}

const cx = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");
