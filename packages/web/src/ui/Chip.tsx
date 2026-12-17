import type { ReactNode } from "react";

export type Tone = "neutral" | "accent" | "warn" | "over";

/** A small label; with `onClick` it becomes a toggle chip (aria-pressed). */
export function Chip(props: {
  children: ReactNode;
  tone?: Tone;
  pressed?: boolean;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
  /** The accessible name, when the visible text is short (a value) or has a mark in it. */
  label?: string;
  /** Placement only (a strip of chips); the look stays the chip's. */
  className?: string;
  /** A one-letter toggle drawn as a 24 px circle with a mouse (System's M / S). */
  round?: boolean;
}) {
  const cls = ["ui-chip", props.className].filter(Boolean).join(" ");
  if (props.onClick)
    return (
      <button type="button" className={cls} data-tone={props.tone ?? "neutral"} data-round={props.round ? "" : undefined} aria-pressed={props.pressed} aria-label={props.label} title={props.title} disabled={props.disabled} onClick={props.onClick}>
        {props.children}
      </button>
    );
  return (
    <span className={cls} data-tone={props.tone ?? "neutral"}>
      {props.children}
    </span>
  );
}
