import type { InputHTMLAttributes } from "react";

/**
 * Text you edit in place, drawn as plain text (a card's name): no box until it has focus,
 * then an accent underline. `aria-label` is required, as there is no visible label.
 */
export function InlineText(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { "aria-label": string }) {
  // A long name ends in … while not being edited; the whole name shows on hover.
  // `size`: about as wide as the name, for a browser without `field-sizing` (a card head's title, ui.css).
  return <input title={typeof props.value === "string" ? props.value : undefined} size={typeof props.value === "string" ? Math.max(1, props.value.length) : undefined} {...props} type="text" className={["ui-inline-text", props.className].filter(Boolean).join(" ")} />;
}
