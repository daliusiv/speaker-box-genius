import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import tokens from "./tokens.json";

/**
 * Two columns once the part itself is wide enough, one under the other below that. The width is
 * the part's own (a container query), not the window's: a card in a narrow main area stacks.
 * - `even`: two equal columns from `container.split-even` (Build › Views: Front | Side).
 * - `aside`: a main column of at most `size.split-main` and a side column of at least
 *   `size.split-aside` that takes the rest, from `container.split-aside` (Build › Cut list: the
 *   table and the sheet; on a wide screen the drawing grows, not the table).
 * `cols` sets the side-by-side columns (`--split-cols`), e.g. two drawings at one scale.
 */
export function Split(props: { kind: "even" | "aside"; children: [ReactNode, ReactNode]; className?: string; cols?: string }) {
  return (
    <div className={cx("ui-split", props.className)} data-kind={props.kind} style={props.cols ? ({ "--split-cols": props.cols } as CSSProperties) : undefined}>
      <div className="ui-split-grid">
        <div className="ui-split-main">{props.children[0]}</div>
        <div className="ui-split-side">{props.children[1]}</div>
      </div>
    </div>
  );
}

/** The width at which a Split of this kind goes side by side (px). */
export const SPLIT_AT = { even: tokens.container["split-even"], aside: tokens.container["split-aside"] } as const;

/** The least width of the side column of an `aside` Split (px). */
export const SPLIT_ASIDE_PX = tokens.size["split-aside"].default;

/** The tallest a drawing is drawn (px, `--size-drawing-max`). */
export const DRAWING_MAX_PX = tokens.size["drawing-max"].default;

/**
 * Whether an element is at least `at` px wide, followed as it resizes: for a screen that shows
 * different controls once a Split is side by side (Build's views: "2D | 3D" instead of one view
 * at a time). Starts false until measured. Give the returned callback as the element's `ref`.
 */
export function useWiderThan<T extends HTMLElement>(at: number): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!el) return;
    const on = () => setWide(el.clientWidth >= at);
    on();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, at]);
  return [setEl, wide];
}

/**
 * Labelled fields on one row (W × H and Kerf beside a preset menu): each child is a field row
 * (FieldRow, or the app's Num), shown with its label before a narrower box. Below
 * `container.inline-fields` they are ordinary field rows again, one under the other, so a phone
 * gets full-size controls. `sep` children (×) only show on the row.
 */
export function InlineFields(props: { children: ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <div className={cx("ui-inline-fields-wrap", props.className)}>
      <div className="ui-inline-fields" role="group" aria-label={props["aria-label"]}>
        {props.children}
      </div>
    </div>
  );
}

/** A mark between two inline fields (the × of W × H); hidden when the fields stack. */
export function InlineSep(props: { children: ReactNode }) {
  return (
    <span className="ui-inline-sep" aria-hidden="true">
      {props.children}
    </span>
  );
}

const cx = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");
