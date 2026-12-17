import type { ReactNode } from "react";

/** A plain frame around a result: a notice's border, corners and padding, without its icon or tint. */
export function Frame(props: { children: ReactNode; className?: string }) {
  return <div className={["ui-frame", props.className].filter(Boolean).join(" ")}>{props.children}</div>;
}
