/**
 * A slider a finger only moves by dragging it: on a phone the drive bar sits between the charts,
 * and a tap on its track while scrolling jumped the drive (a 1 W project saved at 7762.5 W, 30 Nov).
 * With touch, changes count once the finger has moved TAP_SLOP_PX sideways; a tap, or a scroll that
 * starts on the slider, changes nothing. A mouse, a pen and the keyboard work as before.
 */

/** How far (px) a finger moves sideways before the slider follows it. */
export const TAP_SLOP_PX = 8;

export interface TapGuard {
  down(pointerType: string, x: number): void;
  move(x: number): void;
  /** The pointer lifted or the browser took it for a scroll. */
  up(): void;
  /** Whether a change the slider reports now should be applied. */
  allows(): boolean;
}

export function tapGuard(): TapGuard {
  let start: number | null = null;
  let dragging = false;
  return {
    down(pointerType, x) {
      start = pointerType === "touch" ? x : null;
      dragging = false;
    },
    move(x) {
      if (start !== null && Math.abs(x - start) >= TAP_SLOP_PX) dragging = true;
    },
    up() {
      start = null;
      dragging = false;
    },
    allows: () => start === null || dragging,
  };
}
