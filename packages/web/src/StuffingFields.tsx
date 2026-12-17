import { useEffect, useRef, useState } from "react";
import { IssueLine, useBoxIssueId } from "./Checks.tsx";
import { Sparkle } from "./Logo.tsx";
import { ventedFb, type Air, type TsValues } from "@sbg/engine";
import { Choose, Fixed, JobProgress, Num } from "./components.tsx";
import { readMeasured } from "./Measured.tsx";
import { startSearch } from "./search.ts";
import { type DriverTolerance, type StuffingFit } from "./stuffingFit.ts";
import { isUntouched } from "./datasheetCheck.ts";
import { prTuning } from "./presets.ts";
import { portOf } from "./sim.ts";
import { MAX_MEASURED, type AppState, type DesignState, type MeasuredCurve } from "./state.ts";
import {
  BEST_MAX_GL,
  fillGrams,
  roundGrams,
  stuffingEffect,
  suggestedGl,
  type StuffableKind,
  type Stuffing,
  type StuffingMode,
} from "./stuffing.ts";
import { useUnits } from "./units.ts";
import { Button, Disclosure, FileButton, Hint, Notice, HelpText, Stack, Subheading } from "./ui/index.ts";

const GUIDE = "/guides/box-stuffing/";

/** What fitting to a measurement needs from the app: the whole state, and a way to add a sweep and show it. */
export interface StuffingFitContext {
  state: AppState;
  onMeasured: (m: MeasuredCurve[]) => void;
  onShowImpedance: () => void;
  /** Undo the last change (the app's undo). */
  onUndo: () => void;
  /** The driver's values as published in the database, while it's that driver: untouched values get datasheet tolerances. */
  published?: TsValues;
}

const TOL_NAMES: [keyof DriverTolerance, string][] = [
  ["vas", "Vas"],
  ["fs", "Fs"],
  ["qes", "Qes"],
  ["qms", "Qms"],
];

/** "Likely 43.0–55.4 L and Qa 12–27, allowing for …": how far to trust the fit. */
function FitRange(props: { fit: StuffingFit }) {
  const { unit } = useUnits();
  const f = props.fit;
  const u = unit("vol");
  const vol = (x: number) => (x * u.k).toFixed(u.digits);
  const tols = TOL_NAMES.map(([k, n]) => `${n} ±${Math.round(f.tolerance[k] * 100)}\u00a0%`).join(", ");
  const from = f.spread_by === "fit" ? "the fit itself" : (TOL_NAMES.find(([k]) => k === f.spread_by)?.[1] ?? f.spread_by);
  return (
    <Hint className="fit-range">
      Likely{" "}
      <b>
        {vol(f.acting_range_l[0])}–{vol(f.acting_range_l[1])} {u.unit}
      </b>{" "}
      and Qa{" "}
      <b>
        {f.qa_range[0]}–{f.qa_range[1]}
      </b>
      , allowing for {f.source === "datasheet" ? `datasheet values: production drivers vary by ${tols}` : `your driver values being off by ${tols}`}. Most of the spread is from{" "}
      {from}.
    </Hint>
  );
}

const MODES: { value: StuffingMode; label: string }[] = [
  { value: "none", label: "None" },
  { value: "lined", label: "Lined walls" },
  { value: "fill", label: "Filled with fibre" },
  { value: "custom", label: "Custom (measured)" },
];

/**
 * A design's stuffing: none, lined walls, a fibre fill by weight, or the user's own volume
 * gain and Qa. Shows what it does (the volume it acts as, its Qa, the tuning shift for a
 * vented or PR box) and how much fibre to weigh out.
 */
export function StuffingFields(props: {
  design: DesignState & { kind: StuffableKind };
  /** Net volume as built (the calculator's when linked). */
  built_l: number;
  air: Air;
  /** Port end correction in use. */
  ec?: number;
  fit?: StuffingFitContext;
  onChange: (d: DesignState) => void;
}) {
  const d = props.design;
  const boxIssue = useBoxIssueId();
  const st: Stuffing = d.stuffing ?? { mode: "none", gL: suggestedGl(d.kind, props.built_l), gain_pct: 20, qa: 30 };
  const set = (patch: Partial<Stuffing>) => props.onChange({ ...d, stuffing: { ...st, ...patch } } as DesignState);
  const setMode = (mode: StuffingMode) => {
    if (mode === "none") {
      const { stuffing: _drop, ...rest } = d;
      return props.onChange(rest as DesignState);
    }
    // Custom starts from what the current choice does, so switching to it changes nothing yet.
    const now = stuffingEffect(st, d.kind);
    set(mode === "custom" ? { mode, gain_pct: now.gain_pct, qa: now.qa ?? st.qa } : { mode });
  };
  const e = stuffingEffect(st, d.kind);
  const acting = props.built_l * (1 + e.gain_pct / 100);
  const grams = fillGrams(st, props.built_l);
  const ported = d.kind !== "sealed";

  // Tuning with and without the stuffing, for boxes that have one.
  let fbEmpty: number | null = null;
  let fbStuffed: number | null = null;
  try {
    if (d.kind === "vented") {
      fbEmpty = ventedFb(props.built_l, portOf(d), d.count, props.ec, props.air);
      fbStuffed = ventedFb(acting, portOf(d), d.count, props.ec, props.air);
    } else if (d.kind === "pr") {
      fbEmpty = prTuning(d, props.built_l, props.air).fb;
      fbStuffed = prTuning(d, acting, props.air).fb;
    }
  } catch {
    fbEmpty = fbStuffed = null;
  }
  const shift = fbEmpty !== null && fbStuffed !== null && Number.isFinite(fbEmpty) && Number.isFinite(fbStuffed) ? fbEmpty - fbStuffed : 0;

  return (
    <div className="stuffing">
      <div>
        <Choose
          help="Fibre fill or lining in the box. A filled box acts bigger and adds absorption loss (a lower Qa); this design's Qa replaces the one in Settings."
          helpOptions={false}
          label="Stuffing"
          value={st.mode === "none" || !d.stuffing ? "none" : st.mode}
          options={MODES}
          onChange={setMode}
        />
        {d.stuffing && st.mode === "fill" && (
          <>
            <Num
              help={`Polyester fibre per litre of net volume (1 lb/ft³ = 16 g/L). Sealed: 16–24 g/L up to about 85 L, 8–16 g/L in bigger boxes. Past about ${BEST_MAX_GL} g/L the gain falls again.`}
              label="Amount"
              q="density"
              value={st.gL}
              min={0}
              onChange={(gL) => set({ gL })}
            />
            <Fixed label="Weigh out" num={grams === null ? undefined : roundGrams(grams)} q="mass" help="Fibre for this box's net volume: weigh it, then fluff it in loosely." />
          </>
        )}
        {d.stuffing && st.mode === "custom" && (
          <>
            <Num help="How much bigger the box acts than its net volume, as you measured it (negative if overstuffed). Physics caps it at +40%." label="Acts bigger" unit="%" value={st.gain_pct} onChange={(gain_pct) => set({ gain_pct: Math.min(40, Math.max(-50, gain_pct)) })} />
            <Num help="Absorption loss as a Q at the tuning: lower means more loss. Fit it to a measured impedance peak." label="Qa" value={st.qa} min={1} onChange={(qa) => set({ qa })} />
          </>
        )}
        {d.stuffing && st.mode !== "custom" && <Fixed label="Qa" value={String(e.qa ?? "–")} help="Absorption loss this stuffing gives, as a Q at the tuning (Settings' Qa is used without stuffing)." />}
        {d.stuffing && e.gain_pct !== 0 && <Fixed label="Acts as" num={acting} q="vol" help="The volume the simulation uses: the net volume made bigger (or smaller) by the stuffing." />}
      </div>
      {d.stuffing && (
        <>
          <IssueLine id={boxIssue("stuffing_pack", d.id)} />
          <IssueLine id={boxIssue("stuffing_tuning", d.id)} />
          {ported && st.mode === "fill" && shift > 0.05 && <Hint>Here: {fbEmpty!.toFixed(1)} → {fbStuffed!.toFixed(1)} Hz.</Hint>}
          {ported && st.mode !== "fill" && shift > 0.05 && (
            <Hint>
              Tuning with the stuffing: {fbStuffed!.toFixed(1)} Hz ({fbEmpty!.toFixed(1)} Hz empty).
            </Hint>
          )}
          <Hint>
            {st.mode === "lined"
              ? `Line the walls with 1–2.5 cm of fibre or mineral wool${ported ? ", keeping the " + (d.kind === "pr" ? "passive radiators" : "port and its air path") + " clear" : ""}. `
              : st.mode === "fill"
                ? "Weigh it, then pull it apart into loose tufts: fluffed, not packed. "
                : ""}
            {st.mode === "custom"
              ? "Your own values, e.g. from a measured impedance peak. "
              : "Typical values from published measurements: real stuffing varies, so measure your box to be sure. "}
            <a href={GUIDE} target="_blank" rel="noopener">
              Box stuffing guide
            </a>
          </Hint>
        </>
      )}
      {props.fit && <FitFromMeasurement design={d} ctx={props.fit} onUse={(f) => props.onChange({ ...d, stuffing: { ...st, mode: "custom", gain_pct: f.gain_pct, qa: f.qa } } as DesignState)} />}
    </div>
  );
}

/**
 * "Fit to a measured impedance sweep": pick (or load) a .zma of the finished box, find the
 * volume it acts as and its Qa, and offer them as Custom stuffing.
 */
function FitFromMeasurement(props: { design: DesignState & { kind: StuffableKind }; ctx: StuffingFitContext; onUse: (f: StuffingFit) => void }) {
  const { fmt } = useUnits();
  const { state, onMeasured } = props.ctx;
  const sweeps = state.measured.filter((m) => m.kind === "impedance");
  const [pick, setPick] = useState("");
  const chosen = sweeps.find((m) => m.id === pick) ?? sweeps[0];
  const [result, setResult] = useState<{ key: string; fit: StuffingFit | string } | null>(null);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const stopFit = useRef<(() => void) | null>(null);
  useEffect(() => () => stopFit.current?.(), []);
  // A result belongs to one sweep and one version of the design and driver: drop it when they change.
  const key = JSON.stringify([chosen?.id, props.design, state.ts, state.drivers, state.wiring, state.isobaric, state.dvc, state.settings.losses, state.settings.air]);
  const shown = result?.key === key ? result.fit : null;

  const run = (m: MeasuredCurve | undefined, s: AppState) => {
    if (!m) return;
    setMsg("");
    setDone("");
    setBusy(true);
    const source = isUntouched(s.ts, props.ctx.published) ? "datasheet" : "yours";
    // The fit takes a moment (it refits for each driver tolerance): in the worker, with a bar meanwhile.
    const resultKey = JSON.stringify([m.id, props.design, s.ts, s.drivers, s.wiring, s.isobaric, s.dvc, s.settings.losses, s.settings.air]);
    stopFit.current?.();
    stopFit.current = startSearch(
      { kind: "stuffingFit", state: s, design: props.design, measured: { f: m.f, v: m.v }, source },
      {
        step: (st) => st.kind === "stuffingFit" && setResult({ key: resultKey, fit: st.fit }),
        done: () => {
          stopFit.current = null;
          setBusy(false);
        },
        error: (message) => {
          stopFit.current = null;
          setBusy(false);
          setMsg(`The fit couldn't run: ${message}`);
        },
      },
    );
  };
  const cancelFit = () => {
    stopFit.current?.();
    stopFit.current = null;
    setBusy(false);
  };

  const use = (f: StuffingFit) => {
    props.onUse(f);
    setDone(`Stuffing set to Custom: ${f.gain_pct >= 0 ? "+" : ""}${f.gain_pct}%, Qa ${f.qa}. The impedance chart shows the simulation over your sweep.`);
    props.ctx.onShowImpedance();
  };

  const load = async (file: File) => {
    try {
      const m = await readMeasured(file, "impedance", state.measured);
      onMeasured([...state.measured, m]);
      setPick(m.id);
      run(m, { ...state, measured: [...state.measured, m] });
    } catch (e) {
      setMsg(`${file.name}: ${(e as Error).message}.`);
    }
  };

  return (
    <Disclosure title="Fit to a measured impedance sweep">
      <HelpText text="Measure the finished box's impedance with its stuffing in (DATS, REW, ARTA…): the fit finds the volume the box acts as and its Qa, so the simulation matches your box. It's only as good as the driver's own T/S parameters, so measure those first." />
      <Stack gap="2" className="fit-stack">
        <Hint>Measure the finished box's impedance with the stuffing in (DATS, REW, ARTA…): the fit finds the volume the box acts as and its Qa.</Hint>
        {sweeps.length > 0 && (
          <Choose
            label="Sweep"
            helpOptions={false}
            value={chosen?.id ?? ""}
            options={sweeps.map((m) => ({ value: m.id, label: m.name }))}
            onChange={(id) => setPick(id)}
          />
        )}
        {(sweeps.length > 0 || state.measured.length < MAX_MEASURED) && (
          <div className="fit-tools" data-cols={sweeps.length > 0 ? 3 : undefined}>
            {sweeps.length > 0 && (
              <Button variant="secondary" disabled={busy} aria-busy={busy} onClick={() => run(chosen, state)}>
                <Sparkle />
                Fit
              </Button>
            )}
            {/* At the limit of loaded curves, the load button goes: remove one first. */}
            {state.measured.length < MAX_MEASURED && (
              <FileButton variant="secondary" icon="upload" accept=".zma,.txt,.csv,.dat" onFile={(f) => void load(f)}>
                {sweeps.length > 0 ? "Load .zma" : "Load a sweep (.zma)"}
              </FileButton>
            )}
            {chosen && (
              <Button
                variant="ghost"
                icon="close"
                label={`Remove ${chosen.name}`}
                title="Remove this sweep (from the charts too)"
                onClick={() => {
                  onMeasured(state.measured.filter((m) => m.id !== chosen.id));
                  setPick("");
                  setResult(null);
                  setDone("");
                }}
              />
            )}
          </div>
        )}
        {busy && <JobProgress label="Fitting the stuffing to your sweep" done={0} total={0} onStop={cancelFit} stopTitle="Stop" />}
        {msg && <Notice tone="warn">{msg}</Notice>}
        {done && !shown && (
          <Hint>
            {done}{" "}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                props.ctx.onUndo();
                setDone("");
              }}
            >
              Undo
            </Button>
          </Hint>
        )}
        {typeof shown === "string" && <Notice tone="warn">{shown}</Notice>}
        {shown && typeof shown === "object" && (
          <>
            <Subheading
              level={4}
              divider
              tight
              action={
                shown.usable ? (
                  <Button size="sm" variant="secondary" onClick={() => use(shown)}>
                    Use these values
                  </Button>
                ) : undefined
              }
            >
              Fitted values
            </Subheading>
            <div>
              <Fixed label="Acts as" num={shown.acting_l} q="vol" help="The volume the box behaves as, from the measurement." />
              <Fixed label="Bigger by" unit="%" value={`${shown.gain_pct >= 0 ? "+" : ""}${shown.gain_pct}`} help="How much bigger than its net volume the box acts (negative: smaller)." />
              <Fixed label="Qa" value={String(shown.qa)} help="Absorption loss that matches the measured peaks." />
              <Fixed label="Match" unit="%" value={`±${shown.error_pct}`} help={`RMS difference between the fitted simulation and the measurement, ${Math.round(shown.band[0])}–${Math.round(shown.band[1])} Hz.`} />
            </div>
            <FitRange fit={shown} />
            {shown.ambiguous && (
              <Notice tone="warn">
                Several box sizes fit about as well. Measure this driver in free air (Driver → Edit T/S → Fill from → Measure from an impedance sweep), then fit again.
              </Notice>
            )}
            {shown.warnings.map((w) => (
              <Notice key={w} tone="warn">
                {w}
              </Notice>
            ))}
            <Hint>
              Net volume {fmt(shown.built_l, "vol")}, compared {Math.round(shown.band[0])}–{Math.round(shown.band[1])} Hz.
            </Hint>
            {!shown.usable && (
              <Notice tone="warn">
                Stuffing doesn't explain this measurement, so these values aren't applied: fix what's above first (or check it's a sweep of this box).{" "}
                <Button variant="ghost" size="sm" onClick={() => use(shown)}>
                  Use them anyway
                </Button>
              </Notice>
            )}
          </>
        )}
      </Stack>
    </Disclosure>
  );
}
