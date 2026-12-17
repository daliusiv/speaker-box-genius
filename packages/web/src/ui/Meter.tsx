import type { CSSProperties } from "react";

/** A small bar under a value: its length against the other rows' (0–1). Decorative. */
export function Meter(props: { value: number }) {
  const v = Math.min(1, Math.max(0, Number.isFinite(props.value) ? props.value : 0));
  return (
    <span className="ui-meter" aria-hidden="true">
      <span style={{ "--v": v } as CSSProperties} />
    </span>
  );
}
