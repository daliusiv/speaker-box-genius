import type { CSSProperties, InputHTMLAttributes } from "react";
import { sliderFill } from "./sliderFill.ts";

/**
 * A slider (a range input) for a value dragged more than typed: the drive, a zoom. Pair it with a typed field or a readout.
 * `--fill` is how much of the track is filled (ui.css draws it); an uncontrolled slider updates it as it moves.
 */
export function Slider({ className, onInput, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const min = Number(rest.min ?? 0);
  const max = Number(rest.max ?? 100);
  const value = Number(rest.value ?? rest.defaultValue ?? (min + max) / 2);
  return (
    <input
      {...rest}
      type="range"
      className={["ui-slider", className].filter(Boolean).join(" ")}
      style={{ ...rest.style, "--fill": `${sliderFill(min, max, value)}%` } as CSSProperties}
      onInput={(e) => {
        if (rest.value === undefined) e.currentTarget.style.setProperty("--fill", `${sliderFill(min, max, e.currentTarget.valueAsNumber)}%`);
        onInput?.(e);
      }}
    />
  );
}
