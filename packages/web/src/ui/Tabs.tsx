import { useRef, type ButtonHTMLAttributes, type KeyboardEvent } from "react";

/**
 * One tab in a tab bar built by hand (the panel tabs, the phone's bottom bar, the chart tabs): a
 * button with role="tab", reached by arrow keys (only the selected one is a tab stop).
 */
export function Tab({ selected, stop, className, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "role"> & {
  selected: boolean;
  /** The tab stop of a bar with no selected tab. */
  stop?: boolean;
}) {
  return <button {...rest} type="button" role="tab" aria-selected={selected} tabIndex={selected || stop ? 0 : -1} className={[selected ? "on" : "", className].filter(Boolean).join(" ") || undefined} />;
}

/** Arrow keys, Home and End move between a tab bar's tabs and select the one they land on. */
export function useTabKeys<E extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<E>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...(ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]") ?? [])];
    const i = tabs.findIndex((t) => t === document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const n = tabs.length;
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    tabs[j]!.focus();
    tabs[j]!.click();
  };
  return { ref, onKeyDown };
}
