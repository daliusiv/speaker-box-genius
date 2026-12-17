import { MERGE_MS } from "./history.ts";
import type { UsageProps } from "./telemetrySchema.ts";

/**
 * Usage stat for ↑/↓ nudges in number boxes (#1600): one `value_nudged` per burst of steps on one
 * box, the same unit as its undo step (history.ts MERGE_MS), with only the modifier and whether the
 * box is a T/S value. Never the number or the field.
 *
 * Read from one keydown listener on the document: a nudge that changed the value called
 * preventDefault in the box's own handler (NumberField, components.tsx Num, TsEditor), which React
 * runs before the event reaches the document; an empty, invalid or calculated box leaves it
 * unprevented and isn't counted. A box already at its limit does count: it calls preventDefault()
 * before it knows the value stays. A burst reports only its first step's modifier.
 */
export type Nudge = Required<UsageProps<"value_nudged">>;

type Key = { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; defaultPrevented: boolean; target: EventTarget | null };

/** The event to send for this keydown, or null (not a nudge, or one more step of the same burst). */
export function nudgeTracker(now: () => number = () => Date.now()) {
  let last: { el: EventTarget; at: number } | null = null;
  return (e: Key): Nudge | null => {
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.ctrlKey || e.metaKey || !e.defaultPrevented) return null;
    const el = e.target as Element | null;
    if (!el || el.tagName !== "INPUT" || !(el.getAttribute("aria-keyshortcuts") ?? "").includes("ArrowUp")) return null;
    const t = now();
    const same = last !== null && last.el === el && t - last.at < MERGE_MS;
    last = { el, at: t };
    if (same) return null;
    return { modifier: e.shiftKey ? "shift" : e.altKey ? "alt" : "none", editor: el.closest(".ts-editor") ? "ts" : "field" };
  };
}
