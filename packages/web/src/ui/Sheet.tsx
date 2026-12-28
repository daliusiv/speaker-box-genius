import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { Icon, type IconName } from "../Icon.tsx";
import { Button } from "./Button.tsx";
import { ScrollFade } from "./ScrollFade.tsx";

/**
 * Whole pixels: the browser centres a modal dialog, which can land it on half a pixel (blurry
 * text and borders). While `on`, shift it by the remainder in `--snap-x` / `--snap-y`; the CSS
 * applies the shift on wider screens (ui.css for the kit Sheet, assistant.css for Start a new project).
 */
export function useWholePixels(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const d = ref.current;
    if (!d || !on) return;
    const clear = () => {
      d.style.removeProperty("--snap-x");
      d.style.removeProperty("--snap-y");
    };
    const snap = () => {
      clear();
      const r = d.getBoundingClientRect();
      const dx = Math.round(r.left) - r.left;
      const dy = Math.round(r.top) - r.top;
      if (dx) d.style.setProperty("--snap-x", `${dx}px`);
      if (dy) d.style.setProperty("--snap-y", `${dy}px`);
    };
    snap();
    window.addEventListener("resize", snap);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(snap);
    watch?.observe(d);
    return () => {
      window.removeEventListener("resize", snap);
      watch?.disconnect();
      clear();
    };
  }, [ref, on]);
}

/**
 * A modal native <dialog>: full screen on phones, a centred panel on wider screens. Focus stays
 * inside, Escape closes, focus returns to what opened it. One primary action at most, in `footer`.
 * `bottom`: on phones a sheet that rises from the bottom and only takes the height it needs, so
 * what it changes (a chart) stays in view above it; on wider screens it is the usual dialog.
 */
export function Sheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** A line under the title (what the window is for); it also describes the dialog. */
  subtitle?: string;
  icon?: IconName;
  className?: string;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  bottom?: boolean;
  /** "wide": as wide as the driver database's window (960 px) on wider screens; phones as usual. */
  size?: "wide";
  /** A window in steps whose title changes with the step: screen readers read the new title out. */
  announceTitle?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  useWholePixels(ref, props.open);
  const title = (
    <h2 id={titleId} aria-live={props.announceTitle ? "polite" : undefined}>
      {props.icon && <Icon name={props.icon} />}
      {props.title}
    </h2>
  );
  return (
    <dialog
      ref={ref}
      className={["ui-sheet", props.className].filter(Boolean).join(" ")}
      data-bottom={props.bottom || undefined}
      data-size={props.size}
      aria-labelledby={titleId}
      aria-describedby={props.subtitle ? subId : undefined}
      onClose={(e) => {
        // React passes a nested dialog's close up the component tree (the driver database inside Add a way): only our own counts.
        if (e.target === ref.current) props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose();
      }}
    >
      {props.open && (
        <>
          <header className="ui-sheet-head">
            {props.subtitle ? (
              <div className="ui-sheet-titles">
                {title}
                <p className="ui-sheet-sub" id={subId}>
                  {props.subtitle}
                </p>
              </div>
            ) : (
              title
            )}
            <span className="ui-sheet-actions">
              {props.actions}
              <Button variant="ghost" icon="close" label="Close" onClick={props.onClose} />
            </span>
          </header>
          <div className="ui-sheet-body">{props.children}</div>
          <ScrollFade />
          {props.footer && <footer className="ui-sheet-foot">{props.footer}</footer>}
        </>
      )}
    </dialog>
  );
}
