import { Icon } from "./Icon.tsx";
import type { IconName } from "./iconPaths.ts";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useUnits, type Quantity } from "./units.ts";
import { NUDGE_KEYS, nudgeKey } from "./ui/nudge.ts";
import { Button } from "./ui/Button.tsx";
import { NumberBox } from "./ui/NumberBox.tsx";
import { Tooltip } from "./ui/Tooltip.tsx";
import { FieldRow } from "./ui/FieldRow.tsx";
import { MenuSelect, type MenuOption } from "./ui/MenuSelect.tsx";

export const REPO = "https://github.com/daliusiv/speaker-box-genius";

/** Converted values are rounded for display (4 significant figures); metric ones keep up to 6. */
const tidy = (v: number, converted = false) => String(Number(v.toPrecision(converted ? 4 : 6)));

/**
 * Number input that lets you type freely and only commits valid values (≥ min, default > 0).
 * With `q`, the value is stored in metric and shown in the user's chosen units.
 */
export function Num(props: {
  label: string;
  unit?: string;
  q?: Quantity;
  value: number;
  min?: number;
  /** The largest value it takes: more is set to this when the box is left. */
  max?: number;
  /** What the field is and does: listed in its row's (or card's) ⓘ help sheet. */
  help?: string;
  /** Older name for help. */
  title?: string;
  onChange: (v: number) => void;
  /** Where 0 means "none": the box is left blank with this as its placeholder (e.g. "No limit"), and clearing it sets 0. */
  zeroText?: string;
  /** Where a very large value means "none" (a loss Q): from `at` up the box is blank with `text` as its placeholder, and clearing it sets `at`. */
  none?: { text: string; at: number };
  /** an icon before the label (a part's schematic symbol), with this name as its title. */
  icon?: { name: IconName; title: string };
  /** one line under the field (a conversion or consequence of the value). */
  hint?: ReactNode;
  /** a button beside the field, in the control column (the row's own action). */
  action?: ReactNode;
  /** a control before the box that sets the same value (a slider); the row's control column grows to hold it. */
  lead?: ReactNode;
  /**
   * "done": typing only edits the box; the value is sent on Enter, on leaving the box, or with
   * ↑/↓ (for a value that does work when set, such as a tuning that re-cuts a port).
   * Default: each keystroke that parses is sent.
   */
  commit?: "typing" | "done";
  /** Draw the box as invalid (the value can't be used; the caller says why under the field). */
  invalid?: boolean;
  /** A Checks marker before the label (`IssueMark`): the field has a problem, its text and fixes are in Checks. */
  mark?: ReactNode;
}) {
  const units = useUnits();
  const u = props.q ? units.unit(props.q) : { unit: props.unit ?? "", k: 1 };
  const shown = props.value * u.k;
  const converted = u.k !== 1;
  const blank = (v: number) => (props.zeroText !== undefined && v === 0) || (props.none !== undefined && v >= props.none.at * u.k);
  const [text, setText] = useState(blank(shown) ? "" : tidy(shown, converted));
  useEffect(() => {
    if (blank(shown)) {
      if (text.trim() !== "" && Number(text.replace(",", ".")) !== 0) setText("");
      return;
    }
    // Only rewrite the box when the stored value really moved (not when it's our own rounding).
    const typed = Number(text.replace(",", "."));
    const tol = converted ? 5e-4 * Math.max(1, Math.abs(shown)) : 1e-9 * Math.max(1, Math.abs(shown));
    if (!(Math.abs(typed - shown) <= tol)) setText(tidy(shown, converted));
  }, [shown]);
  const min = (props.min ?? Number.MIN_VALUE) * u.k;
  const max = (props.max ?? Infinity) * u.k;
  /** commit="done": send what's in the box, once per typed value. */
  const sent = useRef<string | null>(null);
  const send = (t: string) => {
    const v = Number(t.replace(",", "."));
    if (t.trim() === "" || !Number.isFinite(v) || v < min || v > max || sent.current === t) return;
    sent.current = t;
    props.onChange(v / u.k);
  };
  /** What's typed can't be used: not a number, or below the least value (a blank box only where blank means something). */
  const unusable = (t: string) => {
    const x = t.trim();
    if (x === "") return props.zeroText === undefined && props.none === undefined;
    const v = Number(x.replace(",", "."));
    return !Number.isFinite(v) || v < min;
  };
  /** Leaving the box: an unusable entry goes back to the value in use, one over the limit is set to the limit. */
  const leave = () => {
    const v = Number(text.trim().replace(",", "."));
    if (text.trim() !== "" && Number.isFinite(v) && v > max) {
      setText(tidy(max, converted));
      if (Math.abs(shown - max) > 1e-9) props.onChange(max / u.k);
      return;
    }
    if (props.commit === "done") send(text);
    if (unusable(text)) setText(blank(shown) ? "" : tidy(shown, converted));
  };
  useEffect(() => {
    sent.current = null;
  }, [shown]);
  const id = useId();
  const input = (
    <NumberBox
      id={id}
      unit={u.unit}
      invalid={props.invalid || unusable(text)}
      value={text}
      placeholder={props.zeroText ?? props.none?.text}
      aria-keyshortcuts={NUDGE_KEYS}
      onKeyDown={(e) => {
        if (e.key === "Enter" && props.commit === "done") {
          send(text);
          return;
        }
        // ↑/↓ nudge the shown number (in display units); a blank "no limit" box stays put.
        const t = text.trim();
        if (t === "" && props.zeroText === undefined) return;
        const cur = t === "" ? 0 : Number(t.replace(",", "."));
        if (!Number.isFinite(cur)) return;
        let n = nudgeKey(e, cur, { min: props.min !== undefined ? min : undefined, max: props.max !== undefined ? max : undefined });
        if (n === null) return;
        e.preventDefault();
        if (props.min === undefined && n <= 0) n = props.zeroText !== undefined ? 0 : cur;
        if (n === cur) return;
        if (n === 0 && props.zeroText !== undefined) {
          setText("");
          props.onChange(0);
          return;
        }
        setText(tidy(n, converted));
        props.onChange(n / u.k);
      }}
      onBlur={leave}
      onChange={(e) => {
        const t = e.currentTarget.value;
        setText(t);
        if (props.commit === "done") return;
        const v = Number(t.replace(",", "."));
        if (t.trim() === "" && props.zeroText !== undefined) props.onChange(0);
        else if (t.trim() === "" && props.none !== undefined) props.onChange(props.none.at);
        else if (t.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) props.onChange(v / u.k);
      }}
    />
  );
  return (
      <div
        className="ui-field"
        data-wide={props.action ? true : undefined}
        data-lead={props.lead ? true : undefined}
        data-help={props.help ?? props.title}
        data-help-title={props.help ?? props.title ? props.label : undefined}
      >
        {props.mark ? (
          <span className="ui-field-label-marked">
            {props.mark}
            <label className="ui-field-label" htmlFor={id}>
              {props.label}
            </label>
          </span>
        ) : (
          <label className="ui-field-label" htmlFor={id} title={props.icon?.title}>
            {props.icon ? (
              <span className="ui-field-label-icon">
                <Icon name={props.icon.name} />
                {props.label}
              </span>
            ) : (
              props.label
            )}
          </label>
        )}
        {props.action || props.lead ? (
          <span className="ui-field-ctl">
            {props.lead}
            {input}
            {props.action}
          </span>
        ) : (
          input
        )}
        {props.hint && <p className="ui-field-hint">{props.hint}</p>}
      </div>
  );
}

/** A read-only value laid out like a Num field. Give `num` + `q` to convert units. */
export function Fixed(props: {
  label: string;
  unit?: string;
  value?: string;
  num?: number;
  q?: Quantity;
  title?: string;
  help?: string;
  /** a button after the value (the row's own action). */
  action?: ReactNode;
  /** a quieter aside after the value, e.g. "(Qts 0.37, +53 %)". */
  note?: string;
}) {
  const units = useUnits();
  const u = props.q ? units.unit(props.q) : null;
  const text = props.num !== undefined && u ? (props.num * u.k).toFixed(u.digits) : (props.value ?? "–");
  const unit = u ? u.unit : (props.unit ?? "");
  return (
      <div className="ui-field ui-readout" data-wide data-help={props.help ?? props.title} data-help-title={props.help ?? props.title ? props.label : undefined}>
        <span className="ui-field-label">{props.label}</span>
        {props.action ? (
          <span className="ui-field-ctl">
            <output>
              {text}
              {unit && text !== "–" ? ` ${unit}` : ""}
              {props.note && <span className="ui-readout-note"> {props.note}</span>}
            </output>
            {props.action}
          </span>
        ) : (
          <output>
            {text}
            {unit && text !== "–" ? ` ${unit}` : ""}
            {props.note && <span className="ui-readout-note"> {props.note}</span>}
          </output>
        )}
      </div>
  );
}

/** True on phones and narrow tablets (the layout with the bottom tab bar); follows rotation and resizing. */
/**
 * One of a set of choices as a row: the label, then a `MenuSelect` (names, tags, lines, the current
 * one ticked) in place of option cards (#1345 item 51). Its help lists every option's line, as the
 * option cards' did.
 */
export function Choose<T extends string | number>(props: { label: string; help?: string; helpOptions?: boolean; placeholder?: string; value: T; options: readonly MenuOption<T>[]; onChange: (v: T) => void }) {
  return (
    <FieldRow label={props.label}>
      {(id) => <MenuSelect<T> id={id} label={props.label} help={props.help} helpOptions={props.helpOptions} placeholder={props.placeholder} value={props.value} options={props.options} onChange={props.onChange} />}
    </FieldRow>
  );
}

export function useNarrow(q = "(max-width: 767.98px)"): boolean {
  const [narrow, setNarrow] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q).matches : false));
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return narrow;
}

/**
 * The drive as a typed value beside its slider (the slider is hard to set precisely). Enter or
 * leaving the box applies it, within min..max; Escape puts the current value back.
 */
export function DriveValue(props: { value: number; unit: string; min: number; max: number; onChange: (v: number) => void; /** The unit switches W ↔ V (#1345 items 10, 13). */ unitAction?: { label: string; title: string; onClick: () => void } }) {
  const [text, setText] = useState<string | null>(null);
  const done = (apply: boolean) => {
    if (apply && text !== null) {
      // Units typed after the number ("100 W") are dropped; a minus sign is kept, so −3 is refused, not 3.
      const v = Number(text.replace(",", ".").replace(/[^\d.-]/g, ""));
      if (Number.isFinite(v) && v > 0) props.onChange(Math.min(props.max, Math.max(props.min, v)));
    }
    setText(null);
  };
  return (
    <span className="drive-value">
      <NumberBox
        unit={props.unit}
        unitAction={props.unitAction}
        aria-label={`Drive (${props.unit})`}
        title="Type an exact value"
        value={text ?? String(props.value)}
        onChange={(e) => setText(e.currentTarget.value)}
        onBlur={() => done(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") done(true);
          if (e.key === "Escape") done(false);
        }}
      />
    </span>
  );
}

/**
 * An (i) button beside a title that opens a small popover with the chart's notes and caveats,
 * in place of help text under the chart. Closes on Escape, a click outside or a second tap.
 */
export function InfoPopover(props: { label: string; children: ReactNode }) {
  return (
    <Tooltip label={props.label} align="start">
      {props.children}
    </Tooltip>
  );
}

/**
 * Something the page is waiting for: what it's doing, n / N, a bar and a stop button (keeps what it
 * found so far, where it can). Without a total (a single search, a file loading) the bar just moves.
 */
export function JobProgress(props: { label: string; done: number; total: number; /** After the total ("4 / 10 s"). */ unit?: string; onStop?: () => void; stopTitle?: string; /** Stop written out beside its icon (the design assistant, #1257 T-054). */ stopText?: boolean; children?: ReactNode }) {
  return (
    <div className="finder-progress" role="status">
      <div className="finder-progress-text">
        <span>{props.label}…</span>
        {props.total > 0 && (
          <span className="muted">
            {props.done} / {props.total}
            {props.unit && ` ${props.unit}`}
          </span>
        )}
      </div>
      {props.total > 0 ? <progress value={props.done} max={props.total} aria-label={props.label} /> : <progress aria-label={props.label} />}
      {props.children}
      {props.onStop && (
        props.stopText ? (
          <Button variant="ghost" size="sm" icon="close" title={props.stopTitle ?? "Stop (keeps the results so far)"} onClick={props.onStop}>
            Stop
          </Button>
        ) : (
          <Button variant="ghost" size="sm" icon="close" label="Stop" title={props.stopTitle ?? "Stop (keeps the results so far)"} onClick={props.onStop} />
        )
      )}
    </div>
  );
}
