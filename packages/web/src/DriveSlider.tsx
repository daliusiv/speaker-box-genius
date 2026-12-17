import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Slider } from "./ui/index.ts";
import { DRIVE_COMMIT_MS, throttle } from "./throttle.ts";

type Props = Omit<ComponentProps<typeof Slider>, "value" | "onChange"> & {
  /** The slider position from the project. */
  value: number;
  /** A position to put into the project (redraws every chart). */
  onCommit: (position: number) => void;
  /** False while a touch on the track may still be a tap (tapGuard): the move is ignored. */
  allows?: () => boolean;
  /** Where a key press lands, from the position the browser moved to and the one before; a drag isn't changed. */
  keyStep?: (to: number, from: number) => number;
};

/**
 * The drive slider: the thumb follows the pointer at once, the project (and so every chart) follows
 * at most every DRIVE_COMMIT_MS while dragging, and gets the last position when the drag ends.
 * A drag used to redraw every chart on each step of the slider, which made it lag.
 */
export function DriveSlider({ value, onCommit, allows = () => true, keyStep, onPointerDown, onPointerUp, onPointerCancel, onKeyUp, onBlur, ...rest }: Props) {
  const [live, setLive] = useState<number | null>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  const th = useRef(throttle<number>((v) => commit.current(v), DRIVE_COMMIT_MS)).current;
  useEffect(() => () => th.cancel(), [th]);
  // Held down by a pointer: a key released meanwhile doesn't turn the rest of the drag into key steps.
  const pointer = useRef(false);
  const end = () => {
    th.flush();
    setLive(null);
  };
  return (
    <Slider
      {...rest}
      value={live ?? value}
      onChange={(e) => {
        if (!allows()) return;
        const to = e.currentTarget.valueAsNumber;
        const v = keyStep && !pointer.current ? keyStep(to, live ?? value) : to;
        setLive(v);
        th.push(v);
      }}
      onPointerDown={(e) => {
        pointer.current = true;
        onPointerDown?.(e);
      }}
      onPointerUp={(e) => {
        pointer.current = false;
        onPointerUp?.(e);
        end();
      }}
      onPointerCancel={(e) => {
        pointer.current = false;
        onPointerCancel?.(e);
        end();
      }}
      onKeyUp={(e) => {
        onKeyUp?.(e);
        end();
      }}
      onBlur={(e) => {
        pointer.current = false;
        onBlur?.(e);
        end();
      }}
    />
  );
}
