import type { ReactNode } from "react";

/**
 * Independent on/off toggles joined into one pill, for a chart header: the pill Segmented's
 * look (hairline between them, pressed = accent), but each one switches on its own (aria-pressed).
 */
export function ToggleGroup(props: {
  /** The group's accessible name. */
  label: string;
  items: readonly {
    key: string;
    label: string;
    pressed: boolean;
    onToggle: () => void;
    /** The tooltip and accessible name, when the label alone is short. */
    title?: string;
    /** The accessible name only (no tooltip), when the label alone is short. */
    ariaLabel?: string;
  }[];
  /** A `MenuSelect look="header"` joined on as the last segment, for an option that is one of a list; `menuOn`: something is picked in it (pressed look). */
  menu?: ReactNode;
  menuOn?: boolean;
}) {
  const group = (
    <div className="ui-segmented ui-toggle-group" data-variant="pill" role="group" aria-label={props.label}>
      {props.items.map((t) => (
        <button key={t.key} type="button" aria-pressed={t.pressed} title={t.title} aria-label={t.ariaLabel ?? t.title} onClick={t.onToggle}>
          {t.label}
        </button>
      ))}
    </div>
  );
  if (!props.menu) return group;
  return (
    <div className="ui-toggle-join" data-on={props.menuOn || undefined}>
      {group}
      {props.menu}
    </div>
  );
}
