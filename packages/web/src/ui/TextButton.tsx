import type { ReactNode } from "react";

/**
 * An action inside a sentence or a table cell, drawn as a link: "Show at the rated 250 W",
 * an over-limit value that opens its chart. `tone`: accent (default), over or warn (a value past
 * or near its limit, dotted), inherit (the cell's own colour, dotted).
 */
export function TextButton(props: { children: ReactNode; onClick: () => void; tone?: "accent" | "over" | "warn" | "inherit"; title?: string; className?: string; "aria-label"?: string; stopPropagation?: boolean }) {
  return (
    <button
      type="button"
      className={["ui-text-button", props.className].filter(Boolean).join(" ")}
      data-tone={props.tone ?? "accent"}
      title={props.title}
      aria-label={props["aria-label"]}
      onClick={(e) => {
        if (props.stopPropagation) e.stopPropagation();
        props.onClick();
      }}
    >
      {props.children}
    </button>
  );
}
