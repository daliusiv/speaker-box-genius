import { useEffect, type RefObject } from "react";

/**
 * Keeps the sticky desktop side panel inside the window. Its fixed max-height (window − 2rem)
 * only fits once the page has scrolled past the header; before that the panel starts lower, so
 * its last box sat below the window until the main page was scrolled. This sets --panel-max to
 * the room actually left under the panel's top edge.
 */
export function usePanelFit(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let frame = 0;
    const fit = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const top = Math.max(el.getBoundingClientRect().top, 16);
      el.style.setProperty("--panel-max", `${Math.max(240, innerHeight - top - 16)}px`);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => {
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref]);
}

/**
 * The Speaker bar's height as --speaker-bar-h on the page (#899): on desktop the bar sticks to the
 * top of the window, so what sticks under it (the side panel, the drive bar) starts below it. The
 * bar's height changes with the number of ways and the window's width, so it is measured.
 * `hidden`: the bar is not rendered now (under 768 px the bottom bar's switcher shows instead).
 */
export function useSpeakerBarHeight(hidden = false) {
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>("nav.speaker-bar");
    const root = document.documentElement;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const set = () => root.style.setProperty("--speaker-bar-h", `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(bar);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--speaker-bar-h");
    };
    // Measured again when the bar appears (a window widened past 767 px renders it then).
  }, [hidden]);
}
