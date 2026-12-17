import type { ReactNode } from "react";

/**
 * A big choice or way in: an icon, a title and a line under it, the whole tile one button
 * (the launcher's ways to start, the assistant's goals). `pressed` marks the chosen one; `quiet`
 * sets a lesser choice apart (dashed, no fill).
 */
export function Tile(props: { icon?: ReactNode; title: ReactNode; children?: ReactNode; pressed?: boolean; quiet?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ui-tile" aria-pressed={props.pressed} data-quiet={props.quiet || undefined} onClick={props.onClick}>
      {props.icon && <span className="ui-tile-icon">{props.icon}</span>}
      <span className="ui-tile-text">
        <span className="ui-tile-title">{props.title}</span>
        {props.children && <span className="ui-tile-desc">{props.children}</span>}
      </span>
    </button>
  );
}

/** Tiles side by side: as many columns as fit (`min` wide each), one on a phone. */
export function TileGrid(props: { children: ReactNode; className?: string }) {
  return <div className={["ui-tile-grid", props.className].filter(Boolean).join(" ")}>{props.children}</div>;
}
