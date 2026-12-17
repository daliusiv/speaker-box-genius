import { useEffect, useRef } from "react";

/** Less than this left to scroll (px) is the end: only the content's bottom padding is out of view. */
const END = 8;

/**
 * Fades the bottom edge of the scrolling element just before it while there is more below, so a
 * window whose content happens to stop at a divider doesn't look finished. Gone at the end.
 *
 * Laid over the scroller, not a mask on it: a mask would also cut the lists that open inside a
 * window (position: fixed). Out of the flow and deaf to taps, so it changes no layout. The colour
 * is the window's own background (`--scroll-fade`, the card's by default). A bar that sticks to the
 * bottom inside the scroller (Share's Copy link on a phone) stays clear: the fade ends above it.
 */
export function ScrollFade() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const fade = ref.current;
    const box = fade?.previousElementSibling;
    if (!fade || !(box instanceof HTMLElement)) return;
    const place = () => {
      const more = box.scrollHeight - box.clientHeight - box.scrollTop > END;
      fade.toggleAttribute("data-more", more);
      const within = fade.offsetParent;
      if (!more || !within) return;
      const a = box.getBoundingClientRect();
      const b = within.getBoundingClientRect();
      const last = box.lastElementChild;
      const bar = last && getComputedStyle(last).position === "sticky" ? last.getBoundingClientRect().height : 0;
      // clientWidth / clientHeight leave out a scrollbar that takes room, so the fade does too.
      fade.style.setProperty("--fade-x", `${a.left + box.clientLeft - b.left - within.clientLeft}px`);
      fade.style.setProperty("--fade-y", `${a.top + box.clientTop + box.clientHeight - bar - b.top - within.clientTop}px`);
      fade.style.setProperty("--fade-w", `${box.clientWidth}px`);
    };
    place();
    box.addEventListener("scroll", place, { passive: true });
    // The box changes with the window; its content with folds, files loaded and rows found.
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    const watch = () => {
      sizes?.disconnect();
      sizes?.observe(box);
      for (const child of box.children) sizes?.observe(child);
    };
    watch();
    const rows = typeof MutationObserver === "undefined" ? null : new MutationObserver(watch);
    rows?.observe(box, { childList: true });
    return () => {
      box.removeEventListener("scroll", place);
      sizes?.disconnect();
      rows?.disconnect();
    };
  }, []);
  return <span ref={ref} className="ui-scroll-fade" aria-hidden="true" />;
}
