import { interpLog, ladder, roomGainDb, suggestCrossovers, type Complex, type Curve, type Part } from "@sbg/engine";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useKeptMemo } from "./useKeptMemo.ts";
import { useExportWidth } from "./chartSize.ts";
import { useNotify } from "./notify.ts";
import { WaySourceSheet, type LoadedFile } from "./WaySourceSheet.tsx";
import { BoxInSpeakerField } from "./InSpeakerCard.tsx";
import { IssueLine, IssueMark } from "./Checks.tsx";
import { hardLoadOf, hardWayOf, kHz, levelSigOf, levelsStale, madeStepsOf, rememberStep, seenInSystem, setMatchedSig, settleWishedParts, setWishedParts, speakerKeyOf, systemIssues, wishedPartsOf } from "./checksSystem.ts";
import type { CheckAction, Issue } from "./checks.ts";
import { track } from "./telemetry.ts";
import { WayBadge } from "./AddWaySheet.tsx";
import { bscWay, filterLine, isBsc, isStartingPoint, MAX_POINT_HZ, MIN_POINT_HZ, PAD_FROM_DB, PRESETS, padAt, padLevel, partRefs, roundNetwork, halfWays, wayEdges, estimatedDcr, highPass, lowPass, typedPoints, withLevel, withPart, withTypedPoint, type PresetId } from "./crossoverPreset.ts";
import { roomGainOf } from "./sim.ts";
import { ChartPick, ChartTitleMenu, ChartTitleText, LogChart, type Marker, type Series, type Span } from "./LogChart.tsx";
import type { DirectivityView } from "./DirectivityCard.tsx";
import { availableSystemCharts, defaultSystemSlots, parseSystemSlots, pickSlot, resolveSlots, SYSTEM_GROUPS, SYSTEM_KEYS, SYSTEM_SLOT_COUNT, systemSlotPlace, type SystemChartKey } from "./chartSlots.ts";
import { allWays, LEVEL_DB_RANGE, sourceLabel, sourceShort, type WaySource, type WayXo } from "./speaker.ts";
import { baffleStepHzOf, heldParts, holdsParts, levelPatches, ohmsAtOf, passOhmsOf, startNetworks, startPatches, type Start } from "./startingPoint.ts";
import { gapPoint, usableRanges, type SpeakerResult, type wayExcursions } from "./speakerSim.ts";
import type { AppState } from "./state.ts";
import { ActionRow, Button, Card, Chip, FieldButton, FieldRow, Hint, Menu, Notice, MenuSelect, NumberField, Section, Segmented, Stack, Switch, ToggleGroup, useFoldMemory, ValueRow, type MenuItem, HelpText } from "./ui/index.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { WAY_COLOR } from "./wayStyle.ts";
import { TabRow } from "./PanelTabs.tsx";
import { Schematic, schematicWidth, setFocusedPart, useFocusedPart, type PartPick } from "./xoSchematic.tsx";
import { networkWarnings } from "./partsList.ts";
import { unitOf } from "./units.ts";
import { excursionFactor } from "./chartProps.ts";
import { groupDelayMs, groupDelayTop, impedancePhase, impedanceTop, phaseOnDb, phaseOnScale, reverseNulls, splitAt, wrappedPhase } from "./systemCurves.ts";

type XoPatch = Partial<Omit<WayXo, "id" | "role">>;

/** The starting points each speaker's parts were made for, by its ways' ids, newest last (#1124): this session only. */
const madeFor = new Map<string, (Start & { nets: Part[][] })[]>();

/** The line for switches that wait for Apply starting point: none, one or both parts `done` then. */
const waitingLine = (zobels: boolean, bsc: boolean, done: "added" | "removed"): string[] =>
  zobels || bsc ? [`${zobels && bsc ? "Zobels and the baffle step are" : zobels ? "Zobels are" : "The baffle step is"} ${done} when you apply the starting point.`] : [];

/** A chart foot: the findings' lines first, then the chart's own note. */
const withLines = (lines: ReactNode[], note: ReactNode) =>
  lines.length ? (
    <Stack gap="1">
      {lines}
      {note}
    </Stack>
  ) : (
    note
  );

const dB = (z: Complex) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-12);

const NEW_PARTS: { label: string; part: Part }[] = [
  { label: "Coil in line", part: { pos: "series", kind: "L", L: 1, rL: estimatedDcr(1) } },
  { label: "Capacitor in line", part: { pos: "series", kind: "C", C: 4.7 } },
  { label: "Resistor in line", part: { pos: "series", kind: "R", R: 2 } },
  { label: "Coil across", part: { pos: "shunt", kind: "L", L: 0.5, rL: estimatedDcr(0.5) } },
  { label: "Capacitor across", part: { pos: "shunt", kind: "C", C: 4.7 } },
  { label: "Resistor across", part: { pos: "shunt", kind: "R", R: 10 } },
  { label: "Zobel across (R + C)", part: { pos: "shunt", kind: "RC", R: 6.8, C: 10 } },
  { label: "Notch in line (R ∥ L ∥ C)", part: { pos: "series", kind: "RLCp", R: 10, L: 0.5, rL: estimatedDcr(0.5), C: 10 } },
  { label: "Trap across (R + L + C)", part: { pos: "shunt", kind: "RLC", R: 2, L: 0.5, rL: estimatedDcr(0.5), C: 10 } },
  { label: "Shelf in line (R ∥ C)", part: { pos: "series", kind: "RCp", R: 4, C: 2.2 } },
];

const KIND_NAME: Record<Part["kind"], string> = { R: "Resistor", L: "Coil", C: "Capacitor", RC: "Zobel", RCp: "Shelf", RLC: "Trap", RLCp: "Notch" };

/** One part on a way's card: what it is, where, and its values. */
function PartRow(props: { part: Part; refName: string; k: number; flash?: number; onFocus: () => void; onBlur: () => void; onChange: (p: Part) => void; onRemove: () => void }) {
  const p = props.part;
  const rowRef = useRef<HTMLDivElement>(null);
  // A part just added from Add part…: its row lights up for a moment, as a part picked on the Schematic does.
  useEffect(() => {
    const row = rowRef.current;
    if (!props.flash || !row) return;
    row.removeAttribute("data-flash");
    void row.offsetWidth;
    row.setAttribute("data-flash", "");
    const t = setTimeout(() => row.removeAttribute("data-flash"), 1600);
    return () => {
      clearTimeout(t);
      row.removeAttribute("data-flash");
    };
  }, [props.flash]);
  const field = (k: "R" | "L" | "C" | "rL", unit: string, label: string) => (
    <NumberField value={p[k]} unit={unit} positive aria-label={`${props.refName} ${label}`} onChange={(v) => v !== undefined && props.onChange({ ...p, [k]: v })} />
  );
  return (
    <div
      ref={rowRef}
      className="xo-part"
      data-off={p.off || undefined}
      data-part={props.k}
      onFocus={props.onFocus}
      // Leaving the row (not moving between its own fields): the schematic stops marking the part.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) props.onBlur();
      }}
    >
      <span className="xo-part-name">
        <b>
          {props.refName}
          {p.off && " · off"}
        </b>
        <small>
          {isBsc(p) ? "Baffle step" : KIND_NAME[p.kind]} {p.pos === "series" ? "in line" : "across"}
          {(p.kind === "L" || p.kind === "RLC" || p.kind === "RLCp") && " · mH, DCR"}
        </small>
      </span>
      <span className="xo-part-values">
        {(p.kind === "R" || p.kind === "RC" || p.kind === "RCp" || p.kind === "RLC" || p.kind === "RLCp") && field("R", "Ω", "resistance")}
        {(p.kind === "L" || p.kind === "RLC" || p.kind === "RLCp") && field("L", "mH", "inductance")}
        {(p.kind === "L" || p.kind === "RLC" || p.kind === "RLCp") && field("rL", "Ω", "coil resistance (DCR)")}
        {(p.kind === "C" || p.kind === "RC" || p.kind === "RCp" || p.kind === "RLC" || (p.kind === "RLCp" && !isBsc(p))) && field("C", "µF", "capacitance")}
      </span>
      <Button variant="ghost" icon="trash" label={`Remove ${props.refName}`} onClick={props.onRemove} />
    </div>
  );
}

/**
 * System → Ways: the crossover's starting point and level matching, then one card per way
 * (lowest first) with its source, warnings and parts.
 */
/** A way card's fold row that remembers, per browser, whether it was left open. */
function WayFold(props: { id: string; icon: IconName; title: string; value: string; defaultOpen?: boolean; children: ReactNode }) {
  const fold = useFoldMemory(props.id, props.defaultOpen);
  const onToggle = (o: boolean) => {
    if (o && !fold.open) track("section_opened", { id: "way_crossover" });
    fold.onToggle(o);
  };
  return (
    <Section icon={props.icon} title={props.title} value={props.value} open={fold.open} onToggle={onToggle}>
      {props.children}
    </Section>
  );
}

/** The Alignment fold's summary: level, acoustic offset ("(est.)" while it's the estimate) and polarity. */
function alignmentValue(x: WayXo, estimatedMm: number, level: number, units: AppState["settings"]["units"]): string {
  const u = unitOf(units, "mm");
  const mm = x.offset_mm ?? estimatedMm;
  return `${level} dB · ${Number((mm * u.k).toFixed(u.digits))} ${u.unit}${x.offset_mm === null ? " (est.)" : ""} · ${x.invert ? "Inverted" : "Normal"}`;
}

export function SystemPanel(props: {
  project: AppState;
  result: SpeakerResult;
  onWay: (i: number, patch: XoPatch) => void;
  /** `toast`: what the change did, said with Undo (Match levels, #1133). */
  onWays: (patches: (XoPatch | null)[], toast?: string) => void;
  /** With `ways`, the ways' parts change in the same undo step (a live starting point, #1124). */
  onCrossover: (patch: Record<string, unknown>, ways?: (XoPatch | null)[]) => void;
  silent: ReadonlySet<string>;
  onSilent: (next: Set<string>) => void;
  onOpenWay: (i: number) => void;
  onSource: (i: number, source: WaySource, added: LoadedFile[]) => void;
  /** Open the baffle's FRD window (diffraction for a driver curve) for this way. */
  onBaffleFrd?: (i: number) => void;
  /** Remove a way (two or more ways; the toast offers Undo). */
  onRemoveWay?: (i: number) => void;
  /** Listening's baffle-step shelf (input EQ), when it's on: stacking it on a coil is flagged (#1048). */
  shelf?: { on: boolean } | null;
  /** Checks' "Cross at …" on a gap (`xo_gap:<way>`): cross that way at the gap's edge, as the button under the crossover does. */
  crossAt?: { way: string; n: number } | null;
  onCrossAtDone?: () => void;
  /** The speaker's sum for a project (every way heard): Apply starting point picks the flatter polarity with it (#1175). */
  simulate?: (s: AppState) => SpeakerResult;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  /** The part just added from Add part… (way id, index), with a count so adding at the same place again flashes again. */
  const [added, setAdded] = useState<{ wayId: string; k: number; n: number } | null>(null);
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(null), 1600);
    return () => clearTimeout(t);
  }, [added]);
  const notify = useNotify();
  const [tracing, setTracing] = useState(false);
  const openSource = (i: number, trace: boolean) => {
    setTracing(trace);
    setEditing(i);
  };
  const { project, result } = props;
  const xo = project.speaker.ways;
  const views = allWays(project);
  const ranges = useMemo(() => usableRanges(result), [result]);
  const suggested = useMemo(() => suggestCrossovers(ranges), [ranges]);
  const c = project.speaker.crossover;
  const preset: PresetId = PRESETS.some((p) => p.id === c.preset) ? (c.preset as PresetId) : "LR4";
  const points = crossoverPoints(project, result);
  const typed = typedPoints(c.points, points.length);
  const ohmsAt = ohmsAtOf(result);
  // Optional starting parts (this session only): Zobels on the mid and tweeter, baffle step on the woofer.
  // Kept outside the panel, so switching to Parts or a way and back doesn't turn them off.
  /** Crossover points whose typed text isn't a point (Apply waits for them). */
  const [badPoints, setBadPoints] = useState<number[]>([]);
  // The switches show what the networks hold, so a reload or a link keeps them (#1719), unless one
  // was switched to something the networks don't hold yet.
  const speakerKey = speakerKeyOf(project);
  const [, redraw] = useState(0);
  let wish = wishedPartsOf(project, holdsParts(xo.map((w) => w.network)));
  const setWish = (w: typeof wish) => {
    setWishedParts(project, w);
    redraw((n) => n + 1);
  };
  // The baffle step, as Listening shows it (#1048).
  const stepHz = baffleStepHzOf(project, result);
  const bscOwnerAt = xo.findIndex((w) => w.network.some((p) => !p.off && isBsc(p)));
  const hasBscPart = bscOwnerAt >= 0 && !!props.shelf?.on;
  const bscOwner = (result.ways[bscOwnerAt]?.name ?? "woofer").toLowerCase();
  // In line with the way whose band holds the step: the woofer's coil can't reach a step above its band.
  const bscAt = bscWay(stepHz, points);
  /** Each way's starting network for `s`, with its optional parts. */
  const netsFor = (s: Start) => startNetworks(project, result, s);
  // Live while untouched (#1124): while the ways' parts are still a starting point (the current
  // settings', or one applied this session), a changed setting makes them again at once.
  const nowNets = xo.map((w) => w.network);
  const stateOf = (w: typeof wish) => {
    const held = heldParts(project, result, w.stepDb ?? 4, madeStepsOf(project));
    const { zobels, bsc, bscDb } = { ...held, ...w };
    const now: Start = { preset, points, zobels, bsc, bscDb };
    const made = isStartingPoint(nowNets, netsFor(now)) ? now : [...(madeFor.get(speakerKey) ?? [])].reverse().find((m) => isStartingPoint(nowNets, m.nets));
    return { held, now, made };
  };
  let state = stateOf(wish);
  // Edits by hand undone: what waited because of them is dropped, so the card shows the parts that are there (#1732).
  if (state.made && wish.byHand) {
    wish = settleWishedParts(project);
    state = stateOf(wish);
  }
  const { held, now, made } = state;
  const { zobels, bsc, bscDb } = now;
  /** A switch or the Step asked for; on parts changed by hand it waits for Apply. */
  const ask = (w: Partial<typeof wish>) => {
    const { byHand: _, ...rest } = wish;
    setWish({ ...rest, ...w, ...(made ? {} : { byHand: true }) });
  };
  /** Apply starting point `s`; with `crossover`, the card's settings change in the same undo step. */
  const apply = (s: Start = now, crossover?: Record<string, unknown>) => {
    const nets = netsFor(s);
    // Levels set by hand stay (#1081); polarity is the preset's or the flatter sum's (#1175), and a change is said.
    const patches = startPatches(project, result, s, props.simulate, crossover);
    if (crossover) props.onCrossover(crossover, patches);
    else props.onWays(patches);
    const made = madeFor.get(speakerKey) ?? [];
    madeFor.set(speakerKey, [...made.slice(-19), { ...s, nets }]);
    // In the networks now: nothing left to wait for (a way with no inductance gets no Zobel: that one stays asked for).
    const has = holdsParts(nets);
    rememberStep(project, nets, s.bscDb);
    setWish({ ...(has.zobels === s.zobels ? {} : { zobels: s.zobels }), ...(has.bsc === s.bsc ? {} : { bsc: s.bsc }), stepDb: s.bscDb });
    setLevelSig(sig);
    if (patches.some((p, i) => xo[i] && p.invert !== xo[i]!.invert)) {
      const inv = patches.flatMap((p, i) => (p.invert ? [result.ways[i]?.name.toLowerCase() ?? `way ${i + 1}`] : []));
      notify(`Polarity set for ${PRESETS.find((x) => x.id === s.preset)?.label ?? s.preset}: ${inv.length ? `${inv.join(" and ")} inverted` : "every way normal"}.`);
    }
  };
  /** The way's bank impedance in its passband (median magnitude): what an L-pad sees. */
  const zPass = (i: number): number => passOhmsOf(project, result, i);
  const matchAll = () => {
    // Each way as it plays, through its network with its own L-pad taken out (#1131).
    const patches = levelPatches(project, result, props.simulate);
    if (!patches.some((p) => p)) return;
    // Each way's change as its Level field shows it (L-pad + trim), said in a toast with Undo (#1133).
    const changes = patches.flatMap((p, i) => {
      if (!p || !xo[i]) return [];
      const d = Math.round((padLevel(p.network, zPass(i)) + p.level_db - (padLevel(xo[i]!.network, zPass(i)) + xo[i]!.level_db)) * 10) / 10;
      return Math.abs(d) >= 0.1 ? [`${result.ways[i]!.name.toLowerCase()} ${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} dB`] : [];
    });
    // Nothing moves a level by 0.1 dB: nothing to change, so nothing to undo (#1301 item 3).
    if (!changes.length) return notify("Levels already matched.");
    props.onWays(patches, `Levels matched: ${changes.join(", ")}.`);
    setLevelSig(sig);
  };
  // What the levels were matched for: the baffle, its diffraction and each way's source. A change
  // after that moves the ways' levels, so the card asks to match again.
  const sig = levelSigOf(project);
  // Kept per speaker outside the panel (#1049, checksSystem.ts): leaving System (for Build, a way,
  // Parts) and coming back must not forget what the levels were matched for; Checks reads it too.
  const setLevelSig = (v: string) => setMatchedSig(project, v);
  // The levels as first seen here count as matched (until the baffle or a way's source changes).
  seenInSystem(project);
  const solo = (id: string) => {
    const others = xo.filter((w) => w.id !== id).map((w) => w.id);
    const soloed = others.every((o) => props.silent.has(o)) && !props.silent.has(id);
    props.onSilent(soloed ? new Set() : new Set(others));
  };
  const mute = (id: string) => {
    const next = new Set(props.silent);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    props.onSilent(next);
  };

  // One way: no crossover to set, levels to match or ways to mute; the way's parts and source stay.
  const one = xo.length < 2;
  // (A point field that has gone with a removed way doesn't count.)
  // Points out of order (#1050): typed point 1 above point 2 would make a backwards band-pass.
  const orderBad = points.some((p, k) => k > 0 && !(p > points[k - 1]!));
  const pointsBad = badPoints.some((k) => k < points.length) || orderBad;
  if (made === now && !one) {
    // Remembered, so an edit by hand later can still say what the parts were for.
    const list = madeFor.get(speakerKey) ?? [];
    const last = list[list.length - 1];
    if (!last || !isStartingPoint(nowNets, last.nets)) madeFor.set(speakerKey, [...list.slice(-19), { ...now, nets: netsFor(now) }]);
  }
  /** A setting changed: the parts follow while they're untouched, else only the setting is stored (as before). */
  const change = (next: Partial<Start>, crossover?: Record<string, unknown>, field?: number) => {
    const s = { ...now, ...next };
    const ok = !badPoints.some((k) => k !== field && k < s.points.length) && s.points.every((p, k) => k === 0 || p > s.points[k - 1]!);
    if (made && ok) apply(s, crossover);
    else if (crossover) props.onCrossover(crossover);
  };
  const atPoint = (i: number, v: number | undefined) =>
    change({ points: points.map((p, j) => (j === i ? (v ?? suggested[i]!.hz) : p)) }, { points: withTypedPoint(c.points, points.length, i, v) }, i);
  // Checks' "Cross at …" (#1345 item 4): the same as the gap line's button, once System has the result.
  useEffect(() => {
    const req = props.crossAt;
    if (!req) return;
    const i = xo.findIndex((w) => w.id === req.way);
    const sg = suggested[i];
    if (sg && !sg.overlap && points[i]! > ranges[i]![1] + 0.5 && points[i]! < ranges[i + 1]![0] - 0.5) atPoint(i, gapPoint(ranges, i));
    props.onCrossAtDone?.();
    // Once per request (its `n`); the rest is read as it is when the request comes.
  }, [props.crossAt?.n]);
  // Hand-edited: what the parts were last made for, when the settings now ask for something else.
  const was = made ? undefined : madeFor.get(speakerKey)?.at(-1);
  const wasOther = !!was && (was.preset !== preset || was.points.length !== points.length || was.points.some((p, k) => Math.round(p) !== Math.round(points[k]!)));
  // Asked for and not in the networks yet, or still in them: said to wait for Apply (#1735).
  const waiting = made
    ? []
    : [
        ...waitingLine(zobels && !held.zobels, bsc && !held.bsc, "added"),
        ...waitingLine(!zobels && held.zobels, !bsc && held.bsc, "removed"),
        ...(bsc && held.bsc && bscDb !== held.bscDb ? ["The new Step is used when you apply the starting point."] : []),
      ];
  const presetLabel = (id: PresetId) => PRESETS.find((p) => p.id === id)?.label ?? id;
  return (
    <div className="system-panel">
      {!one && (
      <Card
        title="Crossover"
        actions={
          <>
            {/* A gap between two ways' usable ranges (#1345 item 4): its text and fixes are in Checks. */}
            {xo.slice(0, -1).map((w) => (
              <IssueMark key={w.id} id={`xo_gap:${w.id}`} />
            ))}
            <Chip tone="accent">Passive</Chip>
          </>
        }
      >
        <FieldRow label="Starting point" help="Filter type and order (LR = Linkwitz-Riley; 2 = 12 dB/octave, 4 = 24 dB/octave). A textbook network for each way, sized for its impedance at the crossover point. The drivers' own roll-offs move the real result: that's what the chart shows.">
          {(id) => (
            <MenuSelect<PresetId>
              id={id}
              label="Starting point"
              helpOptions={false}
              value={preset}
              options={PRESETS.map((p) => ({
                value: p.id,
                label: p.label,
                // Butterworth's name is cut in the box: its id (BW2) stands in.
                ...(p.id.startsWith("BW") && p.order > 1 ? { short: p.id } : {}),
                description: `${p.id.startsWith("LR") ? "Linkwitz-Riley, " : ""}${p.order * 6} dB/octave`,
              }))}
              onChange={(v) => change({ preset: v }, { preset: v })}
            />
          )}
        </FieldRow>
        {points.map((hz, i) => (
          <FieldRow key={i} label={points.length > 1 ? `Point ${i + 1}` : "Crossover point"} help={`Suggested ${kHz(suggested[i]!.hz)}, from the two drivers' usable ranges${suggested[i]!.overlap ? "" : " (they don't overlap: a gap is left)"}.`}>
            {(id) => (
              <NumberField
                id={id}
                value={typed[i]}
                placeholder={String(Math.round(hz))}
                state={typed[i] === undefined ? "calculated" : "typed"}
                unit="Hz"
                min={MIN_POINT_HZ}
                max={MAX_POINT_HZ}
                onValidity={(ok) => setBadPoints((b) => (ok ? b.filter((k) => k !== i) : b.includes(i) ? b : [...b, i]))}
                onChange={(v) => atPoint(i, v)}
              />
            )}
          </FieldRow>
        ))}
        <Hint className="xo-suggested">
          Suggested: {suggested.map((s) => kHz(s.hz)).join(", ")}.
        </Hint>
        <HelpText text="The high-pass and EQ (Input, above) act on the whole speaker, before the crossover." />
        {was && wasOther && (
          <Hint>
            Parts are for {presetLabel(was.preset)} at {was.points.map((p) => kHz(p)).join(", ")} (you've changed a part). Apply starting point to make them for {points.map((p) => kHz(p)).join(", ")}.
          </Hint>
        )}
        {orderBad && <Hint>Each crossover point must be above the one before it: {points.map((p) => kHz(p)).join(", ")}.</Hint>}
        <div className="xo-actions xo-start">
          <Button variant="primary" onClick={() => apply()} disabled={pointsBad} title={orderBad ? "Put the crossover points in order first" : pointsBad ? `Type a crossover point from ${MIN_POINT_HZ} Hz to ${MAX_POINT_HZ / 1000} kHz first` : undefined}>
            Apply starting point
          </Button>
          <Button icon="match" onClick={matchAll}>
            Match levels
          </Button>
        </div>
        <FieldRow label="Zobels" help="A resistor and capacitor across the mid and tweeter (R = 1.25 Re, C = Le / R²): their impedance stays flat, so the filters work as sized.">
          {(id) => <Switch
              id={id}
              checked={zobels}
              onChange={(v) => {
                ask({ zobels: v });
                change({ zobels: v });
              }}
            />}
        </FieldRow>
        <FieldRow label="Baffle step (BSC)" help={`A coil with a resistor across it, in line with the ${(result.ways[bscAt]?.name ?? "woofer").toLowerCase()} (the way whose band holds the step): full level below the baffle step (${Math.round(stepHz)} Hz for this baffle, as Listening shows), the chosen step down above it.`}>
          {(id) => <Switch
              id={id}
              checked={bsc}
              onChange={(v) => {
                // Back to what the parts hold: only the switch stops waiting; a Step typed stays for Apply (#1733).
                if (v && held.bsc) {
                  const { bsc: _, ...rest } = wish;
                  setWish(rest);
                } else ask({ bsc: v });
                change({ bsc: v });
              }}
            />}
        </FieldRow>
        {bsc && (
          <FieldRow label="Step" help="How much the way comes down above the baffle step: 6 dB in free space, 3–4 dB near a wall.">
            {(id) => <NumberField id={id} value={bscDb} unit="dB" positive onChange={(v) => {
                  if (!v) return;
                  ask({ bscDb: Math.min(6, v) });
                  change({ bscDb: Math.min(6, v) });
                }}
              />}
          </FieldRow>
        )}
        {waiting.length > 0 && <Hint>{waiting.join(" ")}</Hint>}
        {hasBscPart && <Hint>The {bscOwner} already has a baffle step coil, and Listening › Baffle step › Compensate adds a shelf too: use one or the other.</Hint>}
        {levelsStale(project) && (
          <IssueLine id="levels">
            <Button size="sm" onClick={matchAll}>
              Match levels
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setLevelSig(sig)}>
              Dismiss
            </Button>
          </IssueLine>
        )}
      </Card>
      )}

      {result.ways.map((w, i) => {
        const x = xo[i];
        const v = views[i];
        // The result can lag one render behind the project (a way just removed here): draw the ways that still exist.
        if (!x || !v) return null;
        const refs = partRefs(x.network);
        const setParts = (network: Part[]) => props.onWay(i, { network });
        const items: MenuItem[] = [
          ...NEW_PARTS.map((n) => ({
            label: n.label,
            onSelect: () => {
              // A copy, so the new part is found by identity wherever withPart puts it.
              const part = { ...n.part };
              const network = withPart(x.network, part);
              setParts(network);
              setAdded((a) => ({ wayId: x.id, k: network.indexOf(part), n: (a?.n ?? 0) + 1 }));
            },
          })),
          // Not a part, but a file for the way's crossover work: here rather than a loose button on the card (#935 D6).
          ...(props.onBaffleFrd ? [{ kind: "separator" as const }, { label: "Baffle FRD…", onSelect: () => props.onBaffleFrd!(i) }] : []),
        ];
        const level = Math.round((padLevel(x.network, zPass(i)) + x.level_db) * 10) / 10;
        return (
          <section key={x.id} className="xo-way" style={{ ["--way" as string]: WAY_COLOR[x.role] }} aria-label={w.name}>
            <Card
              lead={<WayBadge role={x.role} />}
              title={w.name}
              menu={{
                // Round to E12 and Remove the way: in the way card's ⋯ (#1345 item 8).
                items: [{ label: "Round to E12", onSelect: () => setParts(roundNetwork(x.network, "E12")), disabled: !x.network.length }],
                remove: !one && props.onRemoveWay ? [{ label: `Remove the ${w.name.toLowerCase()}`, icon: <Icon name="trash" />, danger: true, onSelect: () => props.onRemoveWay!(i) }] : undefined,
              }}
              actions={
                !one && (
                  <>
                    <Chip round pressed={props.silent.has(x.id)} onClick={() => mute(x.id)} label={`Mute the ${w.name.toLowerCase()}`} title={`Mute the ${w.name.toLowerCase()}`}>
                      M
                    </Chip>
                    <Chip round pressed={xo.every((o) => o.id === x.id || props.silent.has(o.id)) && !props.silent.has(x.id)} onClick={() => solo(x.id)} label={`Solo the ${w.name.toLowerCase()}`} title={`Solo the ${w.name.toLowerCase()}`}>
                      S
                    </Chip>
                  </>
                )
              }
            >
              <ValueRow label="Driver">
                <Button variant="ghost" size="sm" onClick={() => props.onOpenWay(i)}>
                  {v.driverName.trim() || "Pick a driver"} ›
                </Button>
              </ValueRow>
              <BoxInSpeakerField
                project={project}
                way={i}
                label="Box"
                help="The box this way is simulated in. System’s charts, the crossover and Build use it; pick another of this way’s boxes here or on its Boxes tab."
                onPick={(id) => {
                  props.onWay(i, { inSpeaker: id, ...(x.sharesBoxWith ? { sharesBoxWith: null } : {}) });
                  track("box_in_speaker", { from: "system" });
                }}
                // A 2.5-way: a second woofer may share the first woofer's box.
                share={
                  x.role === "woofer" && i > 0 && xo[0]!.role === "woofer" && !xo[0]!.sharesBoxWith
                    ? { host: result.ways[0]?.name ?? "Woofer 1", onShare: () => props.onWay(i, { sharesBoxWith: xo[0]!.id }) }
                    : undefined
                }
              />
              {x.sharesBoxWith && <Hint>In the speaker, both woofers use {result.ways[0]?.name.toLowerCase() ?? "woofer 1"}&apos;s box (approximate: each as if it were alone in it). This way&apos;s own charts still show its own boxes.</Hint>}
              <FieldRow
                label="Response"
                mark={
                  // A dome on the piston model, or a way on the box model alone up top (#1345 item 6): in Checks.
                  <>
                    <IssueMark id={`piston:${x.id}`} />
                    <IssueMark id={`model_only:${x.id}`} />
                  </>
                }
              >
                {(id) => <FieldButton select id={id} value={sourceShort(x.source)} title={sourceLabel(x.source)} aria-label={`Response: ${sourceShort(x.source)}`} onClick={() => openSource(i, false)} />}
              </FieldRow>
              {w.problem && <IssueLine id={`xo_problem:${x.id}`} />}
              <WayFold id={`system.${x.role}.crossover`} icon="circuit" title="Crossover" value={x.network.length ? `${x.network.length} part${x.network.length > 1 ? "s" : ""}` : "No parts"} defaultOpen>
                <Stack gap="1" className="xo-crossover">
                  <p className="xo-filter">{filterLine(x.network)}</p>
                </Stack>
                <div className="xo-parts">
                  {x.network.map((p, k) => (
                    <PartRow
                      key={k}
                      part={p}
                      refName={refs[k]!}
                      k={k}
                      flash={added && added.wayId === x.id && added.k === k ? added.n : undefined}
                      onFocus={() => setFocusedPart({ wayId: x.id, k })}
                      onBlur={() => setFocusedPart(null)}
                      onChange={(np) => setParts(x.network.map((q, j) => (j === k ? np : q)))}
                      onRemove={() => setParts(x.network.filter((_, j) => j !== k))}
                    />
                  ))}
                </div>
                <ActionRow className="xo-actions">
                  <Menu label="Add part…" items={items} icon="plus" />
                </ActionRow>
              </WayFold>
              {!one && (
                <Section icon="target" title="Alignment" value={alignmentValue(x, w.offset_mm, level, project.settings.units)} onToggle={(o) => o && track("section_opened", { id: "way_alignment" })}>
                  <FieldRow label="Level" help="This way's level against the others. A cut is built as an L-pad (two resistors before the driver, in the parts list); a boost can't be built from resistors, so it stays a trim. Match levels sets it.">
                    {(id) => (
                      <NumberField
                        id={id}
                        value={level}
                        unit="dB"
                        onChange={(val) => props.onWay(i, withLevel(x.network, Math.max(LEVEL_DB_RANGE[0], Math.min(LEVEL_DB_RANGE[1], val ?? 0)), zPass(i)))}
                      />
                    )}
                  </FieldRow>
                  {Math.abs(x.level_db) >= 0.5 && (
                    <Hint className="xo-ideal">
                      {x.level_db > 0 ? `+${x.level_db} dB` : `${x.level_db} dB`} is an ideal trim, not in the parts{x.level_db > 0 ? `: resistors can't add level, so ${padAt(x.network) >= 0 ? "make this way's L-pad smaller" : "lower the other ways"} instead.` : "."}{" "}
                      {x.level_db <= PAD_FROM_DB && (
                        <Button variant="ghost" size="sm" onClick={() => props.onWay(i, withLevel(x.network, padLevel(x.network, zPass(i)) + x.level_db, zPass(i)))}>
                          Make it real
                        </Button>
                      )}
                    </Hint>
                  )}
                  <FieldRow label={x.offset_mm === null ? "Acoustic offset (estimated)" : "Acoustic offset"} help="How far the driver's acoustic centre sits behind the baffle front: a cone's is about a fifth of its diameter back, a dome's near the front. The sum near a crossover is sensitive to it: check with a reverse null (Listening).">
                    {(id) => {
                      const u = unitOf(project.settings.units, "mm");
                      const shown = (mm: number) => Number((mm * u.k).toFixed(u.digits));
                      return <NumberField id={id} value={x.offset_mm === null ? undefined : shown(x.offset_mm)} placeholder={String(shown(w.offset_mm))} unit={u.unit} onChange={(val) => props.onWay(i, { offset_mm: val === undefined ? null : val / u.k })} />;
                    }}
                  </FieldRow>
                  <FieldRow label="Polarity">
                    {(id) => (
                      <Segmented
                        id={id}
                        label="Polarity"
                        value={x.invert ? "inv" : "norm"}
                        options={[
                          { value: "norm", label: "Normal" },
                          { value: "inv", label: "Inverted" },
                        ]}
                        onChange={(val) => props.onWay(i, { invert: val === "inv" })}
                      />
                    )}
                  </FieldRow>
                </Section>
              )}
            </Card>
          </section>
        );
      })}
      {editing !== null && xo[editing] && (
        <WaySourceSheet
          open
          onClose={() => setEditing(null)}
          trace={tracing}
          way={xo[editing]!}
          name={result.ways[editing]?.name ?? ""}
          view={views[editing]!}
          files={project.speaker.files ?? {}}
          onUse={(source, added) => {
            props.onSource(editing, source, added);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/** The crossover points in use: typed, else the suggested ones. */
export function crossoverPoints(project: AppState, result: SpeakerResult): number[] {
  const suggested = suggestCrossovers(usableRanges(result));
  const typed = typedPoints(project.speaker.crossover.points, suggested.length);
  return suggested.map((sg, i) => typed[i] ?? sg.hz);
}

/** One of System's six slots (speaker.css: .system-grid, .system-cell): hidden when its chart isn't picked. */
const ChartCell = (props: { slot: number; hidden: boolean; children: ReactNode }) => (
  <div className="system-cell" hidden={props.hidden} style={{ "--slot": props.slot } as CSSProperties}>
    {props.children}
  </div>
);

/** System's charts by their figure's chart id (the title menu is asked by id). */
const CHART_KEY_OF: Record<string, SystemChartKey> = {
  "system-schematic": "schematic",
  "system-spl": "response",
  "system-filter": "filter",
  "system-x": "excursion",
  "system-gd": "delay",
  "system-z": "impedance",
  "system-spin": "spin",
  "system-dir-hor": "dir_hor",
  "system-dir-ver": "dir_ver",
  "system-off-axis": "off_axis",
};

/** A System pick's usage event value (charts the way tabs also have keep their names). */
const SYSTEM_EVENT: Record<SystemChartKey, "schematic" | "response" | "filter" | "excursion" | "spin" | "dir_hor" | "dir_ver" | "off_axis" | "impedance" | "delay"> = {
  schematic: "schematic",
  response: "response",
  filter: "filter",
  excursion: "excursion",
  spin: "spin",
  dir_hor: "dir_hor",
  dir_ver: "dir_ver",
  off_axis: "off_axis",
  impedance: "impedance",
  delay: "delay",
};

/** The Filter chart's usage event fires once per session. */
let filterSeen = false;

/** Ideal slopes for the chosen starting point (each way's textbook filter at the points), at the sum's level. */
function targetCurves(project: AppState, result: SpeakerResult): Float64Array[] {
  const sumDb = result.sum ? result.f.map((f, k) => (f >= 200 && f <= 5000 ? dB(result.sum![k]!) : NaN)).filter((v) => Number.isFinite(v)).sort((a, b) => a - b) : [];
  const level = sumDb.length ? sumDb[Math.floor(sumDb.length / 2)]! : 85;
  return targetShapes(project, result).map((y) => y.map((v) => level + v));
}

/** Each way's textbook filter at the crossover points, 0 dB in its passband (the Filter chart's targets). */
function targetShapes(project: AppState, result: SpeakerResult): Float64Array[] {
  const c = project.speaker.crossover;
  const preset: PresetId = PRESETS.some((p) => p.id === c.preset) ? (c.preset as PresetId) : "LR4";
  // Each section alone into a resistor: the textbook slopes (a band-pass is the product of its two).
  const pts = crossoverPoints(project, result);
  if (pts.some((p, k) => k > 0 && !(p > pts[k - 1]!))) return [];
  const one = (parts: Part[], w: number) => dB(ladder(parts.map((p) => ({ ...p, rL: 0 })), { re: 1, im: 0 }, w).t);
  return wayEdges(pts, halfWays(project.speaker.ways.map((w) => w.role))).map(([f1, f2]) => {
    const hp = f1 !== null ? highPass(preset, f1, 1) : null;
    const lp = f2 !== null ? lowPass(preset, f2, 1) : null;
    return Float64Array.from(result.f, (f) => (hp ? one(hp, 2 * Math.PI * f) : 0) + (lp ? one(lp, 2 * Math.PI * f) : 0));
  });
}

/** How loud System draws (#791): the drive, or the 2.83 V reference (a view: the drive isn't changed). */
export interface SystemLevel {
  ref: boolean;
  /** dB added to the speaker's 2.83 V responses. */
  db: number;
  /** "500 W" or "2.83 V reference", for the captions. */
  text: string;
  /** Excursion at the drive × this = excursion at the level shown. */
  xScale: number;
  /** The drive itself ("500 W"), for the reference's notice. */
  driveText: string;
}

/** System charts: the response (each way and the sum, at the drive or 2.83 V), cone excursion and what the amplifier sees. */
/**
 * System → Ways' Schematic chart (#1273): every way's network, lowest first as the way cards. A part
 * clicked goes to its field on the way's card; the part whose field has focus there is drawn in the
 * accent colour. The ways' network warnings (Checks') sit in its foot. The drawings are compact by
 * default; when a way's full-size drawing is wider than its row, a header button switches to full size
 * (it then scrolls sideways) and back (#1500).
 */
function SchematicChart(props: { project: AppState; result: SpeakerResult; head: ReactNode; onPart?: (way: number, ...pick: Parameters<PartPick>) => void }) {
  const focused = useFocusedPart();
  const xo = props.project.speaker.ways;
  const views = allWays(props.project);
  const [full, setFull] = useState(false);
  // The width a way's drawing has: its scroll row's (all rows are equally wide).
  const ways = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    const el = ways.current;
    if (!el) return;
    const measure = () => {
      const row = el.querySelector<HTMLElement>(".xo-sch-scroll");
      setRoom(row ? row.clientWidth : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const widest = Math.max(0, ...xo.map((x, i) => schematicWidth(x.network, views[i]?.drivers ?? 1, false)));
  const canZoom = room !== null && widest > room;
  return (
    <figure className="chart" data-chart="system-schematic" data-title="Schematic">
      <div className="chart-main">
        <figcaption className="ui-card-head" data-bleed>
          <span className="chart-head">{props.head}</span>
          {canZoom && <Button variant="ghost" icon={full ? "zoomOut" : "zoomIn"} label={full ? "Fit to width" : "Full size"} onClick={() => setFull(!full)} />}
        </figcaption>
        <div className="xo-sch-ways" ref={ways}>
          {xo.map((x, i) => {
            const name = props.result.ways[i]?.name ?? `Way ${i + 1}`;
            return (
              <div key={x.id} className="xo-sch-way">
                <span className="xo-sch-way-name">
                  <WayBadge role={x.role} />
                  {name}
                </span>
                <div className="xo-sch-scroll">
                  <Schematic
                    parts={x.network}
                    role={x.role}
                    name={name}
                    drivers={views[i]?.drivers ?? 1}
                    active={focused?.wayId === x.id ? focused.k : null}
                    compact={!(full && canZoom)}
                    {...(props.onPart ? { onPart: (k: number, field: Parameters<PartPick>[1]) => props.onPart!(i, k, field) } : {})}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="xo-sch-foot">
          {xo.map((x) => (
            <Fragment key={x.id}>
              <IssueLine id={`no_crossover:${x.id}`} />
              {networkWarnings(x.role, x.network).map((w, n) => (
                <IssueLine key={w} id={`network:${x.id}:${n}`} />
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** The last check's Show handled (SystemCharts' `show`). */
let shownAsk = 0;

/** A bass-only speaker's chart band (Hz): the way tabs' 10–500 Hz (#905). */
const BASS_BAND = [10, 500] as const;

export function SystemCharts(props: {
  project: AppState;
  result: SpeakerResult;
  silent: ReadonlySet<string>;
  excursion: ReturnType<typeof wayExcursions>;
  targets: boolean;
  onTargets: (on: boolean) => void;
  /** The Response chart's Phase and Reverse nulls and the impedance chart's Phase: kept by the app while System is closed (#1122). */
  phase: boolean;
  onPhase: (on: boolean) => void;
  nulls: boolean;
  onNulls: (on: boolean) => void;
  zPhase: boolean;
  onZPhase: (on: boolean) => void;
  level: SystemLevel;
  /** A measured system response to compare with (reverse-null check). */
  overlay: { name: string; curve: Curve } | null;
  /** A way's polarity is flipped in the sums for a reverse-null check. */
  nullCheck?: boolean;
  /** One of the off-axis charts (Power & DI, the two polar maps, the off-axis curves), hidden when not in a slot. */
  directivity: (view: DirectivityView, hidden: boolean) => ReactNode;
  /** Charts a row on a wide desktop (the same choice as the way's charts). */
  perRow?: 1 | 2;
  /** Phones (#1345 items 21, 22): the first chart, then the drive bar, then tabs with one chart at a time, as on a way. */
  phone?: { drive: ReactNode; /** The way charts' tab look (styles.css), given by the app. */ tabsClass: string };
  /** A quick fix for a hard load: a Zobel across this way's driver (null: none to add). */
  onZobel?: (way: number) => void;
  canZobel?: (way: number) => boolean;
  /** A shallow reverse null's Show: the way's card at Acoustic offset (#1133). */
  onShowOffset?: (way: number) => void;
  /** A part clicked on the Schematic chart: its field on the way's card (#1273). */
  onPart?: (way: number, ...pick: Parameters<PartPick>) => void;
  /** A check's Show: this chart, put in a slot if it isn't in one, scrolled to and flashed (a new `n` asks again). */
  show?: { chart: SystemChartKey; n: number } | null;
}) {
  const { result } = props;
  const { nulls, onNulls: setNulls } = props;
  const fullFreq = useMemo(() => Float64Array.from(result.f), [result]);
  // A bass-only speaker (every way a subwoofer or woofer, no crossover parts on): its charts run
  // 10–500 Hz like the way tabs, and the impedance is scaled to what's inside (#905). The forum
  // image keeps the whole range.
  const forImage = useExportWidth() !== null;
  const bassOnly = !forImage && props.project.speaker.ways.every((w) => (w.role === "subwoofer" || w.role === "woofer") && w.network.every((p) => p.off));
  const bandOn = (f: ArrayLike<number>): [number, number] | null => {
    if (!bassOnly) return null;
    let i0 = 0;
    while (i0 < f.length - 1 && f[i0]! < BASS_BAND[0] * 0.999) i0++;
    let i1 = f.length;
    while (i1 > i0 + 2 && f[i1 - 1]! > BASS_BAND[1] * 1.001) i1--;
    return [i0, i1];
  };
  const band = bandOn(result.f);
  const cut = <T extends Float64Array | undefined>(y: T, b = band): T => (y && b ? (y.subarray(b[0], b[1]) as T) : y);
  const clip = (ss: Series[], b = band): Series[] => (b ? ss.map((s) => (s.y ? { ...s, y: cut(s.y, b) } : s)) : ss);
  const freq = cut(fullFreq);
  const series: Series[] = [];
  const spans: Span[] = [];
  const markers: Marker[] = [];
  const { phase, onPhase: setPhase, zPhase, onZPhase: setZPhase } = props;
  const [fPhase, setFPhase] = useState(false);
  const [slots, setSlots] = useState<SystemChartKey[]>(() => {
    try {
      return parseSystemSlots(localStorage.getItem("sbg.systemSlots")) ?? defaultSystemSlots();
    } catch {
      return defaultSystemSlots();
    }
  });
  const saveSlots = (next: SystemChartKey[]) => {
    setSlots(next);
    try {
      localStorage.setItem("sbg.systemSlots", JSON.stringify(next));
    } catch {
      // not remembered
    }
  };
  const phaseSeries: Series[] = [];
  const gdSeries: Series[] = [];
  // One way: the speaker's sum is its only curve (the way's own is on its tab).
  const oneWay = result.ways.length < 2;
  result.ways.forEach((w) => {
    if (oneWay || !w.h || props.silent.has(w.id)) return;
    const h = w.h;
    phaseSeries.push({ label: w.name, color: WAY_COLOR[w.role], y: wrappedPhase(h), thin: true });
    gdSeries.push({ label: w.name, color: WAY_COLOR[w.role], y: groupDelayMs(result.f, h), thin: true });
  });
  // Every way muted: the sum is silence, not a flat 0 ms line.
  const allSilent = !oneWay && result.ways.every((w) => props.silent.has(w.id));
  if (result.sum && !allSilent) {
    const h = result.sum;
    phaseSeries.push({ label: "Speaker", color: "var(--fg)", y: wrappedPhase(h) });
    gdSeries.push({ label: "Speaker", color: "var(--fg)", y: groupDelayMs(result.f, h) });
  }
  // A reverse null that doesn't go deep (above −10 dB at a crossing): the phases don't track there.
  const shallowNull = props.nullCheck ? result.crossings.find((hz) => {
    const k = result.f.findIndex((f) => f >= hz);
    if (k < 0 || !result.sum) return false;
    const loud = Math.max(...result.ways.map((w) => (w.h ? dB(w.h[k]!) : -Infinity)));
    return dB(result.sum[k]!) - loud > -10;
  }) : undefined;
  // Room / cabin gain (System › Listening): the same lift the way's own charts get.
  const room = roomGainOf(props.project);
  const lift = room ? result.f.map((f) => roomGainDb(f, room)) : null;
  // The level shown (#791): the drive (the speaker is simulated at 2.83 V; the model is linear) or the reference.
  const shift = props.level.db;
  const inRoom = (y: Float64Array) => (lift ? y.map((v, k) => v + lift[k]! + shift) : shift ? y.map((v) => v + shift) : y);
  result.ways.forEach((w, i) => {
    if (oneWay) return;
    const muted = props.silent.has(w.id);
    if (w.h) {
      const y = inRoom(Float64Array.from(w.h, dB));
      // Where the way runs on the box model alone (no FRD), its curve goes dashed: model only.
      if (w.noDataAboveHz !== null && !muted) {
        const { data, model } = splitAt(result.f, y, w.noDataAboveHz);
        series.push({ label: w.name, color: WAY_COLOR[w.role], y: data, thin: true });
        series.push({ label: `${w.name} · model only`, color: WAY_COLOR[w.role], y: model, thin: true, dash: "4 3", noRank: true });
      } else series.push({ label: w.name, color: WAY_COLOR[w.role], y, thin: true, fade: muted, ...(muted ? { dash: "3 3" } : {}) });
    }
    // "No data" where it matters: from where the way has none up to an octave past its upper crossing
    // (a file's missing low end sits under its high-pass, so it isn't drawn).
    const up = result.crossings[i];
    if (w.noDataAboveHz !== null && (up === undefined || w.noDataAboveHz < up * 2)) spans.push({ from: w.noDataAboveHz, to: up === undefined ? 40000 : up * 2, label: `${w.name}: model only`, short: "model only", title: `${w.name}: the box model only (no FRD loaded)`, color: WAY_COLOR[w.role] });
    if (w.spliceHz !== null && w.noDataAboveHz === null) markers.push({ f: w.spliceHz, label: `${w.name} splice`, color: WAY_COLOR[w.role] });
  });
  for (const a of result.angles) series.push({ label: `${a.deg > 0 ? "+" : ""}${a.deg}°`, color: "var(--muted)", y: inRoom(Float64Array.from(a.sum, dB)), thin: true, dash: Math.abs(a.deg) > 20 ? "2 3" : "6 3", noRank: true });
  if (props.targets && !oneWay) targetCurves(props.project, result).forEach((y, i) => series.push({ label: `${result.ways[i]!.name} target`, color: WAY_COLOR[result.ways[i]!.role], y: shift ? y.map((v) => v + shift) : y, dash: "6 4", thin: true, noRank: true }));
  if (props.overlay) {
    const c = props.overlay.curve;
    series.push({ label: props.overlay.name, color: "var(--warn)", y: Float64Array.from(interpLog(c.f, c.v, result.f)), dash: "4 3", noRank: true });
  }
  if (result.sum) series.push({ label: "Speaker", color: "var(--fg)", y: inRoom(Float64Array.from(result.sum, dB)) });
  const z = result.zin ? Float64Array.from(result.zin, (v) => Math.hypot(v.re, v.im)) : null;
  // Impedance phase (dashed, right scale −90…90° over the whole chart), as VituixCAD shows it.
  const zTop = z ? impedanceTop(cut(z)) : 0;
  const zSeries: Series[] = z ? [{ label: "Speaker", color: "var(--fg)", y: z }] : [];
  if (z && zPhase) zSeries.push({ label: "Phase", color: "var(--muted)", y: phaseOnScale(impedancePhase(result.zin!), zTop), dash: "5 3", thin: true, noRank: true });
  const zTicks = z && zPhase ? [-90, -45, 0, 45, 90].map((deg) => ({ value: ((deg + 90) / 180) * zTop, label: String(deg) })) : undefined;
  let zMin = Infinity;
  let zAt = 0;
  z?.forEach((v, k) => {
    if (result.f[k]! > (bassOnly ? BASS_BAND[0] : 20) && result.f[k]! < (bassOnly ? BASS_BAND[1] : 20000) && v < zMin) {
      zMin = v;
      zAt = result.f[k]!;
    }
  });
  // A hard load for the amplifier: low impedance at a large phase angle (EPDR below ~2 Ω).
  const hard = useKeptMemo(() => hardLoadOf(props.project, result), [result, props.project]);
  const top = series.length ? Math.max(...series.flatMap((s) => (s.y ? [...s.y.filter((v, k) => Number.isFinite(v) && result.f[k]! > 20 && result.f[k]! < 20000)] : []))) : 100;
  const yMin = Math.round(top / 6) * 6 - 42;
  const yMax = Math.round(top / 6) * 6 + 6;
  // Reverse-null check: each neighbour pair with the upper way flipped, at that pair's crossover point
  // in use. The levels' crossings are sorted and miss a pair whose curves never cross, so pair i
  // was checked at another pair's crossing ("Woofer – Mid at 50 Hz" with the point at 341 Hz, #1249).
  const nullRows = nulls ? reverseNulls(result.f, result.ways.map((w) => w.h), result.ways.length === props.project.speaker.ways.length ? crossoverPoints(props.project, result) : result.crossings) : [];
  // Each pair's flipped sum over the whole band (#1125): thin, dashed, the sum's colour, under the sum.
  const reversed: Series[] = nullRows.map((n) => ({
    label: `Reversed (${result.ways[n.lower]!.name.toLowerCase()} – ${result.ways[n.lower + 1]!.name.toLowerCase()})`,
    color: "var(--fg)",
    y: inRoom(Float64Array.from(n.sum, dB)),
    dash: "8 4",
    thin: true,
    noRank: true,
  }));
  const withNulls = reversed.length ? (result.sum ? [...series.slice(0, -1), ...reversed, series[series.length - 1]!] : [...series, ...reversed]) : series;
  // Phase on the same chart (dashed, its own scale on the right, in the lower half): each way's and the sum's.
  const shown = phase ? [...withNulls, ...phaseSeries.map((p) => ({ ...p, label: `${p.label} phase`, y: phaseOnDb(p.y!, yMin, yMax), dash: "5 3", thin: true, noRank: true }))] : withNulls;
  const phaseTicks = phase ? [-180, -90, 0, 90, 180].map((deg) => ({ value: yMin + ((deg + 180) / 360) * ((yMax - yMin) / 2), label: String(deg) })) : undefined;
  // Filter: what each driver gets from the amplifier input (input filters, network, level, polarity), −40…+10 dB.
  const F_MIN = -40, F_MAX = 10;
  const filterSeries: Series[] = [];
  if (!oneWay) {
    result.ways.forEach((w) => {
      if (!w.filter) return;
      const muted = props.silent.has(w.id);
      filterSeries.push({ label: w.name, color: WAY_COLOR[w.role], y: Float64Array.from(w.filter, dB), fade: muted, ...(muted ? { dash: "3 3" } : {}) });
    });
    if (props.targets) targetShapes(props.project, result).forEach((y, i) => filterSeries.push({ label: `${result.ways[i]!.name} target`, color: WAY_COLOR[result.ways[i]!.role], y, dash: "6 4", thin: true, noRank: true }));
    if (fPhase) result.ways.forEach((w) => {
      if (w.filter && !props.silent.has(w.id)) filterSeries.push({ label: `${w.name} phase`, color: WAY_COLOR[w.role], y: phaseOnDb(wrappedPhase(w.filter), F_MIN, F_MAX), dash: "5 3", thin: true, noRank: true });
    });
  }
  // Usage (#1012): once per session, when the Filter chart first comes into view.
  const hasFilter = filterSeries.length > 0;
  useEffect(() => {
    if (!hasFilter || filterSeen || typeof IntersectionObserver === "undefined") return;
    const el = document.querySelector('figure[data-chart="system-filter"]');
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (filterSeen || !es.some((e) => e.isIntersecting)) return;
      filterSeen = true;
      track("chart_viewed", { chart: "filter" });
      io.disconnect();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasFilter]);
  const filterTicks = fPhase ? [-180, -90, 0, 90, 180].map((deg) => ({ value: F_MIN + ((deg + 180) / 360) * ((F_MAX - F_MIN) / 2), label: String(deg) })) : undefined;
  // Six slots in VituixCAD's order (#1021); every title picks what its slot shows, on any screen.
  const available = availableSystemCharts({ filter: filterSeries.length > 0, excursion: props.excursion.some((e) => e.pctXmax), delay: gdSeries.length > 0, impedance: z !== null });
  const shownSlots = resolveSlots<SystemChartKey>(slots, available, SYSTEM_KEYS).slice(0, SYSTEM_SLOT_COUNT);
  const on = (k: SystemChartKey) => shownSlots.includes(k);
  // A chart in no slot (a phone tab) goes after the slotted ones.
  const slotOf = (k: SystemChartKey) => (on(k) ? shownSlots.indexOf(k) : SYSTEM_SLOT_COUNT);
  // Phones: the first slot's chart, then a tab for every other chart there is, one at a time, in the
  // menu's order (#1345 item 21): the title isn't a menu there, so every chart needs its tab.
  const [phoneTab, setPhoneTab] = useState<SystemChartKey | null>(null);
  const tabbed = SYSTEM_KEYS.filter((k) => available.has(k) && k !== shownSlots[0]);
  const phoneShown = phoneTab && tabbed.includes(phoneTab) ? phoneTab : tabbed[0];
  const visible = (k: SystemChartKey) => (props.phone ? k === shownSlots[0] || k === phoneShown : on(k));
  // A check's Show (Checks › "Show the impedance"): the chart on screen, then scrolled to once it's drawn.
  const asked = props.show?.chart;
  const ready = !!asked && available.has(asked);
  useEffect(() => {
    // Once per ask: System's charts drawn again later (another tab and back) don't jump.
    if (!asked || !ready || props.show!.n === shownAsk) return;
    const n = props.show!.n;
    if (!props.phone && !on(asked)) saveSlots(pickSlot(slots, shownSlots, shownSlots.length - 1, asked));
    if (props.phone && asked !== shownSlots[0]) setPhoneTab(asked);
    const id = Object.keys(CHART_KEY_OF).find((c) => CHART_KEY_OF[c] === asked);
    // The chart is drawn a moment later (the sums first): look for it a few times.
    let tries = 0;
    const timer = setInterval(() => {
      const el = id ? document.querySelector<HTMLElement>(`figure[data-chart="${id}"]`) : null;
      if (!el || el.hidden || !el.offsetHeight) {
        if (++tries > 50) clearInterval(timer);
        return;
      }
      clearInterval(timer);
      shownAsk = n;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("flash");
      void el.offsetWidth; // restart the animation
      el.classList.add("flash");
    }, 100);
    return () => clearInterval(timer);
  }, [props.show?.n, ready]);
  const chartName = (k: SystemChartKey) => SYSTEM_GROUPS.flatMap((g) => g.charts).find((c) => c.key === k)?.name ?? k;
  const titleMenu = (chartId: string, name: string) => {
    const key = CHART_KEY_OF[chartId];
    const i = key ? shownSlots.indexOf(key) : -1;
    // Phones pick the chart with the tabs, as the way tabs do: the title is plain text.
    if (i < 0 || props.phone) return <ChartTitleText name={(key && chartName(key)) || name} />;
    const items: MenuItem[] = SYSTEM_GROUPS.flatMap((g) => {
      const charts = g.charts.filter((c) => available.has(c.key));
      if (charts.length === 0) return [];
      return [
        { kind: "heading" as const, label: g.heading },
        ...charts.map((c) => {
          const j = shownSlots.indexOf(c.key);
          return {
            label: c.name,
            detail: c.unit || undefined,
            checked: j === i,
            description: j >= 0 && j !== i ? `Shown ${systemSlotPlace(j, props.perRow ?? 1)}: picking it swaps` : undefined,
            onSelect: () => {
              saveSlots(pickSlot<SystemChartKey>(slots, shownSlots, i, c.key));
              track("chart_viewed", { chart: SYSTEM_EVENT[c.key] });
            },
          };
        }),
      ];
    });
    const label = SYSTEM_GROUPS.flatMap((g) => g.charts).find((c) => c.key === key)?.name ?? name;
    return <ChartPick label={label} items={items} />;
  };
  // A hard load: the way loudest there is the likely cause.
  const hardWay = hardWayOf(result, hard);
  // The findings are Checks' (checksSystem.ts, #1182); their lines go under the charts they're about.
  const found = systemIssues({ project: props.project, result, excursion: props.excursion, level: props.level });
  const sumIssues = found.filter((i) => i.kind === "sum_dip");
  const coneIssues = found.filter((i) => i.kind === "xo_excursion" || i.kind === "xmax_ref");
  const lines = (list: Issue[], back?: CheckAction) => list.map((i) => <IssueLine key={i.id} id={i.id} {...(back ? { back } : {})} />);
  // The cone's lines go under the excursion chart when it's shown, else under the response.
  const coneHere = on("excursion") && props.excursion.some((e) => e.pctXmax);
  // A dip's "Show the response" would only come back here.
  const responseLines = [...lines(sumIssues, "show_system"), ...(coneHere ? [] : lines(coneIssues))];
  return (
    <div className="system-charts">
      {/* Findings go to Checks; their lines sit in the foot of the chart they're about, so they never
          push the charts down as they come and go (#1036 audit). */}
      <ChartTitleMenu.Provider value={titleMenu}>
      <div className={`system-grid${props.perRow === 2 ? " two" : ""}`}>
      <ChartCell slot={slotOf("schematic")} hidden={!visible("schematic")}>
        <SchematicChart project={props.project} result={result} head={titleMenu("system-schematic", "Schematic")} {...(props.onPart ? { onPart: props.onPart } : {})} />
      </ChartCell>
      <ChartCell slot={slotOf("response")} hidden={!visible("response")}>
        <LogChart
          title="Speaker response"
          shortTitle="Response"
          unit="dB"
          freq={freq}
          series={clip(shown)}
          spans={spans}
          markers={[...markers, ...result.crossings.map((f) => ({ f, label: "", color: "var(--muted)" }))]}
          yMin={yMin}
          yMax={yMax}
          yStep={6}
          {...(phaseTicks ? { rightTicks: phaseTicks } : {})}
          detail={`${props.level.text}, on the listening axis at ${result.listening.distance_m} m (scaled to 1 m)${lift ? (props.project.roomGain.mode === "car" ? ", in the car" : ", in the room") : ""}${phase ? ". Dashed in the lower half: phase in degrees (scale on the right)" : ""}`}
          foot={withLines(responseLines,
            nulls && nullRows.length ? (
              <div className="xo-nulls">
                <b>Reverse nulls</b> (the upper way of each pair flipped):
                <ul>
                  {nullRows.map((n) => {
                    const deep = n.depthDb <= -15;
                    return (
                      <li key={n.lower}>
                        {result.ways[n.lower]!.name} – {result.ways[n.lower + 1]!.name} at {kHz(n.hz)}: <b>{Math.round(n.depthDb)} dB</b>{" "}
                        {deep ? (
                          <Chip tone="accent">Phases track</Chip>
                        ) : (
                          <>
                            <Chip tone="warn">Shallow: check the offset or polarity</Chip>
                            {props.onShowOffset && (
                              <Button size="sm" variant="ghost" onClick={() => props.onShowOffset!(n.lower + 1)}>
                                Show
                              </Button>
                            )}
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : shallowNull !== undefined ? (
              <Hint>The reverse null at {kHz(shallowNull)} is shallow: the phases don't track there. Turn on Phase to see them.</Hint>
            ) : undefined,
          )}
          actions={
            // One joined pill of toggles (the Ways chart's Relative | dB SPL look), so they fit one line on a phone.
            <ToggleGroup
              label="Response chart options"
              items={[
                { key: "phase", label: "Phase", pressed: phase, ariaLabel: "Phase: each way's phase and the sum's, dashed under the curves", onToggle: () => { if (!phase) track("chart_option", { chart: "system_spl", option: "phase" }); setPhase(!phase); } },
                ...(oneWay
                  ? []
                  : [
                      { key: "nulls", label: "Reverse nulls", pressed: nulls, ariaLabel: "Reverse nulls: flip each tweeter in turn and list how deep the null goes", onToggle: () => { if (!nulls) track("chart_option", { chart: "system_spl", option: "nulls" }); setNulls(!nulls); } },
                      { key: "targets", label: "Targets", pressed: props.targets, ariaLabel: "Target slopes", onToggle: () => { if (!props.targets) track("chart_option", { chart: "system_spl", option: "targets" }); props.onTargets(!props.targets); } },
                    ]),
              ]}
            />
          }
          rowHeading="Way"
          noPeak
          chartId="system-spl"
        />
      </ChartCell>
      <ChartCell slot={slotOf("filter")} hidden={!visible("filter")}>
        {filterSeries.length > 0 && (
          <LogChart
            title="Filter"
            shortTitle="Filter"
            unit="dB"
            freq={freq}
            series={clip(filterSeries)}
            markers={result.crossings.map((f) => ({ f, label: "", color: "var(--muted)" }))}
            yMin={F_MIN}
            yMax={F_MAX}
            yStep={10}
            {...(filterTicks ? { rightTicks: filterTicks } : {})}
            detail={fPhase ? "What each driver gets from the amplifier. Dashed: phase in degrees (right)" : "What each driver gets from the amplifier, through its network"}
            actions={
              <span className="xo-chart-actions xo-chart-chips">
                <Chip pressed={fPhase} onClick={() => setFPhase(!fPhase)} label="Phase: each way's filter phase, dashed under the curves">
                  Phase
                </Chip>
              </span>
            }
            rowHeading="Way"
            noPeak
            chartId="system-filter"
          />
        )}
      </ChartCell>
      <ChartCell slot={slotOf("excursion")} hidden={!visible("excursion")}>
        {props.excursion.some((e) => e.pctXmax) && (() => {
          const shown = props.excursion.filter((e) => e.pctXmax);
          const k = props.level.xScale;
          // One way: the Woofer tab's unit (mm in the Settings units, peak / p-p / RMS, #791); several: % of each Xmax.
          const one = shown.length === 1 && oneWay;
          const ex = props.project.settings.excursion;
          const u = unitOf(props.project.settings.units, "mm");
          const mm = one ? excursionFactor(ex) * u.k : 1;
          const kind = ex === "pp" ? " p-p" : ex === "rms" ? " RMS" : "";
          const xmax = one ? shown[0]!.xmax_mm * mm : 100;
          const xmaxText = one ? `Xmax ${Number(xmax.toPrecision(3))} ${u.unit}${kind}` : "Xmax";
          return (
            <LogChart
              title="Cone excursion"
              shortTitle="Excursion"
              unit={one ? u.unit : "% Xmax"}
              freq={cut(shown[0]!.f, bandOn(shown[0]!.f))}
              series={clip(
                shown.map((e) => {
                  const w = result.ways.find((r) => r.id === e.id)!;
                  const y = one ? e.pctXmax!.map((v) => (v / 100) * e.xmax_mm * mm * k) : k === 1 ? e.pctXmax! : e.pctXmax!.map((v) => v * k);
                  return { label: w.name, color: WAY_COLOR[w.role], y, peakFrom: e.peakFrom };
                }),
                bandOn(shown[0]!.f),
              )}
              limits={[{ value: xmax, label: xmaxText, color: "var(--over)" }]}
              yMin={0}
              best="low"
              detail={`${props.level.text}, through each way's network${one ? "" : "; % of each driver's Xmax, so drivers share one scale"}`}
              rowHeading="Way"
              chartId="system-x"
              foot={coneIssues.length ? <Stack gap="1">{lines(coneIssues)}</Stack> : undefined}
            />
          );
        })()}
      </ChartCell>
      <ChartCell slot={slotOf("delay")} hidden={!visible("delay")}>
        {gdSeries.length > 0 && (
          <LogChart
            title="Group delay"
            shortTitle="Group delay"
            unit="ms"
            freq={freq}
            series={clip(gdSeries)}
            yMin={-2}
            yMax={groupDelayTop(Array.from(freq), clip(gdSeries).map((s) => s.y!))}
            rowHeading="Way"
            noPeak
            detail="How late each frequency arrives (the sum, and each way through its network)"
            chartId="system-gd"
          />
        )}
      </ChartCell>
      <ChartCell slot={slotOf("impedance")} hidden={!visible("impedance")}>
        {z && (
          <LogChart
            title="What the amplifier sees"
            shortTitle="Impedance"
            unit="Ω"
            freq={freq}
            series={clip(zSeries)}
            points={Number.isFinite(zMin) ? [{ f: zAt, y: zMin, color: "var(--warn)", label: `Minimum ${zMin.toFixed(1)} Ω` }] : []}
            yMin={0}
            {...(zTicks ? { yMax: zTop, rightTicks: zTicks, detail: "Dashed: phase in degrees (scale on the right)" } : {})}
            actions={
              <span className="xo-chart-actions xo-chart-chips">
                <Chip pressed={zPhase} onClick={() => setZPhase(!zPhase)} label="Phase: the impedance phase, dashed, scale on the right">
                  Phase
                </Chip>
              </span>
            }
            rowHeading="Curve"
            noPeak
            chartId="system-z"
            foot={hard && hard.epdr < 2 ? (
              <IssueLine id="hard_load">
                {hardWay >= 0 && props.onZobel && props.canZobel?.(hardWay) && (
                  <Button size="sm" onClick={() => props.onZobel!(hardWay)}>
                    Add a Zobel to the {result.ways[hardWay]!.name}
                  </Button>
                )}
              </IssueLine>
            ) : hard ? <small className="hint">Hardest point for the amplifier: EPDR {hard.epdr.toFixed(1)} Ω at {kHz(hard.hz)}.</small> : undefined}
          />
        )}
      </ChartCell>
      <ChartCell slot={slotOf("spin")} hidden={!visible("spin")}>
        {props.directivity("spin", !visible("spin"))}
      </ChartCell>
      <ChartCell slot={slotOf("dir_hor")} hidden={!visible("dir_hor")}>
        {props.directivity("hor", !visible("dir_hor"))}
      </ChartCell>
      <ChartCell slot={slotOf("dir_ver")} hidden={!visible("dir_ver")}>
        {props.directivity("ver", !visible("dir_ver"))}
      </ChartCell>
      <ChartCell slot={slotOf("off_axis")} hidden={!visible("off_axis")}>
        {props.directivity("off", !visible("off_axis"))}
      </ChartCell>
      {props.phone && (
        // After the first chart (the same order as its cell): the drive bar, then the chart tabs (#1345 items 21, 22).
        <div className="system-phone-bar">
          {props.phone.drive}
          {phoneShown && <TabRow<SystemChartKey> tabs={tabbed.map((k) => ({ id: k, label: chartName(k) }))} selected={phoneShown} onSelect={setPhoneTab} ariaLabel="Charts" className={props.phone.tabsClass} />}
        </div>
      )}
      </div>
      </ChartTitleMenu.Provider>
    </div>
  );
}

