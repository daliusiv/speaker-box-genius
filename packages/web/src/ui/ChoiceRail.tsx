import { useRef, type KeyboardEvent } from "react";
import { Icon, type IconName } from "../Icon.tsx";

/**
 * A long single choice in groups (export formats): a list down the side of a window on wide
 * screens, a row of pills on phones. A radio group: arrow keys move through every group, one tab stop.
 */
export function ChoiceRail<T extends string>(props: {
  label: string;
  value: T;
  groups: readonly { label: string; options: readonly { value: T; label: string; icon?: IconName; detail?: string }[] }[];
  onChange: (v: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const all = props.groups.flatMap((g) => g.options);
  const index = all.findIndex((o) => o.value === props.value);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + all.length) % all.length;
    props.onChange(all[next]!.value);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return (
    <div className="ui-rail" role="radiogroup" aria-label={props.label} ref={ref} onKeyDown={onKey}>
      {props.groups.map((g) => (
        <div key={g.label} className="ui-rail-group" role="group" aria-label={g.label}>
          <span className="ui-rail-head" aria-hidden="true">
            {g.label}
          </span>
          {g.options.map((o) => {
            const on = o.value === props.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on || (index < 0 && o === all[0]) ? 0 : -1}
                className="ui-rail-item"
                onClick={() => props.onChange(o.value)}
              >
                {o.icon && <Icon name={o.icon} />}
                <span className="ui-rail-name">{o.label}</span>
                {o.detail && <span className="ui-rail-detail">{o.detail}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
