import { boxSuits } from "./boxType.ts";
import { useEffect, useState } from "react";
import { Sparkle } from "./Logo.tsx";
import {
  fixConflict,
  readDatasheet,
  type Air,
  parseQuantity,
  TS_PARAMS,
  type Quantity,
  type SolveResult,
  type TsParam,
  type TsValues,
} from "@sbg/engine";
import { DATASHEET_TOLERANCE, splitConflicts } from "./datasheetCheck.ts";
import { NUDGE_KEYS, nudgeKey } from "./ui/nudge.ts";
import { ActionRow, Button, CompactField, Disclosure, Hint, Notice, TextArea, ValueRow, HelpText } from "./ui/index.ts";

const QUANTITY: Record<TsParam, Quantity> = {
  fs: "plain",
  qms: "plain",
  qes: "plain",
  qts: "plain",
  vas_l: "volume",
  re: "plain",
  sd_cm2: "area",
  mms_g: "mass",
  mmd_g: "mass",
  cms_mm_per_n: "compliance",
  bl: "plain",
  rms: "plain",
};

/** What each T/S parameter is, for the help strip. */
const TS_HELP: Record<TsParam, string> = {
  fs: "Free-air resonance: the frequency the cone bounces at on its own, out of a box. Lower usually means deeper bass is possible.",
  qts: "Total Q: how damped that resonance is (Qms and Qes together). Below ~0.4 suits ported boxes, 0.4–0.7 sealed, higher needs a big box or open baffle.",
  qms: "Mechanical Q: the damping from the suspension's own losses. Usually 2–10.",
  qes: "Electrical Q: the damping from the motor (magnet and coil). Usually much lower than Qms, so it sets most of Qts.",
  vas_l: "Equivalent compliance volume: the air volume as springy as the suspension. Bigger Vas usually needs a bigger box.",
  re: "DC resistance of the voice coil (measure it with a meter). Lower than the nominal impedance.",
  sd_cm2: "Effective cone area (including about a third of the surround). More area moves more air for the same excursion.",
  mms_g: "Moving mass: cone, coil and the air load moving with them (both sides). Type Mms or Mmd: the other follows from Sd.",
  mmd_g: "Moving mass without the air load on the cone (Hornresp's Mmd; some datasheets give this one). Type Mms or Mmd: the other follows from Sd.",
  cms_mm_per_n: "Suspension compliance: how far the cone moves per newton of force. The springier, the higher.",
  bl: "Motor strength: force per amp of coil current (tesla-metres). Higher Bl means more control and efficiency.",
  rms: "Mechanical resistance: the suspension's losses, in kg/s (the same unit as N·s/m or mechanical ohms). Goes with Qms.",
};

const ORDER: TsParam[] = ["fs", "qts", "qms", "qes", "vas_l", "re", "sd_cm2", "mms_g", "mmd_g", "cms_mm_per_n", "bl", "rms"];
/** The fields in two groups, two to a row: what datasheets lead with, then the motor and moving parts. */
const GROUPS: { title: string; params: TsParam[] }[] = [
  { title: "Small signal", params: ["fs", "qts", "qms", "qes", "vas_l", "sd_cm2"] },
  { title: "Motor and moving parts", params: ["re", "bl", "mms_g", "mmd_g", "cms_mm_per_n", "rms"] },
];

function fmt(v: number): string {
  if (v >= 1000) return v.toFixed(0);
  if (v >= 100) return v.toFixed(1);
  if (v >= 10) return v.toFixed(2);
  return Number(v.toPrecision(3)).toString();
}

/** A calculated Vas under 0.1 L (a tweeter's) in as many digits as the cell holds: "0.008", not a cut "0.00788". */
export const fmtVas = (v: number) => (v < 0.1 ? String(Number(v.toFixed(3)) || Number(v.toPrecision(1))) : fmt(v));

export interface Extras {
  le_mh?: number;
  xmax_mm?: number;
  pe_w?: number;
}

/**
 * T/S parameter editor. Typed values are "entered" (bold, never changed by the
 * app). Everything else is derived and shown greyed out as a placeholder.
 */
export function TsEditor(props: {
  entered: TsValues;
  solved: SolveResult;
  onChange: (ts: TsValues) => void;
  onPaste: (ts: TsValues, extras: Extras) => void;
  /** The datasheet paste box is opened from the driver card's menu. */
  pasting: boolean;
  onPastingChange: (open: boolean) => void;
  /** The values as published in the database, while they're untouched (milder checks). */
  published?: TsValues;
  /** The air the solver used (for the Vas relation when working out a fix). */
  air?: Air;
}) {
  const { pasting, onPastingChange: setPasting } = props;
  const [pasteText, setPasteText] = useState("");
  const [pasteMsg, setPasteMsg] = useState("");
  const { solved } = props;
  const { warn, rounding, worst } = splitConflicts(props.entered, props.published, solved.conflicts);
  const fromDatasheet = rounding.length > 0 || warn.length !== solved.conflicts.length;

  const setParam = (p: TsParam, v: number | undefined) => {
    const next = { ...props.entered };
    if (v === undefined) delete next[p];
    else next[p] = v;
    props.onChange(next);
  };

  const applyPaste = () => {
    const { values: parsed, unread } = readDatasheet(pasteText);
    const ts: TsValues = {};
    for (const p of ORDER) if (parsed[p] !== undefined) ts[p] = parsed[p];
    // A Vas converted from ft³ or in³ comes out with long decimals ("59.465 L"): 4 figures, as a datasheet gives it (T-023).
    if (ts.vas_l !== undefined) ts.vas_l = Number(ts.vas_l.toPrecision(4));
    const n = Object.keys(ts).length;
    // A number whose unit couldn't be read is left out (never taken as litres, cm², g…): say which.
    const skipped = unread.length > 0 ? ` Couldn't read the unit in: ${unread.map((u) => `“${u.text}”`).join(", ")}. Enter ${unread.length > 1 ? "those" : "that one"} by hand.` : "";
    if (n === 0) {
      setPasteMsg(`No parameters recognised. Try one parameter per line, like “Fs 25.6 Hz”.${skipped}`);
      return;
    }
    props.onPaste(ts, { le_mh: parsed.le_mh, xmax_mm: parsed.xmax_mm, pe_w: parsed.pe_w });
    setPasteText("");
    if (skipped) {
      setPasteMsg(`Read ${n} parameters.${skipped}`);
      return;
    }
    setPasteMsg("");
    setPasting(false);
  };

  return (
    <div className="ts-editor">
      {GROUPS.map((g) => (
        <section key={g.title} className="ts-group" aria-label={g.title}>
          <h3 className="ts-group-title">{g.title}</h3>
          <div className="ts-grid">
            {g.params.map((p) => (
              <TsField
                key={p}
                param={p}
                entered={props.entered[p]}
                derived={solved.source[p] === "derived" ? solved.values[p] : undefined}
                conflict={warn.some((c) => c.param === p)}
                onChange={(v) => setParam(p, v)}
              />
            ))}
          </div>
        </section>
      ))}

      {solved.missing.length > 0 && (
        <Notice tone="warn">
          Still needed to simulate: {solved.missing.map((p) => TS_PARAMS[p].label).join(", ")} (or enough other
          parameters to work them out).
        </Notice>
      )}
      {warn.length > 0 && (
        <Notice tone="warn">
          <p>
            {fromDatasheet ? (
              <>
                <b>The manufacturer's values disagree by more than {Math.round(DATASHEET_TOLERANCE * 100)}%.</b> Check
                them against the datasheet. The simulation uses Fs, Qms, Qes, Vas, Re and Sd.
              </>
            ) : (
              <>
                <b>These values disagree.</b> Datasheets often differ by a few percent. The simulation uses Fs, Qms,
                Qes, Vas, Re and Sd.
              </>
            )}
          </p>
          <ul>
            {warn.map((c) => {
              const fix = fixConflict(props.entered, c, 0.03, props.air);
              return (
                <li key={c.relation + c.param}>
                  {fromDatasheet ? c.message.replace("you entered", "published") : c.message}{" "}
                  <Button variant="ghost" size="sm" onClick={() => props.onChange(fix.entered)}>
                    <Sparkle />
                    {fix.kind === "clear" ? "Use calculated" : `Use ${fix.entered[c.param]}`}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Notice>
      )}
      {rounding.length > 0 && warn.length === 0 && (
        <Disclosure title="Published values differ a little" value={`up to ${(worst * 100).toFixed(1)}%`}>
          <Hint>Normal for datasheets: they round their figures. The simulation uses Fs, Qms, Qes, Vas, Re and Sd.</Hint>
          <ul className="datasheet-note">
            {rounding.map((c) => (
              <li key={c.relation + c.param}>{c.message.replace("you entered", "published")}</li>
            ))}
          </ul>
        </Disclosure>
      )}

      {pasting && (
        <div className="paste">
          <TextArea
            rows={7}
            autoFocus
            aria-label="Datasheet text"
            value={pasteText}
            onChange={(e) => setPasteText(e.currentTarget.value)}
            placeholder={"Paste the spec table from a datasheet or shop page, e.g.\nFs 25.6 Hz\nVas 1.9 ft³\nSd 356.3 cm²\nXmax 12.3 mm"}
          />
          <ActionRow>
            <Button size="sm" onClick={applyPaste}>
              Use these values
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPasting(false)}>
              Cancel
            </Button>
          </ActionRow>
          {pasteMsg && <Notice tone="warn">{pasteMsg}</Notice>}
        </div>
      )}
      {(() => {
        // Which box the driver suits by the usual rules of thumb (EBP and Qts), before simulating.
        const v = solved.values;
        const b = v.fs && v.qes && v.qms ? boxSuits(v.fs, v.qes, v.qms, v.qts) : null;
        return b ? (
          <>
            <ValueRow label="Box fit" remark>
              EBP {b.ebp.toFixed(0)} · {b.text}
            </ValueRow>
            <HelpText label="Box fit" text="" link={{ href: "/guides/sealed-vs-ported/", text: "Sealed, ported or PR?" }} />
          </>
        ) : null;
      })()}
      <HelpText text="Type any values from the datasheet in any order; the rest are calculated (dashed boxes). Units like “1.9 ft³” convert; Mmd works in place of Mms." />
    </div>
  );
}

function TsField(props: {
  param: TsParam;
  entered: number | undefined;
  derived: number | undefined;
  conflict: boolean;
  onChange: (v: number | undefined) => void;
}) {
  const meta = TS_PARAMS[props.param];
  const [text, setText] = useState(props.entered !== undefined ? String(props.entered) : "");
  const [bad, setBad] = useState(false);

  // Follow external changes (loading a driver, paste, clear).
  useEffect(() => {
    const current = text.trim() === "" ? undefined : parseQuantity(text, QUANTITY[props.param]);
    if (current !== props.entered) {
      setText(props.entered !== undefined ? String(props.entered) : "");
      setBad(false);
    }
  }, [props.entered]);

  return (
    <CompactField
      label={meta.label}
      value={text}
      placeholder={props.derived !== undefined ? (props.param === "vas_l" ? fmtVas : fmt)(props.derived) : "–"}
      unit={meta.unit}
      state={props.entered !== undefined ? "typed" : "calculated"}
      problem={props.conflict || bad}
      help={`${TS_HELP[props.param]} Type any values from the datasheet in any order; the rest are calculated (dashed).`}
      keyShortcuts={props.entered !== undefined ? NUDGE_KEYS : undefined}
      onKeyDown={(e) => {
        // ↑/↓ nudge a typed value (it stays typed, the grey ones recalculate); calculated cells ignore it.
        if (props.entered === undefined || bad) return;
        const n = nudgeKey(e, props.entered);
        if (n === null) return;
        e.preventDefault();
        if (n > 0 && n !== props.entered) {
          setText(String(n));
          props.onChange(n);
        }
      }}
      onChange={(t) => {
        setText(t);
        if (t.trim() === "") {
          setBad(false);
          props.onChange(undefined);
          return;
        }
        const v = parseQuantity(t, QUANTITY[props.param]);
        const ok = v !== null && v > 0;
        setBad(!ok);
        if (ok) props.onChange(v);
      }}
      onClear={props.entered !== undefined ? () => props.onChange(undefined) : undefined}
    />
  );
}
