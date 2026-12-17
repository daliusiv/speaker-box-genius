import { useRef } from "react";
import { DriveSlider } from "./DriveSlider.tsx";
import { tapGuard } from "./tapGuard.ts";
import { fromPos, SLIDER_STEPS, toPos } from "./chartEdit.ts";

/**
 * The slider beside a value on the chart editor's panel (#1548): the same value as the handle on
 * the chart and the box after it. A drag is one undo step (`start` on its first change); a finger
 * moves it only once it slides sideways (tapGuard), so a scroll that starts on it changes nothing.
 */
export function EditSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  /** A log scale (frequencies). */
  log?: boolean;
  /** What the value reads as, for screen readers ("30.0 Hz"). */
  text: string;
  onChange: (v: number, start: boolean) => void;
}) {
  const guard = useRef(tapGuard()).current;
  const fresh = useRef(true);
  const log = props.log ?? false;
  return (
    <DriveSlider
      aria-label={props.label}
      aria-valuetext={props.text}
      min={0}
      max={SLIDER_STEPS}
      step={1}
      value={toPos(props.value, props.min, props.max, log)}
      allows={guard.allows}
      onPointerDown={(e) => {
        guard.down(e.pointerType, e.clientX);
        fresh.current = true;
      }}
      onPointerMove={(e) => guard.move(e.clientX)}
      onPointerUp={() => guard.up()}
      onPointerCancel={() => guard.up()}
      onKeyDown={() => {
        fresh.current = true;
      }}
      onCommit={(p) => {
        let v = fromPos(p, props.min, props.max, log);
        // A step smaller than the value's own (0.1 Hz below 100 Hz, 1 Hz above, 0.1 dB) would round
        // back to where it was: an arrow key moves it by one of those instead.
        const unit = log && props.value >= 100 ? 1 : 0.1;
        const here = toPos(props.value, props.min, props.max, log);
        if (p !== here && Math.abs(v - props.value) < unit) v = props.value + Math.sign(p - here) * unit;
        props.onChange(Math.min(props.max, Math.max(props.min, v)), fresh.current);
        fresh.current = false;
      }}
    />
  );
}
