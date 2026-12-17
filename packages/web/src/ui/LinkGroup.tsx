import type { ReactNode } from "react";

/** A product's mark and name on one line (a site footer's brand block). Plain text, not a link. */
export function Brand(props: { mark: ReactNode; children: ReactNode }) {
  return (
    <p className="ui-brand">
      {props.mark}
      <span>{props.children}</span>
    </p>
  );
}

/**
 * A titled column of quiet links (a site footer's groups): a small caps title, then tap-tall
 * links, plain until hovered. Its children are `<li>`s holding an `<a>` or a `TextButton`.
 */
export function LinkGroup(props: { title: string; children: ReactNode }) {
  return (
    <div className="ui-link-group">
      <h2 className="ui-link-group-title">{props.title}</h2>
      <ul>{props.children}</ul>
    </div>
  );
}
