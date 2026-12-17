import { useRef, type KeyboardEvent } from "react";
import { Icon, type IconName } from "../Icon.tsx";

/** Two to four choices side by side (a radio group: arrow keys move, one tab stop). */
export function Segmented<T extends string>(props: {
  id?: string;
  label: string;
  value: T;
  options: readonly {
    value: T;
    label: string;
    /** What a short label (a unit) stands for: the tooltip and the accessible name. */
    title?: string;
    /** An icon before the label; with an empty label, `title` names it. */
    icon?: IconName;
    /** Not available now; `hint` says why (the tooltip). Arrow keys skip it. */
    disabled?: boolean;
    hint?: string;
  }[];
  onChange: (v: T) => void;
  /** "pill": joined chips, for a chart header (24 px with a mouse, 34 px on touch). */
  variant?: "pill";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const index = props.options.findIndex((o) => o.value === props.value);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const n = props.options.length;
    let next = index;
    for (let k = 0; k < n; k++) {
      next = (next + step + n) % n;
      if (!props.options[next]!.disabled) break;
    }
    if (next === index || props.options[next]!.disabled) return;
    props.onChange(props.options[next]!.value);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return (
    <div className="ui-segmented" data-variant={props.variant} role="radiogroup" aria-label={props.label} id={props.id} ref={ref} onKeyDown={onKey}>
      {props.options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={i === index}
          title={o.hint ?? o.title}
          aria-label={o.title}
          disabled={o.disabled}
          tabIndex={i === index || (index < 0 && i === 0) ? 0 : -1}
          onClick={() => props.onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
