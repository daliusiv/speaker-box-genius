import { useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "../Icon.tsx";
import { HelpScope } from "./CardMenu.tsx";
import { collectHelp, HelpButton, type HelpEntry } from "./Help.tsx";

/**
 * One collapsible row: icon · title · current value · chevron. The value says what's inside
 * while it's closed ("Xmax 12 mm · Pe 250 W"), so most people never need to open it. Open, an ⓘ
 * beside the chevron (when there's anything to explain) explains this row's fields (their `help`, plus `help` here for fields that
 * only appear after a choice). It sits next to the summary, not in it, so it never toggles the row.
 */
export function Section(props: {
  /** The row's icon, or `lead` in its place (a way's badge). One of the two. */
  icon?: IconName;
  lead?: ReactNode;
  title: string;
  value?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  /** A Checks marker for the row (an `IssueMarker`): beside the value while closed. It sits in the
   *  summary (a closed row hides everything else) and its click never toggles the row. */
  mark?: ReactNode;
  /** A Checks marker before the title, shown open or closed (a field in the row has a problem). Its click never toggles the row. */
  markBefore?: ReactNode;
  /** Fields this row can show that aren't on screen now (they appear after a choice). */
  help?: readonly HelpEntry[];
  /** `false`: no ⓘ of its own; its fields' help is listed under its title in the card's Help (`collectHelpGroups`), `help` included. Default: none inside a card with Help (`HelpScope`), else an ⓘ. */
  helpButton?: boolean;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const scoped = useContext(HelpScope);
  const ownHelp = props.helpButton ?? !scoped;
  // The ⓘ shows only when there's something to explain (checked after each render, as fields come and go).
  const [explained, setExplained] = useState(true);
  useLayoutEffect(() => {
    const now = (props.help?.length ?? 0) > 0 || collectHelp(body.current).length > 0;
    if (now !== explained) setExplained(now);
  });
  return (
    <details className="ui-section" data-marked={props.mark ? "" : undefined} open={props.open} onToggle={(e) => props.onToggle?.(e.currentTarget.open)}>
      <summary data-ph-capture-attribute-ui_part="section">
        {props.lead !== undefined ? <span className="ui-section-lead">{props.lead}</span> : props.icon ? <Icon name={props.icon} /> : <span />}
        {props.markBefore ? (
          <span className="ui-section-title ui-section-title-marked">
            <span className="ui-section-mark-before" onClick={(e) => e.preventDefault()}>
              {props.markBefore}
            </span>
            {props.title}
          </span>
        ) : (
          <span className="ui-section-title">{props.title}</span>
        )}
        <span className="ui-section-value" data-numeric title={typeof props.value === "string" ? props.value : undefined}>
          {props.value}
        </span>
        <span className="ui-section-chevron" aria-hidden="true">
          <Icon name="chevronDown" />
        </span>
        {props.mark && (
          <span className="ui-section-mark" onClick={(e) => e.preventDefault()}>
            {props.mark}
          </span>
        )}
      </summary>
      {ownHelp && explained && <HelpButton className="ui-section-help" title={props.title} icon={props.icon} collect={() => collectHelp(body.current)} extra={props.help} />}
      <div className="ui-section-body" ref={body}>
        {!ownHelp &&
          props.help?.map((e) => <span key={e.label} hidden data-help={e.text} data-help-title={e.label} data-help-extra="" />)}
        {props.children}
      </div>
    </details>
  );
}

/**
 * Rows of which one is open at a time (opening one closes the others). `row(id)` gives a
 * `Section` its `open` and `onToggle`; `open` / `setOpen` let the page open a row itself.
 */
export function useOneOpen<K extends string | number>(initial: K | null = null) {
  const [open, setOpen] = useState<K | null>(initial);
  const row = useCallback(
    (id: K) => ({
      open: open === id,
      onToggle: (o: boolean) => setOpen((cur) => (o ? id : cur === id ? null : cur)),
    }),
    [open],
  );
  return { open, setOpen, row };
}
