import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IssueLine, IssueMark, useBoxIssueId, useHasIssue } from "./Checks.tsx";
import { Sparkle } from "./Logo.tsx";
import { bentLegs, insideOf, type BentLegs, type PortWall } from "./bentPort.ts";
import { SubmitPrContext } from "./submitContext.ts";
import {
  openBaffleFrequencies,
  openBaffleGeometry,
  portEffectiveLength,
  prAddedMassForFb,
  prFb,
  prFreeAirFs,
  prGroupsAddedMassForFb,
  prGroupsFb,
  portLengthForFb,
  sealedVolumeForAlignment,
  ventedFb,
  type AlignmentDriver,
  type Air,
  type SlotFold,
} from "@sbg/engine";
import { Choose, Fixed, Num } from "./components.tsx";
import { ObDiagram, obDimOf, type ObDim } from "./ObDiagram.tsx";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./iconPaths.ts";
import type { VentMove } from "./preview3d.ts";
import { ActionRow, Button, CardHead, Chip, collectHelp, Disclosure, Dot, FieldRow, type HelpEntry, HelpScope, HelpSheet, Hint, useCardHelp, InlineText, LinkRow, Menu, type MenuItem, type MenuOption, MenuSelect, MiniResponse, Notice, NoticeFold, RadioCards, Section, Segmented, Stack, Stepper, TextButton, ValueRow, HelpText } from "./ui/index.ts";
import { changedText, prModification, type DatabasePr } from "./driverOrigin.ts";
import { ModifiedLine } from "./ModifiedLine.tsx";
import { PassiveRadiatorBrowser } from "./Library.tsx";
import { loadPrChoice, type DbIndex } from "./library.ts";
import { PrTuning } from "./PrTuning.tsx";
import { CardItems } from "./cardItems.ts";
import { LineBody, type ImportedDriver } from "./LineBody.tsx";

/** What the volume calculator and build sheet need from a chosen PR. */
export interface PrPhysical {
  displacement_l?: number;
  cutout_mm?: number;
}
import { KIND_COLORS, KIND_LABEL, OB_FRAME, PORT_LIMIT, portOf, portRoom_cm, type PresetPreview } from "./sim.ts";
import { useUnits } from "./units.ts";
import { bandpassLossesFrom, NO_LOSS, qText } from "./state.ts";
import { alignmentHelp, flatPresetHelp, moreVentedFor, presetBoxFb, prTuning, roundVb_l, withPreset, ventedAlignmentFor, ventedPresetPatch, type PortPicker } from "./presets.ts";
import { chuffingFix, machText, shapeSwitchNote, SLOT_WALL_K, slotTuningRange, switchPortShape, throatSpeed } from "./ports.ts";
import { useNotify } from "./notify.ts";
import { burstHold, keepChamberPrsFb, keepChamberPrsOnEdit, keepPortFb, keepPortOnEdit, keepPrFb, keepPrOnEdit, keptNoteText, keptText, settleNote, tuneChamberPrs, tunePort, tunePr, type KeptNote, type KeptTuning, type TuningMiss } from "./keepTuning.ts";
import { PrFinder, type FinderContext } from "./PrFinder.tsx";
import { StuffingFields, type StuffingFitContext } from "./StuffingFields.tsx";
import { stuffFactor, stuffable, stuffingEffect, type StuffableKind, type Stuffing } from "./stuffing.ts";

/** The preset chip's label: which flat vented alignment this driver gets. */
const alignLabel = (a: AlignmentDriver | null, drivers: number) => {
  const v = a && ventedAlignmentFor(a, drivers);
  return v ? v.name : a?.style === "textbook" ? "QB3 / B4" : "QB3";
};
import type {
  BandpassDesign,
  BandpassLosses,
  BandpassOrder,
  ChamberLosses,
  ChamberOpening,
  DesignKind,
  DesignState,
  IbDesign,
  ObDesign,
  PortFields,
  PrDesign,
  PrGroupState,
  VentedDesign,
} from "./state.ts";
import { track } from "./telemetry.ts";
import { positionChoiceOf, positionPatch, type PositionChoice } from "./ventPlace.ts";

const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "–");
/** Up to one decimal, without a trailing ".0" (330, 18, 12.5). */
const short = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : "–");

interface CommonProps<D extends DesignState> {
  design: D;
  color: string;
  /** The volume the box acts as (the calculator's when linked, scaled by stuffing): for tuning and presets. */
  vb_l: number;
  /** Net volume as built (the calculator's when linked). */
  built_l: number;
  /** How many times bigger stuffing makes the box act (1 = none): presets divide their volume by it. */
  fill: number;
  linked: boolean;
  air: Air;
  /** Port end correction in use (System → Settings → Ports). */
  ec: number;
  /** Solved driver for alignment presets; null while parameters are incomplete. */
  align: AlignmentDriver | null;
  drivers: number;
  /** The volume calculator's outside depth when it's linked to this box (a port on the back is that far from the cone). */
  backDepth_cm: number | null;
  /** A design's response for the Preset picker's curves (null while the driver is incomplete). */
  preview?: (d: DesignState) => PresetPreview | null;
  /** The simulated summary (Fc, Qtc, Fb…), when there is one. */
  glance?: DesignGlance;
  onChange: (d: D) => void;
}

const PATH_HELP =
  "In front of the box (System → Settings → SPL), a port further away arrives later and adds up differently with the cone; from radiated power it's how far apart the two are, as Hornresp's Acoustic Path Length. It shows above about c / (4 × distance): 20 cm → about 430 Hz on axis, a little lower in phase and group delay.";

/** Where a box's port or passive radiators sit relative to the cone: next to it, on the back, on the sides, or a set distance away. */
function VentPosition(p: { d: DesignState; what: "port" | "PRs"; backDepth_cm: number | null; ctx?: PortContext; onChange: (patch: Pick<VentedDesign, "vent" | "ventAt" | "ventDistance_cm">) => void; /** The fit notice under Position (the PR card puts it below PR parameters, #1345 item 50). */ moveNotice?: boolean }) {
  const value = positionChoiceOf(p.d);
  const distance_cm = p.d.kind === "vented" || p.d.kind === "pr" ? p.d.ventDistance_cm : undefined;
  const back = p.backDepth_cm !== null ? ` · ${Math.round(p.backDepth_cm)} cm further` : "";
  const side = p.backDepth_cm !== null ? ` · ${Math.round(p.backDepth_cm / 2)} cm further` : "";
  const notice = p.moveNotice !== false && <VentMoveNotice d={p.d} what={p.what} ctx={p.ctx} onChange={p.onChange} />;
  // The box in the speaker: placed in Build (D5); here its place as text, and a typed distance as the override.
  if (p.ctx?.placed) {
    return (
      <div data-help={`Where the ${p.what} sit${p.what === "port" ? "s" : ""}: this box is in the speaker, so Build places them (wall and position). Further away by… types a distance the charts use instead. ${PATH_HELP}`} data-help-title="Position">
        <ValueRow label="Position">
          <TextButton onClick={() => p.ctx?.openBuild?.()}>{`${p.ctx.placed} ›`}</TextButton>
        </ValueRow>
        <Hint align="end">Placed in Build</Hint>
        {value === "custom" ? (
          <>
            <Num label="Distance" q="len" value={distance_cm ?? 0} min={0} title={`How far the ${p.what} ${p.what === "port" ? "is" : "are"} from the cone: the charts use this instead of the placement. ${PATH_HELP}`} onChange={(x) => p.onChange(positionPatch(p.d, "custom", x))} />
            <ActionRow>
              <Button variant="ghost" size="sm" onClick={() => p.onChange({ ventAt: undefined })}>
                Use the placement
              </Button>
            </ActionRow>
          </>
        ) : (
          <LinkRow>
            <Button variant="ghost" size="sm" onClick={() => p.onChange(positionPatch(p.d, "custom", Math.max(1, Math.round(distance_cm ?? 30))))}>
              Further away by…
            </Button>
          </LinkRow>
        )}
      </div>
    );
  }
  return (
    <>
      <Choose<PositionChoice>
        label="Position"
        help={`Where the ${p.what} sit${p.what === "port" ? "s" : ""} relative to the driver. ${PATH_HELP}`}
        value={value}
        options={[
          { value: "front", label: "Beside driver", short: "Beside", description: "On the front baffle, next to the cone" },
          { value: "back", label: "On the back", description: `On the rear panel${back}` },
          { value: "sides", label: "Both sides", description: `Split left and right, mirrored${side}` },
          { value: "custom", label: "Further away by…", description: "Your own distance from the cone" },
        ]}
        onChange={(at) => p.onChange(positionPatch(p.d, at, at === "custom" ? (distance_cm ?? (p.backDepth_cm !== null ? Math.round(p.backDepth_cm) : 30)) : undefined))}
      />
      {value === "custom" ? (
        <Num label="Distance" q="len" value={distance_cm ?? 0} min={0} title={`How far the ${p.what} ${p.what === "port" ? "is" : "are"} from the cone. ${PATH_HELP}`} onChange={(x) => p.onChange(positionPatch(p.d, "custom", x))} />
      ) : (value === "back" || value === "sides") && p.backDepth_cm === null ? (
        <p className="hint">Link the volume calculator (box or wedge) to this design for its depth, or use “Further away by…”. Until then it counts as next to the driver.</p>
      ) : undefined}
      {notice}
    </>
  );
}

/** Build puts the port or PRs on another wall (they don't fit this one): say so, and offer that Position (#901). */
function VentMoveNotice(p: { d: DesignState; what: "port" | "PRs"; ctx?: PortContext; onChange: (patch: Pick<VentedDesign, "vent" | "ventAt" | "ventDistance_cm">) => void }) {
  const value = positionChoiceOf(p.d);
  const { unit } = useUnits();
  const move = value === "custom" || p.ctx?.placed ? null : (p.ctx?.ventMove ?? null);
  if (!move) return null;
  // The cut list only moves holes to the front, the back or both sides.
  const moveTo: PositionChoice = move.to === "side" ? "sides" : move.to === "back" ? "back" : "front";
  const moveTitle = moveTo === "front" ? "Beside driver" : moveTo === "back" ? "On the back" : "Both sides";
  const size = p.ctx?.cabinet_cm?.length === 3 ? ` (${p.ctx.cabinet_cm.map((x) => (x * unit("len").k).toFixed(0)).join(" × ")} ${unit("len").unit})` : "";
  const subject = p.what === "port" ? (move.count > 1 ? "The ports don't" : "The port doesn't") : move.count > 1 ? "The passive radiators don't" : "The passive radiator doesn't";
  return (
    <Notice
      tone="info"
      actions={
        <Button variant="ghost" size="sm" title={`Set Position to “${moveTitle}”, so the box asks for where Build puts them. ${PATH_HELP}`} onClick={() => p.onChange(positionPatch(p.d, moveTo))}>
          Use “{moveTitle}”
        </Button>
      }
    >
      {subject} fit {move.from} in {p.ctx?.own_cm ? "the cabinet Build would size for this box" : "this cabinet"}
      {size}: Build puts {move.where.replace(/^on the left side$/, "it on the left side").replace(/^on the (front|back)$/, (p.what === "port" && move.count === 1 ? "it" : "them") + " on the $1")}.
    </Notice>
  );
}

/** The volume to build for a preset's (acting) volume, to 0.1 L (never 0, #1799). */
const toBuilt = (acting: number, fill: number) => roundVb_l(acting / fill);

const LINKED_NOTE = "Presets change the box volume, so they're off while the volume calculator feeds this design.";

/**
 * One preset: its name, what it is, the box it gives (null: it can't be reached), and how to apply
 * it. The box is worked out when it's first asked for (as the list opens): a ported preset whose
 * port doesn't fit simulates every port it could take instead, too much for every render (#1213).
 */
interface PresetOption {
  name: string;
  help: string;
  design: () => DesignState | null;
  /** Its tuning (ported and PR boxes). */
  fb?: number;
  apply: () => void;
}

/** Each preset in a line, for the picker (the long texts stay in the row's help). */
const PRESET_LINE: Record<string, string> = {
  "Qtc 0.5": "Critically damped: best transients, gentle roll-off",
  "Qtc 0.577": "Bessel: flattest group delay",
  "Qtc 0.707": "Butterworth: flattest response, smallest box for the extension",
  QB3: "Flat: the usual vented box for this driver",
  B4: "Butterworth: flat, the textbook vented box",
  Keele: "Flat, for drivers of Qts 0.38–0.6 (Keele)",
  SC4: "Sub-Chebyshev: about QB3's size, tuned lower, gentler roll-off",
  C4: "Chebyshev: a little ripple for a little more extension",
  SBB4: "Sub-boom box: tuned to Fs; gentle roll-off, good transients",
  BB4: "Boom box: tuned to Fs; a peak before the roll-off",
  SQB3: "Super QB3: QB3 carried past B4; a peak before the roll-off",
};
/** A value worked out on first use and kept. */
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}
const lineOf = (o: PresetOption) => PRESET_LINE[o.name] ?? o.help.split(/(?<=[.:]) /)[0]!;

/**
 * The box's presets, first in the card: a picker that looks like a field, showing the one it was
 * last sized with ("Custom" after a hand edit). Its list gives each preset's box, F3, a line on what
 * it is and its response for this driver (worked out as the list opens).
 */
function PresetRow(props: { current?: string; options: PresetOption[]; disabled?: boolean; note?: string; color: string; preview?: (d: DesignState) => PresetPreview | null }) {
  const { fmtVb } = useUnits();
  const [previews, setPreviews] = useState<(PresetPreview | null)[]>([]);
  const known = props.options.some((o) => o.name === props.current);
  // One line per preset in the help sheet (T-030).
  const help = props.note ?? props.options.map((o) => `${o.name}: ${o.help}`).join("\n");
  const off = props.disabled || props.options.length === 0;
  const options = () =>
    props.options.map((o, i) => {
      const pv = previews[i];
      const design = o.design();
      const nums = design ? [fmtVb(builtOf(design)), o.fb ? `${o.fb.toFixed(1)} Hz` : "", pv?.f3 ? `F3 ${pv.f3.toFixed(0)} Hz` : ""].filter(Boolean).join(" · ") : "Can't be reached";
      return {
        value: o.name,
        label: o.name,
        detail: nums,
        description: lineOf(o),
        icon: pv ? <MiniResponse freq={pv.freq} db={pv.db} color={props.color} /> : <span className="ui-mini-response" aria-hidden="true" />,
      };
    });
  return (
    <FieldRow label="Preset" help={help}>
      {() => (
        <MenuSelect
          label="Preset"
          pinned
          align="end"
          value={props.current ?? ""}
          display={known ? props.current! : off && props.note ? "Off (linked)" : "Custom"}
          disabled={off}
          helpOptions={false}
          repick
          options={options}
          onChange={(name) => props.options.find((o) => o.name === name)?.apply()}
          footer="Change Vb or the port by hand and it reads Custom."
          onOpen={() =>
            setPreviews(
              props.options.map((o) => {
                const design = o.design();
                return design && props.preview ? props.preview(design) : null;
              }),
            )
          }
        />
      )}
    </FieldRow>
  );
}

/** A design's net volume as built (a bandpass's rear chamber). */
const builtOf = (d: DesignState) => ("vb_l" in d ? d.vb_l : 0);

/** A folded card's one-line summary: its size and tuning, F3 and how many limits it's over. */
export interface DesignGlance {
  vb_l: number;
  fb?: number;
  /** Sealed boxes: the simulated system resonance and Q (with Rg and the box's losses, as the charts). */
  fc?: number;
  qtc?: number;
  f3: number | null;
  over: number;
  /** Open baffle: path D, dipole peak, first null, frame resonance (from the simulation, as the charts). */
  ob?: { d_m: number; fPeak: number; fNull: number; fQuarter: number | null };
}

/**
 * What the head's subtitle says of an open box: its type, unless the name already says it
 * ("Ported 2" needs no "Ported" under it), and the preset it was last sized with.
 */
const kindLine = (d: DesignState) =>
  // A line's preset shows in its Preset field, not in the card's line (#1345 item 54).
  [d.name.toLowerCase().startsWith(KIND_LABEL[d.kind].toLowerCase()) ? null : KIND_LABEL[d.kind], d.kind === "line" ? null : d.preset].filter(Boolean).join(" · ");

/** "40 L" for "40.0 L": a folded card's summary drops a whole number's ".0". */
const trim0 = (s: string) => s.replace(/(\d)\.0(?=\s|$)/g, "$1");

/**
 * Card shell shared by all design types, on a `CardHead`: the colour dot (shows or hides it on the
 * charts), the editable name over a subtitle (the type and preset, or a folded box's one-line
 * summary), the box-in-the-speaker toggle, a ⋯ menu, and the fold chevron.
 */
function DesignShell(props: {
  design: DesignState;
  color: string;
  canDelete: boolean;
  folded: boolean;
  onFold: (folded: boolean) => void;
  glance?: DesignGlance;
  linked: boolean;
  onChange: (patch: Partial<DesignState>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDimensions?: () => void;
  onUnlink?: () => void;
  /** In a multi-way speaker: whether this is the box the way puts in the speaker, and how to pick it. */
  speaker?: { inSpeaker: boolean; onUse: () => void };
  children: ReactNode;
}) {
  const d = props.design;
  const { fmtVb } = useUnits();
  const g = props.glance;
  const open = d.on && !props.folded;
  const card = useRef<HTMLElement>(null);
  // ⋯ › Help: the whole card, each fold row under its title (#1345 items 30, 35).
  const help = useCardHelp({ root: card, title: d.name || "This box", icon: KIND_ICON[d.kind] });
  // Items the card's body adds (Find best tuning…): before Help.
  const own = useRef<MenuItem[]>([]);
  const items = (): MenuItem[] => {
    const helpItem = open ? help.item() : null;
    return [
    { label: "Duplicate", icon: <Icon name="copy" />, onSelect: props.onDuplicate },
    ...(props.onDimensions
      ? [{ label: props.linked ? "Edit dimensions…" : d.kind === "bandpass" ? "Rear chamber from dimensions…" : "Size from dimensions…", icon: <Icon name="ruler" />, onSelect: props.onDimensions }]
      : []),
    ...(props.linked && props.onUnlink ? [{ label: "Unlink from dimensions", icon: <Icon name="unlink" />, onSelect: props.onUnlink }] : []),
    ...(open ? own.current : []),
    ...(helpItem ? [{ ...helpItem, icon: <Icon name="info" /> }] : []),
    ...(props.canDelete ? [{ kind: "separator" as const }, { label: "Delete", icon: <Icon name="trash" />, onSelect: props.onDelete }] : []),
    ];
  };
  return (
    <section ref={card} className="ui-card bx-card" data-design={d.id} data-kind={d.kind} data-off={d.on ? undefined : true}>
      <CardHead
        className="bx-head"
        lead={
          <Dot
            color={props.color}
            size="md"
            on={d.on}
            onToggle={() => props.onChange({ on: !d.on })}
            label={`Show ${d.name} on the charts`}
            title={d.on ? "Showing on the charts: click to hide" : "Hidden from the charts: click to show"}
          />
        }
        title={
          <InlineText
            data-help-title="Design name"
            data-help="Name this design: it labels its curves on every chart. Duplicate a design to compare a variation side by side."
            value={d.name}
            aria-label="Design name"
            onChange={(e) => props.onChange({ name: e.currentTarget.value })}
          />
        }
        sub={
          d.on && props.folded && g ? (
            <>
              {trim0(d.kind === "ib" && d.rear === "open" ? "Open rear" : d.kind === "ob" ? OB_FRAME[d.frame] : fmtVb(g.vb_l, 1))}
              {g.fb ? ` · Fb ${trim0(`${g.fb.toFixed(1)} Hz`)}` : ""}
              {g.f3 === null ? " · F3 –" : ` · F3 ${g.f3.toFixed(0)} Hz`}
              {" · "}
              {g.over > 0 ? <span className="bx-over">⚠ {g.over} over</span> : <span className="bx-ok">OK</span>}
            </>
          ) : (
            [kindLine(d), d.on ? "" : "Hidden from the charts"].filter(Boolean).join(" · ") || undefined
          )
        }
        actions={
          <>
            {/* The box in the speaker says so in words; the others keep the icon that puts them in it. */}
            {/* A hidden box can still be the one in the speaker (#1293 item 3): the chip says so too. */}
            {props.speaker && props.speaker.inSpeaker && (
              <Chip tone="accent" className="bx-speaker">
                In the speaker
              </Chip>
            )}
            {props.speaker && d.on && !props.speaker.inSpeaker && (
              <Button
                variant="ghost"
                icon="toSpeaker"
                className="bx-speaker"
                label="Use this box in the speaker"
                title="Use this box in the speaker"
                onClick={props.speaker.onUse}
              />
            )}
            <Menu label={`More for ${d.name}`} icon="more" iconOnly align="end" items={items} />
          </>
        }
        fold={{ open, onToggle: () => props.onFold(!props.folded), label: props.folded ? `Open ${d.name}` : `Fold ${d.name}`, disabled: !d.on }}
      />
      <CardItems.Provider value={own}>
        <HelpScope.Provider value>{open && props.children}</HelpScope.Provider>
      </CardItems.Provider>
      {help.sheet}
    </section>
  );
}

/** How many times bigger the box acts than it's built (stuffing, Qa): a typed Vb times this is the volume that tunes. */
const actingOf = (p: { vb_l: number; built_l: number }) => (p.built_l > 0 ? p.vb_l / p.built_l : 1);

function VbField(props: { vb_l: number; value: number; linked: boolean; label?: string; onChange: (v: number) => void }) {
  const { fmtVb } = useUnits();
  const label = props.label ?? "Vb";
  return props.linked ? (
    <Fixed label={label} value={fmtVb(props.vb_l)} title="From the volume calculator" />
  ) : (
    <Num help="Net internal air volume of the box (after the driver, port and bracing)." label={label} q="vol" value={props.value} onChange={props.onChange} />
  );
}

/** What the Fb field says when a typed tuning can't be reached: a bold line, why, and the field that fixes it. */
interface FbMiss {
  title: string;
  text: string;
  fix?: string;
}

/**
 * The box's tuning, typed: Enter or leaving the box sets it (the port re-cut, or the PRs' added
 * mass re-set). One that can't be reached turns the box red with why under it, and nothing changes.
 */
function FbField(props: {
  label?: string;
  fb: number;
  help: string;
  boxType: DesignKind;
  /** Sets this tuning, or says why it can't. */
  onSet: (fb: number) => FbMiss | null;
  /** The message went away (the tuning moved, by this field or another edit). */
  onClear?: () => void;
  action?: ReactNode;
}) {
  const [miss, setMiss] = useState<FbMiss | null>(null);
  const now = Math.round(props.fb * 10) / 10;
  useEffect(() => {
    setMiss(null);
    props.onClear?.();
  }, [now]);
  return (
    <>
      <Num
        label={props.label ?? "Fb"}
        unit="Hz"
        value={now}
        min={1}
        commit="done"
        invalid={miss !== null}
        help={props.help}
        action={props.action}
        onChange={(x) => {
          const m = props.onSet(x);
          setMiss(m);
          if (!m) track("tuning_set", { via: "field", box_type: props.boxType });
        }}
      />
      {miss && (
        <Notice
          tone="warn"
          actions={
            miss.fix && (
              <Button variant="ghost" size="sm" onClick={(e) => focusFieldAfter(e.currentTarget, miss.fix!)}>
                Change {miss.fix} →
              </Button>
            )
          }
        >
          <b>{miss.title}</b> {miss.text}
        </Notice>
      )}
    </>
  );
}

/** Opens the section holding the field with this label (in `from`'s own section, else the first after it in its card) and puts the cursor in it. */
function focusFieldAfter(from: HTMLElement, label: string) {
  const card = from.closest(".ui-card");
  if (!card) return;
  const find = (root: Element) => [...root.querySelectorAll(".ui-field-label")].filter((x) => x.textContent === label);
  // A bandpass chamber's own port (same section) first, then the first one after the Fb field.
  const section = from.closest(".ui-section-body");
  const labels = find(card);
  const after = (section && find(section).at(-1)) || labels.find((x) => from.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) || labels[0];
  const input = after?.parentElement?.querySelector("input");
  if (!input) return;
  for (let d = input.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  input.scrollIntoView({ block: "center", behavior: "smooth" });
  input.focus({ preventScroll: true });
  input.select();
}

const FB_HELP_PORT =
  "The box's tuning. Type one and the port length is cut for it. A new Vb keeps the tuning (the port is re-cut); changing the port's size, length or count moves it.";
const FB_HELP_PR =
  "The box's tuning. Type one and the PRs' added mass is set for it. A new Vb keeps the tuning (the mass is re-set); changing the PRs or their mass moves it.";

/** Why a port can't reach a typed tuning, in the Fb field's words. */
function portMissText(v: PortFields, x: number, miss: TuningMiss, fb: number, fmt: ReturnType<typeof useUnits>["fmt"]): FbMiss {
  const slot = v.shape === "slot";
  const many = v.count > 1;
  // "30 × 6 cm slot", "7.5 cm round": one unit, no trailing ".0".
  const len = (x: number) => fmt(x, "len").replace(/\.0(?=\s|$)/, "");
  const size = slot ? `${len(v.slotWidth_cm).replace(/\s+\S+$/, "")} × ${len(v.slotHeight_cm)} slot` : `${len(v.diameter_cm)} round`;
  const what = many ? `the ports (${v.count} × ${size}${slot ? "s" : ""})` : `the port (${slot ? "a " : ""}${size})`;
  const max = miss.why === "too-short" ? miss.max : fb;
  const shortest = miss.why === "too-short" ? fmt(miss.minLength_cm, "len") : "";
  return {
    title: `The port${many ? "s" : ""} can't reach ${x} Hz.`,
    text: `Even at ${many ? "their" : "its"} shortest (${shortest}), ${what} tune${many ? "" : "s"} the box to ${f1(max)} Hz at most. Make the ${slot ? "slot" : "port"}${many ? "s" : ""} smaller, or type a lower tuning. Fb stays ${f1(fb)} Hz.`,
    fix: slot ? "Width" : "Port Ø",
  };
}

/** Why PRs can't reach a typed tuning, in the Fb field's words. `group`: the mixed-PR group the mass goes on. */
function prMissText(x: number, miss: TuningMiss, fb: number, group: number | null): FbMiss {
  const on = group !== null ? ` on group ${group + 1}` : "";
  const text =
    miss.why === "no-mass"
      ? `With no added mass${on} they tune the box to ${f1(miss.max)} Hz at most. Use lighter or stiffer PRs, fewer of them, or a smaller box, or type a lower tuning.`
      : group !== null
        ? `Past a point, more mass on group ${group + 1} only stops those PRs moving and the other groups set the tuning. Add mass to another group, use fewer PRs, or a bigger box.`
        : "No added mass brings these PRs down that far. Use fewer PRs or a bigger box, or type a higher tuning.";
  return { title: `The PRs can't reach ${x} Hz.`, text: `${text} Fb stays ${f1(fb)} Hz.` };
}

/** Mixed PRs: which group Set mass puts the added mass on (the others keep theirs). */
function MassGroupSelect(props: { count: number; value: number; onChange: (i: number) => void }) {
  return (
    <Choose<number>
      label="Add mass to"
      help="With several kinds of PR, Set mass changes the added mass on this group only; the other groups keep theirs."
      helpOptions={false}
      value={props.value}
      options={Array.from({ length: props.count }, (_, i) => ({ value: i, label: `Group ${i + 1}` }))}
      onChange={props.onChange}
    />
  );
}

/** The PR section's one line: "EX10-PR × 2 · +100 g", or each group's "EX10-PR × 2 · EX12-PR × 1". */
function prSectionValue(pr: PrDesign): string {
  if (pr.extra.length === 0) return `${prShort(pr.prName)} × ${pr.count}${pr.addedMass_g > 0 ? ` · +${short(pr.addedMass_g)} g` : ""}`;
  return [pr, ...pr.extra].map((g) => `${prShort(g.prName)} × ${g.count}`).join(" · ");
}

function SealedBody(p: CommonProps<DesignState & { kind: "sealed" }>) {
  const [msg, setMsg] = useState("");
  /** The box a Qtc preset gives, or null when this driver's Qts is already above it. */
  const make = (qtc: number) => {
    const vb = p.align ? sealedVolumeForAlignment(p.align, qtc, p.drivers) : null;
    return vb === null ? null : { ...p.design, vb_l: toBuilt(vb, p.fill), ...withPreset(p.design.name, `Qtc ${qtc}`) };
  };
  const apply = (qtc: number) => {
    const next = make(qtc);
    if (!next) return setMsg(`This driver's Qts is already above ${qtc}; no sealed box can reach it.`);
    setMsg("");
    p.onChange(next);
  };
  const usable = !!p.align && !p.linked;
  return (
    <div className="bx-body">
      <PresetRow
        current={p.design.preset}
        disabled={!usable}
        note={p.linked ? LINKED_NOTE : undefined}
        color={p.color}
        preview={p.preview}
        options={usable ? [0.5, 0.577, 0.707].map((q) => ({ name: `Qtc ${q}`, help: QTC_TITLES[q]!, design: once(() => make(q)), apply: () => apply(q) })) : []}
      />
      <VbField vb_l={p.built_l} value={p.design.vb_l} linked={p.linked} onChange={(vb_l) => p.onChange({ ...p.design, vb_l, preset: undefined })} />
      <SealedReadouts align={p.align} drivers={p.drivers} vb_l={p.vb_l} glance={p.glance} />
      {msg && <Notice tone="warn">{msg}</Notice>}
    </div>
  );
}

/**
 * What a sealed box does to the driver: its resonance and Q against the driver's own, and how
 * big the box is next to Vas. From about 10 × Vas the air barely springs the cone (Qtc within
 * 5 % of Qts): the box acts as an infinite baffle.
 */
function SealedReadouts(p: { align: AlignmentDriver | null; drivers: number; vb_l: number; glance?: DesignGlance; rear?: IbDesign["rear"] }) {
  const fc = p.glance?.fc;
  const qtc = p.glance?.qtc;
  if (fc === undefined || qtc === undefined) return null;
  const qts = p.align ? (p.align.qms * p.align.qes) / (p.align.qms + p.align.qes) : null;
  const vas = p.align ? p.align.vas_l * p.drivers : null;
  if (p.rear) return <IbReadouts fc={fc} qtc={qtc} qts={qts} fs={p.align?.fs ?? null} vas={vas} drivers={p.drivers} rear={p.rear} vb_l={p.vb_l} />;
  const ratio = vas && p.vb_l > 0 ? p.vb_l / vas : null;
  const rise = qts ? Math.round((qtc / qts - 1) * 100) : null;
  return (
    <>
      <Fixed
        label="Fc"
        unit="Hz"
        value={f1(fc)}
        help={`The box's resonance: the driver's Fs${p.align ? ` (${f1(p.align.fs)} Hz)` : ""} raised by the box's air spring. The response is down by 20·log(Qtc) dB here.`}
      />
      <Fixed
        label="Qtc"
        value={qtc.toFixed(2)}
        note={qts !== null && rise !== null ? `(Qts ${qts.toFixed(2)}${rise > 0 ? `, +${rise} %` : ""})` : undefined}
        help="The box's total Q, as the charts have it (with the amplifier's source resistance and the box losses). A smaller box raises it above the driver's Qts; 0.5–0.71 is the usual range."
      />
      {ratio !== null && (
        <Fixed
          label="Vb ÷ Vas"
          value={`${ratio < 10 ? ratio.toFixed(2) : ratio.toFixed(0)} ×`}
          help={`The box's volume over the drivers' Vas${p.drivers > 1 ? ` (${p.drivers} drivers: ${f1(vas!)} L)` : ""}. Qtc rises above Qts by √(1 + Vas ÷ Vb): 4 × Vas → +12 %, 10 × → +5 %, 25 × → +2 %.`}
        />
      )}
      {ratio !== null && ratio >= 10 && <p className="hint">At {ratio.toFixed(0)} × Vas the box barely springs the cone: it acts as an infinite baffle (Fc ≈ Fs, Qtc ≈ Qts). The box leak (System → Settings → Simulation → Box → Leak Ql) counts as a gap into the room: for an attic-sized space behind the driver, clear it.</p>}
    </>
  );
}

/** An infinite baffle's readouts: Fc and Qtc against the driver's, and for a closed space how big it is next to Vas. */
function IbReadouts(p: { fc: number; qtc: number; qts: number | null; fs: number | null; vas: number | null; drivers: number; rear: IbDesign["rear"]; vb_l: number }) {
  const rise = p.qts ? Math.round((p.qtc / p.qts - 1) * 100) : null;
  const ratio = p.rear === "space" && p.vas && p.vb_l > 0 ? p.vb_l / p.vas : null;
  return (
    <>
      <Fixed
        label="Fc"
        unit="Hz"
        value={f1(p.fc)}
        help={
          p.rear === "open"
            ? `With an open rear the system resonates at the driver's own Fs${p.fs ? ` (${f1(p.fs)} Hz)` : ""}.`
            : `The driver's Fs${p.fs ? ` (${f1(p.fs)} Hz)` : ""} raised a little by the rear space's air spring.`
        }
      />
      {/* An open rear has no air spring: the driver's own Qts, alone (T-048). */}
      <Fixed
        label={p.rear === "open" && p.qts !== null ? "Qts" : "Qtc"}
        value={(p.rear === "open" && p.qts !== null ? p.qts : p.qtc).toFixed(2)}
        note={p.rear !== "open" && p.qts !== null && rise !== null ? `(Qts ${p.qts.toFixed(2)}${rise > 0 ? `, +${rise} %` : ""})` : undefined}
        help="The total Q as the charts have it (with the amplifier's source resistance). With an open rear it is the driver's own Qts; a closed space raises it a little. Under about 0.5 the bass rolls off early: EQ (a low shelf or Linkwitz Transform) brings it back."
      />
      {ratio !== null && (
        <Fixed
          label="Rear ÷ Vas"
          value={`${ratio < 10 ? ratio.toFixed(2) : ratio.toFixed(0)} ×`}
          help={`The rear space over the drivers' Vas${p.drivers > 1 ? ` (${p.drivers} drivers: ${f1(p.vas!)} L)` : ""}. From about 10 × it barely springs the cone (Qtc within 5 % of Qts).`}
        />
      )}
      <HelpText text="Keep the rear space sealed off from the room you listen in: sound coming back through doors or vents cancels the bass." />
    </>
  );
}

/** Infinite baffle: what's behind the wall (open, or a closed space of some volume), then the readouts. */
function IbBody(p: CommonProps<IbDesign>) {
  return (
    <div className="bx-body">
      <Choose<IbDesign["rear"]>
        label="Rear space"
        value={p.design.rear}
        options={[
          { value: "open", label: "Open", description: "Attic, garage or outdoors: too big to spring the cone (a true infinite baffle)", tag: "Default" },
          { value: "space", label: "Closed space", description: "A room, cupboard or car boot behind the baffle: springs the cone like a very big sealed box" },
        ]}
        onChange={(rear) => p.onChange({ ...p.design, rear })}
      />
      {p.design.rear === "space" && (
        <Num
          help="Air volume of the space behind the baffle (a room: length × width × height). Its leak (System → Settings → Simulation → Box → Leak Ql) goes out of that space, never into the room you listen in."
          label="Volume"
          q="vol"
          value={p.design.vb_l}
          onChange={(vb_l) => p.onChange({ ...p.design, vb_l })}
        />
      )}
      <SealedReadouts align={p.align} drivers={p.drivers} vb_l={p.vb_l} glance={p.glance} rear={p.design.rear} />
    </div>
  );
}

/** An open baffle's front-to-rear path and the frequencies it sets, from the engine (null while the sizes don't make a board). */
function obFrequencies(d: ObDesign, air: Air, sd_cm2: number) {
  try {
    return openBaffleFrequencies({ kind: "open-baffle", frame: d.frame, w_cm: d.w_cm, h_cm: d.h_cm, x_cm: d.x_cm, y_cm: d.y_cm, t_cm: d.t_cm, depth_cm: d.depth_cm }, air, sd_cm2 / 1e4);
  } catch {
    return null;
  }
}

/** Whether the sizes make a board or frame the engine takes (a quick check, no model built). */
function obFits(d: ObDesign): boolean {
  try {
    openBaffleGeometry({ kind: "open-baffle", frame: d.frame, w_cm: d.w_cm, h_cm: d.h_cm, x_cm: d.x_cm, y_cm: d.y_cm, t_cm: d.t_cm, depth_cm: d.depth_cm });
    return true;
  } catch {
    return false;
  }
}

/** Open baffle: the frame, the board's size and the driver's place on it, then the dipole's frequencies. */
function ObBody(p: CommonProps<ObDesign> & { sd_cm2?: number | null; onDipoleEq?: () => void }) {
  const d = p.design;
  const [focus, setFocus] = useState<ObDim | null>(null);
  const set = (patch: Partial<ObDesign>) => p.onChange({ ...d, ...patch });
  const framed = d.frame !== "flat";
  // A frame's model takes a moment to build: its numbers come with the charts' run (in the worker).
  const fr = framed ? (p.glance?.ob ?? null) : obFrequencies(d, p.air, p.sd_cm2 ?? 0);
  const pending = framed && !fr && obFits(d);
  return (
    <div className="bx-body" onFocusCapture={(e) => setFocus(obDimOf(e))} onBlurCapture={() => setFocus(null)}>
      <Choose<ObDesign["frame"]>
        label="Frame"
        value={d.frame}
        options={[
          { value: "flat", label: "Flat board", description: "A plain board with the driver's back open to the room", tag: "usual" },
          { value: "h", label: "H-frame", description: "The board mid-way in a frame open front and back: more bass, with a duct resonance to keep above the crossover" },
          { value: "u", label: "U-frame", description: "The board at the front, the frame open at the back: the most bass for its depth" },
        ]}
        onChange={(frame) => set({ frame })}
      />
      <ObDiagram d={d} sd_cm2={p.sd_cm2} focus={focus} />
      <Num help="Outside width of the board (or frame). A wider board lowers the dipole peak and gives more bass; on a tall board the width matters far more than the height." label="Width" q="len" value={d.w_cm} onChange={(w_cm) => set({ w_cm, x_cm: Math.min(d.x_cm, w_cm * 0.99) })} />
      <Num help="Outside height of the board (or frame)." label="Height" q="len" value={d.h_cm} onChange={(h_cm) => set({ h_cm, y_cm: Math.min(d.y_cm, h_cm * 0.99) })} />
      <Num help="Driver centre from the board's left edge. Off-centre spreads the paths round the edges and smooths the response." label="From left" q="len" value={d.x_cm} onChange={(x_cm) => set({ x_cm })} />
      <Num help="Driver centre from the board's bottom edge. About a third of the way up is a common choice." label="From bottom" q="len" value={d.y_cm} onChange={(y_cm) => set({ y_cm })} />
      <Num help="Board thickness; a frame's walls are taken as the same. A thicker board sends the rear wave further round its edges: a little more bass and a slightly lower dipole peak (18 mm on a 45 cm board: about 0.8 dB in the bass, the peak about 8 % lower than a thin one)." label="Thickness" q="mm" value={d.t_cm * 10} onChange={(mm) => set({ t_cm: mm / 10 })} />
      {framed && (
        <Num
          help={d.frame === "h" ? "Front edge to back edge of the frame, board included; the board sits half-way." : "Front edge (the board) to the open back of the frame."}
          label="Depth"
          q="len"
          value={d.depth_cm}
          onChange={(depth_cm) => set({ depth_cm })}
        />
      )}
      {fr ? (
        <>
          <Fixed label="Path D" num={fr.d_m * 100} q="len" help={framed ? "How far the front and rear mouths effectively sit apart in the bass, worked out from edge diffraction round the frame as a block (checked against boundary-element solutions of four frames). It sets the bass level below the dipole peak." : "How far the front and back effectively sit apart in the bass, worked out from the board's edges (edge diffraction, checked against boundary-element solutions). About 0.7 × the side of a square board with the driver centred: shorter than front → edge → back. It sets the bass level below the dipole peak."} />
          <Fixed label="Dipole peak" unit="Hz" value={fr.fPeak.toFixed(0)} help={framed ? "The first maximum of the sound round the frame, with the front and the rear mouth moving equal and opposite air (the ducts left out). Below it the bass falls 6 dB/octave; the duct resonance (Quarter-wave) adds its own peak on top." : "The response's first maximum, about 12–14 dB above the same driver standing free with no board: the rear wave round the edges adds to the front. Below it the bass falls 6 dB/octave; above it the board acts as a baffle."} />
          <Fixed label="First null" unit="Hz" value={fr.fNull.toFixed(0)} help={framed ? "The dip after the dipole peak, where the sound round the frame works against the front." : "The dip after the dipole peak, where the sound round the edges works against the front. An off-centre driver makes it shallower."} />
          {fr.fQuarter !== null && <Fixed label="Quarter-wave" unit="Hz" value={fr.fQuarter.toFixed(0)} help={"The frame's duct resonance: a peak (and the dip after it) to keep above the woofer's crossover. The duct's open end is taken as the end of a pipe (checked against boundary-element solutions). Hornresp puts it about 10 % lower (9–13 %), its mouth being a hole in a wall."} />}
        </>
      ) : pending ? (
        <p className="hint">Working out the frame's numbers…</p>
      ) : (
        <p className="hint">These sizes don't make a board the driver fits on: check the width, height, driver position and depth.</p>
      )}
      <HelpText text={`Below the dipole peak the bass falls 6 dB/octave on top of the driver's own roll-off: boost it back with EQ and watch cone excursion. Cross the woofer over below about half the peak${framed ? " and the quarter-wave" : ""}.`} />
      {fr && p.onDipoleEq && (
        <Notice
          actions={
            <Button size="sm" title="Add a 6 dB/oct low shelf and a cut at the dipole peak for this design, fitted to its limits (System → Input → EQ)" onClick={p.onDipoleEq}>
              Add dipole EQ
            </Button>
          }
        >
          <b>Dipole EQ</b>
          <br />
          Below the dipole peak ({fr.fPeak.toFixed(0)} Hz) the bass falls 6 dB/octave on top of the driver&apos;s own roll-off. The dipole EQ boosts it back: a 6 dB/oct low shelf and a cut at the peak, fitted to this design&apos;s limits, added to System → Input → EQ. Watch cone excursion.
        </Notice>
      )}
    </div>
  );
}

const QTC_TITLES: Record<number, string> = {
  0.5: "Critically damped: best transient response, gentle roll-off",
  0.577: "Bessel: flattest group delay",
  0.707: "Butterworth: flattest amplitude, smallest box for the extension",
};

/** Only replace a default name, so the user's own names survive presets. */

interface PortContext {
  /** The box in the speaker, built in a Box cabinet (#1065, D5): where Build cuts its port or PRs ("Back · 57 cm farther"), and how to get there. */
  placed?: string | null;
  openBuild?: () => void;
  /** The chuffing line (displayed convention) and whether speeds are shown as RMS. */
  portLimit?: number;
  rms?: boolean;
  /** Peak port velocity in the displayed convention (above the subsonic cut-off), if simulated. */
  portVelocity: number | null;
  /** Bandpass: the same for the rear chamber's port. */
  rearPortVelocity: number | null;
  /** Largest internal box dimension (cm) when the volume calculator feeds this design. */
  internalMax_cm: number | null;
  /** The calculator's enclosure's lowest standing wave (Hz), when it feeds this design. */
  boxMode_hz?: number | null;
  /** Where portVelocity was taken: the throat, or the mouths of a port flared at both ends. */
  portVelocityAt?: "throat" | "ends";
  /** The slot folded along the cabinet's walls (Build's cut list), when the cabinet is known and it folds. */
  fold?: SlotFold | null;
  /**
   * Set for a box that's only compared: the room and the fold are in the cabinet Build would size
   * for it, were it the box in the speaker (its outside W, H, D in cm; empty for another shape).
   */
  own_cm?: number[] | null;
  /** Where Build puts the port or PRs when they don't fit the wall Position asks for (#901), and that cabinet's outside W, H, D (cm). */
  ventMove?: VentMove | null;
  cabinet_cm?: number[] | null;
  /** Port compression at this drive (when switched on in Settings). */
  portCompression?: { db: number; f: number } | null;
  /** Drive level, for wording. */
  drive?: string;
  /** What the port (its air and its walls) takes inside the cabinet (L), when the cabinet is known. */
  portTakes_l?: number | null;
  /** The cabinet's inside (cm) when known, for a bent port's legs (#1113); and the port's wall. */
  inside_cm?: { w: number; h: number; d: number } | null;
  portWall?: PortWall;
  bentStart_cm?: { width?: number; height?: number };
  legs?: BentLegs | null;
}

/** Warnings and suggestions about the port itself: does it fit, will it chuff, where does it resonate. */

function PortChecks(props: {
  v: PortFields & { flare_cm?: number; bend?: 1 };
  vb_l: number;
  air: Air;
  ec: number;
  ctx: Pick<PortContext, "portVelocity" | "internalMax_cm" | "boxMode_hz" | "portVelocityAt" | "portCompression" | "drive" | "portLimit" | "fold" | "own_cm" | "rms" | "portTakes_l" | "inside_cm" | "portWall" | "bentStart_cm" | "legs">;
  /** The highest tuning this port reaches, while the Fb field shows a typed tuning above it. */
  reach?: number | null;
  /** The box's "Port air too fast" issue: while Checks has it, its marker stands for the chuffing chip (#1345 items 32, 36). */
  portIssue?: string;
}) {
  const { v, vb_l, air, ec, ctx } = props;
  const inChecks = useHasIssue(props.portIssue ?? "");
  const boxIssueOf = useBoxIssueId();
  // "Port too long to fit" in Checks: its marker by Length stands for the note (#1345 item 50).
  const fitInChecks = useHasIssue("id" in v && typeof v.id === "string" ? boxIssueOf("port_fit", v.id) : "");
  const { fmt, unit } = useUnits();
  // A compared box: its own cabinet's outside size, for the wording ("62 × 73 × 62 cm").
  const own = ctx.own_cm ?? null;
  const ownSize = own && own.length === 3 ? ` (${own.map((x) => (x * unit("len").k).toFixed(0)).join(" × ")} ${unit("len").unit})` : "";
  const port = portOf(v);
  const leff = portEffectiveLength(port, ec); // m
  const pipe = air.c / (2 * leff);
  // WinISD's "1st port resonance" uses the physical length (no end corrections), so it reads higher.
  const pipeWinisd = air.c / (2 * (v.length_cm / 100));
  const notes: CheckNote[] = [];
  const boxIssue = useBoxIssueId();
  const sizeField = v.shape === "round" ? "Port Ø" : "Width";

  // A typed Fb this port can't reach: the limit sits under the size that sets it.
  if (props.reach != null && props.reach > 0) {
    notes.push({
      warn: true,
      chip: `Highest tuning ${f1(props.reach)} Hz`,
      text: `Even at its shortest this ${v.shape === "slot" ? "slot" : "port"} tunes the box to ${f1(props.reach)} Hz at most. A smaller ${v.shape === "slot" ? "slot" : "port"} (less area) tunes higher; its air moves faster.`,
      fix: sizeField,
    });
  }

  // Will it fit? Keep at least one port diameter (or slot height) clear of the opposite wall.
  const clearance = v.shape === "round" ? v.diameter_cm : v.slotHeight_cm;
  const cube = Math.cbrt(vb_l * 1000);
  const room = portRoom_cm(vb_l, clearance, ctx.internalMax_cm);
  // A round port bent once (#1113): its legs in this cabinet (or a cube of this volume), null when it doesn't fit even so.
  const bent = v.shape === "round" && v.bend === 1 ? (ctx.legs ?? bentLegs(ctx.inside_cm ?? insideOf(null, vb_l), ctx.portWall ?? "front", v.diameter_cm, v.length_cm, ctx.bentStart_cm)) : null;
  if (v.length_cm > room && ctx.fold) {
    const how = ctx.fold.kind === "U" ? "as a U" : "as an L";
    notes.push({
      warn: false,
      chip: own ? `Folds ${how} in its own cabinet` : `Folds ${how} in this cabinet`,
      text: own
        ? `This slot is ${fmt(v.length_cm, "len")} long, longer than its own cabinet${ownSize} is deep, so Build folds it once this is the box in the speaker. ${ctx.fold.text} ` +
          "The tuning stays as shown; a slot along walls usually tunes a little low (see its tuning range)."
        : `This slot is ${fmt(v.length_cm, "len")} long, longer than the cabinet is deep, so Build folds it. ${ctx.fold.text} ` +
          "Build has the side view and the cut list. The tuning stays as shown; a slot along walls usually tunes a little low (see its tuning range).",
    });
  } else if (v.length_cm > room && bent) {
    // Bent once (#1113): the legs Build works out, instead of "too long".
    const k = unit("len").k;
    const along = { depth: "the depth", width: "the width", height: "the height" };
    notes.push({
      warn: false,
      chip: `Legs ${(bent.leg1_cm * k).toFixed(1)} + ${(bent.leg2_cm * k).toFixed(1)} ${unit("len").unit}, 1 elbow`,
      text:
        `Bent once: ${fmt(bent.leg1_cm, "len")} from its wall along ${along[bent.along1]} to the elbow's centre, then ${fmt(bent.leg2_cm, "len")} along ${along[bent.along2]}. ` +
        "The tuning is the centre line's, the same as a straight port of this length (the bend isn't modelled). Build draws the legs and lists them in the cut list.",
    });
  } else if (v.length_cm > room) {
    notes.push({
      warn: true,
      chip: "Port too long to fit",
      issue: "id" in v && typeof v.id === "string" ? boxIssue("port_fit", v.id) : undefined,
      text:
        `The ${v.shape === "slot" ? "slot" : "port"} is ${fmt(v.length_cm, "len")} long, but ` +
        (ctx.internalMax_cm && own
          ? `its own cabinet${ownSize}, the one Build sizes for this box, leaves room for about ${fmt(Math.max(0, room), "len")} in a straight line. `
          : ctx.internalMax_cm
          ? `this cabinet's longest inside line leaves room for about ${fmt(Math.max(0, room), "len")}. `
          : `a cube-shaped box of this volume only has room for about ${fmt(Math.max(0, room), "len")} in a straight line (this box isn't the one in the speaker, so its cabinet isn't known). `) +
        (v.shape === "slot" ? "Fold the slot along two walls (an L or U), or make the box bigger." : "Use a bent (L-shaped) port or a slot along a wall, or make the box bigger.") +
        " A smaller port area would also tune shorter, but its air moves faster.",
      fix: "Length",
    });
  }

  // A big port is a real part of the cabinet: say what it takes, and that Vb is the air around it (#912).
  const takes = ctx.portTakes_l ?? 0;
  if (takes >= 0.05 * vb_l && takes >= 1) {
    notes.push({
      warn: false,
      chip: `Takes ${fmt(takes, "vol")} of the cabinet`,
      text:
        `The ${v.shape === "slot" ? "slot" : "port"} (its air and its walls) takes ${fmt(takes, "vol")} inside ${own ? `its own cabinet${ownSize}` : "the cabinet"}. ` +
        `Vb (${fmt(vb_l, "vol")}) is the air around it, the volume the box is simulated with, so the cabinet is that much bigger inside. Build's Inside parts counts it.`,
      fix: "Length",
    });
  }

  // Chuffing: air speed scales with 1/area, so suggest the area that brings it under the line.
  const limit = ctx.portLimit ?? PORT_LIMIT;
  if (ctx.portVelocity !== null && ctx.portVelocity > limit && !inChecks) {
    const ends = ctx.portVelocityAt === "ends";
    // Mach, as subwoofer builders quote port speed (the flared port's is on its throat chip below).
    const mach = machText(ctx.portVelocity, air.c, ctx.rms);
    const machLine = ` That is ${mach}: the speed of sound here is ${air.c.toFixed(0)} m/s, and the ${limit} m/s line is ${machText(limit, air.c, ctx.rms)}.`;
    notes.push({
      warn: true,
      chip: `Chuffing${ends ? " at the flares" : ""}: ${ctx.portVelocity.toFixed(1)} m/s${ends ? "" : ` · ${mach}`}`,
      text: ends
        ? `Air speed at the flared ends reaches ${ctx.portVelocity.toFixed(1)} m/s (${mach}). ${chuffingFix(v, vb_l, ctx.portVelocity, limit, ec, air, (x) => fmt(x, "len"), true)}`
        : `Port air speed reaches ${ctx.portVelocity.toFixed(1)} m/s.${machLine} ${chuffingFix(v, vb_l, ctx.portVelocity, limit, ec, air, (x) => fmt(x, "len"))}`,
      fix: sizeField,
    });
  }

  // A port flared at both ends is judged at its wide mouths; its narrow throat runs faster.
  // WinISD shows the throat speed, so give both (information, under the port's size).
  if (ctx.portVelocityAt === "ends" && ctx.portVelocity !== null && v.shape === "round" && (v.flare_cm ?? 0) > 0) {
    const throat = throatSpeed(ctx.portVelocity, v.diameter_cm, v.flare_cm!);
    notes.push({
      warn: false,
      chip: `Throat ${throat.toFixed(1)} m/s (${machText(throat, air.c, ctx.rms)}) · flares ${ctx.portVelocity.toFixed(1)} m/s`,
      text:
        `With both ends flared, the air speed that sets the noise is taken at the wide mouths (${ctx.portVelocity.toFixed(1)} m/s here, ${machText(ctx.portVelocity, air.c, ctx.rms)}), as the chuffing check and Peak port do. ` +
        `In the narrow middle of the port the air moves faster: ${throat.toFixed(1)} m/s, ${machText(throat, air.c, ctx.rms)} (the speed of sound here is ${air.c.toFixed(0)} m/s). WinISD and most calculators show that throat speed, so compare it with theirs.`,
      fix: sizeField,
    });
  }

  // Port compression (Settings): what the port loses to turbulence at this power.
  const pc = ctx.portCompression;
  if (pc && pc.db >= 0.3) {
    notes.push({
      warn: pc.db >= 1.5,
      chip: `Compression −${pc.db.toFixed(1)} dB`,
      text:
        `At ${ctx.drive ?? "this power"} the port loses about ${pc.db.toFixed(1)} dB around ${pc.f.toFixed(0)} Hz to turbulence (approximate model, shown in the SPL chart). ` +
        (v.shape === "round" && !(v.flare_cm! > 0) ? "More port area or flared ends reduce it." : "More port area reduces it further."),
      fix: sizeField,
    });
  }

  // A slot along the box walls: the walls run on past its inner end, so it acts longer than any
  // end correction for a free tube says. How much can't be worked out reliably, so give the
  // tuning as a range (K 0.9–1.5) and how to trim, unless the user has set their own K.
  const range = slotTuningRange(v, vb_l, ec, air);
  if (range) {
    notes.push({
      warn: false,
      chip: `Along the walls: ~${range.low.toFixed(1)}–${range.high.toFixed(1)} Hz`,
      text:
        `A slot built along the box walls usually tunes lower than calculated: its walls carry on past the inner end, so more air moves with it, ` +
        `and no simulator (this one, WinISD or Hornresp) can work out how much. Builders typically report a few hertz. At this length expect roughly ` +
        `${range.low.toFixed(1)}–${range.high.toFixed(1)} Hz rather than ${range.fb.toFixed(1)} Hz. Build it at ${fmt(v.length_cm, "len")}, measure the impedance, ` +
        `and if the dip is low, shorten the slot a little at a time towards about ${fmt(range.trim_cm, "len")} (its length for ${range.fb.toFixed(1)} Hz with an end correction of ${SLOT_WALL_K.mid}). ` +
        `A slot that stands clear of the walls tunes as calculated. If you've measured your own slots, enter their end correction in System → Settings → Ports.`,
    });
  }

  // The box's own lowest standing wave (for a box, half a wavelength across its longest inside
  // dimension; spheres and tubes from their own modes): when it lands near the port's pipe
  // resonance it drives the port hard and the port rings.
  const known = ctx.boxMode_hz != null && Number.isFinite(ctx.boxMode_hz);
  const boxMode = known ? ctx.boxMode_hz! : air.c / (2 * cube / 100);
  const coincide = Math.abs(boxMode / pipe - 1) < 0.15;
  notes.push({
    warn: pipe < 300 || coincide,
    chip: coincide ? `Pipe resonance ${pipe.toFixed(0)} Hz meets a box mode` : `Pipe resonance ${pipe.toFixed(0)} Hz`,
    text:
      `The port is also a pipe open at both ends; it resonates at about ${pipe.toFixed(0)} Hz (and ${(2 * pipe).toFixed(0)}, ${(3 * pipe).toFixed(0)} Hz…), ` +
      `letting midrange out of the box as a narrow peak. That's from the port's length with its end corrections; WinISD's \u201c1st port resonance\u201d leaves them out and shows about ${pipeWinisd.toFixed(0)} Hz.` +
      (pipe < 300 ? " That's low enough to reach the woofer's working range: cross over well below it, or use a shorter, narrower port." : "") +
      (coincide
        ? ` The box's own lowest standing wave${known ? "" : ` (for a cube ${fmt(cube, "len")} inside)`} is at about ${boxMode.toFixed(0)} Hz, close to it: the box will drive the port hard there. Damping on the walls (and keeping the port's inner end away from the box's middle) helps, or change the port length a little.`
        : ` The box's own lowest standing wave is about ${boxMode.toFixed(0)} Hz${known ? "" : " (for a cube)"}.`) +
      " System → Settings → Ports → \u201cPipe\u201d draws the port's resonances on the SPL chart (the box's standing waves aren't simulated).",
    fix: pipe < 300 || coincide ? "Length" : undefined,
  });

  // One stack at the bottom of the fold; a note that Checks lists keeps only its marker by the field (#1345 item 50).
  const shown = notes.filter((n) => !(n.issue && fitInChecks));
  return shown.length ? <PortNotes notes={shown} /> : null;
}

/** A check on a design: a chip, its explanation, and the field that fixes it (by its label). */
interface CheckNote {
  warn: boolean;
  chip: string;
  text: string;
  fix?: string;
  /** The Checks issue it is: while Checks lists it, its marker by the field stands for the note. */
  issue?: string;
}

/**
 * Puts the cursor in the field with this label: the nearest one before `from` in the same
 * card (a bandpass card has two "Port Ø" fields, one per chamber).
 */
function focusField(from: HTMLElement, label: string) {
  let el: Element | null = from;
  while (el && !el.classList.contains("card") && !el.classList.contains("ui-card")) {
    for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
      // Kit rows (label | box) and the older label-above fields.
      const labels = [...sib.querySelectorAll(".ui-field-label, label > span:first-child")].filter((x) => x.textContent === label);
      const last = labels.at(-1);
      // A row with a marker wraps its label: the field is the row (.ui-field), else the label's parent.
      const input = (last?.closest(".ui-field") ?? last?.parentElement)?.querySelector("input");
      if (input) {
        input.scrollIntoView({ block: "center", behavior: "smooth" });
        input.focus({ preventScroll: true });
        input.select();
        return;
      }
    }
    el = el.parentElement;
  }
}

/**
 * Checks as one-line chips (amber = a problem, plain = information); tapping a chip
 * opens its explanation and advice underneath, with a button to the field that fixes it.
 */
/** A box's port notes: one full-width notice each (warn for a problem), opening to its explanation and the field that changes it. */
function PortNotes({ notes }: { notes: CheckNote[] }) {
  return (
    <Stack gap="2" className="port-notes">
      {notes.map((n) => (
        <NoticeFold
          key={n.chip}
          tone={n.warn ? "warn" : "info"}
          more={<p>{n.text}</p>}
          actions={
            n.fix && (
              <Button variant="ghost" size="sm" onClick={(e) => focusField(e.currentTarget, n.fix!)}>
                Change {n.fix} →
              </Button>
            )
          }
        >
          {n.chip}
        </NoticeFold>
      ))}
    </Stack>
  );
}

function VentedBody(p: CommonProps<VentedDesign> & { portCtx: PortContext; pickPort?: PortPicker }) {
  const v = p.design;
  const boxIssue = useBoxIssueId();
  // "Port air too fast" in Checks: its marker before the Port row (#1345 item 32).
  const portOver = useHasIssue(boxIssue("port", v.id));
  const [msg, setMsg] = useState("");
  const { fmt } = useUnits();
  // The highest tuning this port reaches, while a typed Fb above it is showing (the chip under its size).
  const [reach, setReach] = useState<number | null>(null);
  // What the last Vb edit did to the port (shown under Fb until the next edit). View state only.
  const [kept, setKept] = useState<KeptNote | null>(null);
  const hold = useState(() => burstHold())[0];
  const change = (patch: Partial<VentedDesign>) => {
    setKept(null);
    p.onChange({ ...v, ...patch });
  };
  const set = (patch: Partial<VentedDesign>) => {
    hold.clear();
    change(patch);
  };
  /** A hand edit to the box or port: it no longer is the preset it was sized with. */
  const edit = (patch: Partial<VentedDesign>) => set({ ...patch, preset: undefined });
  const fb = ventedFb(p.vb_l, portOf(v), v.count, p.ec, p.air);
  // The tuning from before a burst of port-size keystrokes (typing "15" passes 1).
  const sizeHold = useState(() => burstHold())[0];
  /** The line under Fb for an edit that gives the box `applied`: it names the tuning Fb then shows. */
  const noteKept = (r: KeptTuning<PortFields> | null, applied: Partial<VentedDesign>) => setKept({ text: (shown) => keptText(r, (x) => fmt(x, "len"), shown), applied });
  const note = settleNote(kept, v, fb);
  if (note !== kept) setKept(note);
  /** A port edit: a new size, flare or count re-cuts the length to keep Fb (Length itself sets it). */
  const editPort = (patch: Partial<VentedDesign>) => {
    const r = keepPortOnEdit(v, patch, p.vb_l, p.ec, p.air, sizeHold.take(fb, v.length_cm));
    if (!r.kept) sizeHold.clear();
    hold.clear();
    change({ ...r.patch, preset: undefined });
    noteKept(r.kept, r.patch);
  };
  /** A new Vb keeps the tuning: the port is re-cut for it (WinISD's way). */
  const onVb = (vb_l: number) => {
    const r = keepPortFb(v, p.vb_l, vb_l * actingOf(p), p.ec, p.air, hold.take(fb, v.length_cm));
    const applied = { vb_l, ...(r?.patch ?? {}) };
    change({ ...applied, preset: undefined });
    noteKept(r, applied);
  };

  /** A typed tuning: the port length cut for it, or why it can't be. */
  const setFb = (x: number): FbMiss | null => {
    const r = tunePort(v, p.vb_l, x, p.ec, p.air);
    if ("patch" in r) {
      edit(r.patch);
      return null;
    }
    if (r.miss.why === "too-short") setReach(r.miss.max);
    return portMissText(v, x, r.miss, fb, fmt);
  };

  /**
   * A vented alignment's box and tuning. This port keeps its size and gets the length for it
   * when that fits the box straight (the "Port too long to fit" rule); otherwise the port is
   * changed to one that fits, as Size all boxes picks it.
   */
  const presetOut = (a: { name: string; vb_l: number; fb: number }) => ventedPresetPatch(v, a, p.fill, p.air, p.portCtx.internalMax_cm, p.pickPort, p.ec);
  const applyAlignment = (a: { name: string; vb_l: number; fb: number }) => {
    const out = presetOut(a);
    setMsg(out.msg);
    if (out.patch) set(out.patch);
  };
  /** The box a preset gives (for the picker's curve), or null when it can't be built. */
  const ventedOption = (a: { name: string; vb_l: number; fb: number }, help: string): PresetOption => {
    const design = once(() => {
      const out = presetOut(a);
      return out.patch ? { ...v, ...out.patch } : null;
    });
    return {
      name: a.name,
      help,
      // The tuning the box gets (T-033), worked out with the box when the list opens (#1213).
      get fb() {
        const d = design();
        return d ? presetBoxFb(d, p.fill, p.air, p.ec) : a.fb;
      },
      design,
      apply: () => applyAlignment(a),
    };
  };
  const flat = p.align && ventedAlignmentFor(p.align, p.drivers);
  const presets: PresetOption[] =
    !p.align || p.linked
      ? []
      : [
          ...(flat ? [ventedOption(flat, flatPresetHelp(p.align, false))] : []),
          ...moreVentedFor(p.align, p.drivers).map((a) => ventedOption(a, alignmentHelp(a))),
        ];
  const endNote =
    `Physical port length${v.flare_cm > 0 && v.shape === "round" ? ", end to end including the flares" : ""}; end correction (${p.ec} × diameter${p.ec === 0.732 ? ", like WinISD" : ", from Settings"}) is added automatically.` +
    (v.shape === "slot" ? " A slot along the box walls acts longer than this: see its tuning range below." : "");

  return (
    <>
      <div className="bx-body">
        <PresetRow
          current={v.preset}
          disabled={presets.length === 0}
          note={p.linked ? LINKED_NOTE : !flat && p.align ? "This driver's Qts is above about 0.6: it suits a sealed box better than a vented one." : undefined}
          color={p.color}
          preview={p.preview}
          options={presets}
        />
        <VbField vb_l={p.built_l} value={v.vb_l} linked={p.linked} onChange={onVb} />
        <FbField fb={fb} help={FB_HELP_PORT} boxType="vented" onSet={setFb} onClear={() => setReach(null)} />
        {keptNoteText(note, v, fb) && <p className="hint">{keptNoteText(note, v, fb)}</p>}
        {msg && <Notice tone="warn">{msg}</Notice>}
      </div>
      <Section icon="port" title="Port" value={portText(v, fmt)} markBefore={portOver ? <IssueMark id={boxIssue("port", v.id)} /> : undefined}>
        <PortRows
          port={v}
          what="port"
          lengthHelp={endNote}
          onChange={editPort}
          bend={{
            value: v.bend ?? 0,
            onChange: (b) => {
              if (b === 1) track("build_option", { option: "port_bend" });
              set({ bend: b === 1 ? 1 : undefined });
            },
          }}
          tuning={{ vb_l: p.vb_l, ec: p.ec, air: p.air }}
          shapeHelp="Round tube, or a slot (rectangular, often along a wall). Slots are easy to build and less prone to chuffing at the same area."
          lengthMark={<IssueMark id={boxIssue("port_fit", v.id)} />}
        />
        <VentPosition d={v} what="port" backDepth_cm={p.backDepth_cm} ctx={p.portCtx} onChange={set} />
        <IssueLine id={boxIssue("port_flare", v.id)} />
        <PortChecks v={v} vb_l={p.vb_l} air={p.air} ec={p.ec} ctx={p.portCtx} reach={reach} portIssue={boxIssue("port", v.id)} />
      </Section>
    </>
  );
}

/** A port's one-line summary for its section: "Round 7.5 cm × 2 · 21.5 cm". */
function portText(v: PortFields & { flare_cm?: number }, fmt: ReturnType<typeof useUnits>["fmt"]): string {
  const size = v.shape === "round" ? `Round ${fmt(v.diameter_cm, "len")}` : `Slot ${fmt(v.slotWidth_cm, "len")} × ${fmt(v.slotHeight_cm, "len")}`;
  return `${size}${v.count > 1 ? ` × ${v.count}` : ""} · ${fmt(v.length_cm, "len")}`;
}

/** A port's shape, size, flare, length and count, as kit rows. */
function PortRows(props: {
  port: PortFields & { flare_cm?: number };
  what: string;
  shapeHelp: string;
  lengthHelp?: string;
  onChange: (patch: Partial<PortFields & { flare_cm: number }>) => void;
  /** A Checks marker before Length: the port is too long to fit (#1345 item 50). */
  lengthMark?: ReactNode;
  /** The box the port tunes: a change of shape then keeps the area and the tuning. */
  tuning?: { vb_l: number; ec: number; air: Air };
  /** A box's round port may be bent once (#1113): Straight / One elbow. */
  bend?: { value: 0 | 1; onChange: (bend: 0 | 1) => void };
  /** A Checks marker before the size row (Port Ø or Width): the port's air is too fast. */
  sizeMark?: ReactNode;
}) {
  const v = props.port;
  const set = props.onChange;
  const t = props.tuning;
  const notify = useNotify();
  return (
    <>
      <div className="ui-field" data-help={props.shapeHelp} data-help-title="Shape">
        <span className="ui-field-label">Shape</span>
        <Segmented<"round" | "slot">
          label="Port shape"
          value={v.shape}
          options={[
            { value: "round", label: "Round" },
            { value: "slot", label: "Slot" },
          ]}
          onChange={(shape) => {
            // A flared port turned into a slot reads faster for the same area: say why (#912).
            const note = shapeSwitchNote(v, shape);
            set(t ? switchPortShape(v, shape, t.vb_l, t.ec, t.air) : { shape });
            if (note) notify(note);
          }}
        />
      </div>
      {v.shape === "round" ? (
        <>
          <Num help="Inside diameter of the port tube. Bigger means lower air speed (less chuffing) but a longer port for the same tuning." label="Port Ø" q="len" value={v.diameter_cm} mark={props.sizeMark} onChange={(x) => set({ diameter_cm: x })} />
          <Num
            label="Flare r"
            q="len"
            value={v.flare_cm ?? 0}
            min={0}
            title="Round-over radius at both ends (0 = a straight tube). About a quarter of the diameter is a good start: the air speed is then judged at the wider mouths."
            onChange={(x) => set({ flare_cm: x })}
          />
        </>
      ) : (
        <>
          <Num help="Inside width of the slot port." label="Width" q="len" value={v.slotWidth_cm} mark={props.sizeMark} onChange={(x) => set({ slotWidth_cm: x })} />
          <Num help="Inside height of the slot port (the gap)." label="Height" q="len" value={v.slotHeight_cm} onChange={(x) => set({ slotHeight_cm: x })} />
        </>
      )}
      <Num help={`Physical length of the ${props.what}. Longer tunes lower. ${props.lengthHelp ?? ""}`.trim()} label="Length" q="len" value={v.length_cm} min={0} mark={props.lengthMark} onChange={(x) => set({ length_cm: x })} />
      {props.bend && v.shape === "round" && (
        <Choose<"0" | "1">
          label="Bend"
          help="A round port too long for the box can turn once: two straight tubes and a 90° elbow. The length that tunes is the centre line, so the tuning doesn't change. Build works out the two legs."
          value={props.bend.value === 1 ? "1" : "0"}
          options={[
            { value: "0", label: "Straight" },
            { value: "1", label: "One elbow", description: "Two straight tubes and a 90° elbow" },
          ]}
          onChange={(x) => props.bend!.onChange(x === "1" ? 1 : 0)}
        />
      )}
      <div className="ui-field" data-help="Number of identical ports. Two ports have twice the area: half the air speed, but each needs to be longer for the same tuning." data-help-title="Ports">
        <span className="ui-field-label">Ports</span>
        <Stepper label="Ports" value={v.count} min={1} max={16} onChange={(count) => set({ count })} />
      </div>
    </>
  );
}

/** Combined tuning and the added mass (on the first group) that reaches a target. */

function PrBody(
  p: CommonProps<PrDesign> & {
    portCtx?: PortContext;
    db: DbIndex | null;
    onPrPhysical: (x: PrPhysical) => void;
    finder: FinderContext;
    onFound: (patch: Partial<PrDesign>, summary: string, physical?: PrPhysical) => void;
  },
) {
  const pr = p.design;
  const notify = useNotify();
  const [msg, setMsg] = useState("");
  const submitPr = useContext(SubmitPrContext);
  const { fmt } = useUnits();
  // What the last Vb edit did to the added mass (shown under Fb until the next edit). View state only.
  const [kept, setKept] = useState<KeptNote | null>(null);
  const hold = useState(() => burstHold())[0];
  const change = (patch: Partial<PrDesign>) => {
    setKept(null);
    p.onChange({ ...pr, ...patch });
  };
  const set = (patch: Partial<PrDesign>) => {
    hold.clear();
    change(patch);
  };
  /** A hand edit to the box or its PRs: it no longer is the preset it was sized with. */
  const edit = (patch: Partial<PrDesign>) => set({ ...patch, preset: undefined });
  const t = prTuning(pr, p.vb_l, p.air);
  const groupCount = 1 + pr.extra.length;
  // Which group "Set mass" puts the added mass on (mixed PRs): 0 = group 1. Not saved.
  const [massGroupRaw, setMassGroup] = useState(0);
  const massGroup = Math.min(massGroupRaw, groupCount - 1);
  /** The line under Fb for an edit that gives the box `applied`: it names the tuning Fb then shows. */
  const noteKept = (r: KeptTuning<PrDesign> | null, applied: Partial<PrDesign>) => setKept({ text: (shown) => keptText(r, (x) => fmt(x, "len"), shown), applied });
  const note = settleNote(kept, pr, t.fb);
  if (note !== kept) setKept(note);
  /** A PR edit: a new model or count re-sets the added mass (on the Add mass to group) to keep Fb. */
  const editPr = (patch: Partial<PrDesign>) => {
    const r = keepPrOnEdit(pr, patch, p.vb_l, p.air, massGroup);
    hold.clear();
    change({ ...r.patch, preset: undefined });
    noteKept(r.kept, r.patch);
  };
  const setGroup = (i: number, patch: Partial<PrGroupState>) => editPr({ extra: pr.extra.map((g, k) => (k === i ? { ...g, ...patch } : g)) });
  /** A new Vb keeps the tuning: the added mass (on the group Set mass uses) is re-set for it. */
  const onVb = (vb_l: number) => {
    const from = massGroup === 0 ? pr.addedMass_g : pr.extra[massGroup - 1]!.addedMass_g;
    const r = keepPrFb(pr, p.vb_l, vb_l * actingOf(p), p.air, massGroup, hold.take(t.fb, from));
    const applied = { vb_l, ...(r?.patch ?? {}) };
    change({ ...applied, preset: undefined });
    noteKept(r, applied);
  };
  const unreachable = (target: number, group = 0) =>
    `Added mass on group ${group + 1} can't bring the tuning down to ${target} Hz: past a point those PRs just stop moving and the other groups set the tuning. Add mass to another group, use fewer of them, or a bigger box.`;

  /** A typed tuning: the added mass (on the group Add mass to picks) set for it, or why it can't be. */
  const setFb = (x: number): FbMiss | null => {
    const r = tunePr(pr, p.vb_l, x, p.air, massGroup);
    if ("patch" in r) {
      edit(r.patch);
      return null;
    }
    return prMissText(x, r.miss, t.fb, t.mixed ? massGroup : null);
  };

  /** A vented alignment's box and tuning, reached with added mass on these PRs. */
  /** The PR box a preset gives (its volume, tuning and added mass), or why it can't be reached. */
  const prPreset = (a: { name: string; vb_l: number; fb: number }): Partial<PrDesign> | string => {
    const add = t.massFor(a.fb, a.vb_l);
    if (add === Infinity) return unreachable(Math.round(a.fb * 10) / 10);
    if (add < 0) return `${a.name} wants ${a.vb_l.toFixed(1)} L at ${a.fb.toFixed(1)} Hz, but these PRs tune lower than that even with no added mass. Try a lighter or stiffer PR, or fewer PRs.`;
    return { vb_l: toBuilt(a.vb_l, p.fill), targetFb: Math.round(a.fb * 10) / 10, addedMass_g: Math.round(add), ...withPreset(pr.name, a.name) };
  };
  const applyPrAlignment = (a: { name: string; vb_l: number; fb: number }) => {
    const out = prPreset(a);
    if (typeof out === "string") return setMsg(out);
    setMsg("");
    set(out);
  };
  const prOption = (a: { name: string; vb_l: number; fb: number }, help: string): PresetOption => {
    const design = once(() => {
      const out = prPreset(a);
      return typeof out === "string" ? null : { ...pr, ...out };
    });
    return {
      name: a.name,
      help,
      // The tuning the box gets (T-033), worked out with the box when the list opens (#1213).
      get fb() {
        const d = design();
        return d ? presetBoxFb(d, p.fill, p.air, p.ec) : a.fb;
      },
      design,
      apply: () => applyPrAlignment(a),
    };
  };
  const flat = p.align && ventedAlignmentFor(p.align, p.drivers);
  const presets: PresetOption[] =
    !p.align || p.linked
      ? []
      : [
          ...(flat ? [prOption(flat, flatPresetHelp(p.align, true))] : []),
          ...moreVentedFor(p.align, p.drivers).map((a) => prOption(a, `${alignmentHelp(a)} Reached with added mass.`)),
        ];

  const addGroup = () =>
    edit({ extra: [...pr.extra, { prName: pr.prName, ...(pr.prId ? { prId: pr.prId } : {}), count: 1, addedMass_g: pr.addedMass_g, params: { ...pr.params } }] });
  const submit =
    submitPr && !pr.prId ? (
      <Button variant="secondary" icon="upload" className="bx-submit" title="Add these values to the passive radiator database (no GitHub account needed)" onClick={() => submitPr(pr.prName, pr.params)}>
        Submit to database…
      </Button>
    ) : null;

  return (
    <>
      <div className="bx-body">
        <PresetRow
          current={pr.preset}
          disabled={presets.length === 0}
          note={p.linked ? LINKED_NOTE : !flat && p.align ? "This driver's Qts is above about 0.6: it suits a sealed box better than a vented one." : undefined}
          color={p.color}
          preview={p.preview}
          options={presets}
        />
        <VbField vb_l={p.built_l} value={pr.vb_l} linked={p.linked} onChange={onVb} />
        <FbField
          label={t.mixed ? "Fb ≈" : "Fb"}
          fb={t.fb}
          boxType="pr"
          help={t.mixed ? `${FB_HELP_PR} With different PRs the response has more than one resonance; this sits between them, and the charts show the real behaviour.` : FB_HELP_PR}
          onSet={setFb}
        />
        <PrTuning inMenu ctx={p.finder} design={pr} vb_l={p.vb_l} linked={p.linked} onApply={(patch, summary) => p.onFound(patch, summary)} />
        {t.mixed && <MassGroupSelect count={groupCount} value={massGroup} onChange={setMassGroup} />}
        {keptNoteText(note, pr, t.fb) && <p className="hint">{keptNoteText(note, pr, t.fb)}</p>}
        {msg && <Notice tone="warn">{msg}</Notice>}
      </div>
      <Section icon="radiator" title={t.mixed ? "Passive radiators" : "Passive radiator"} value={prSectionValue(pr)}>
        {t.mixed && <VentPosition d={pr} what="PRs" backDepth_cm={p.backDepth_cm} ctx={p.portCtx} onChange={set} moveNotice={false} />}
        <PrGroupFields
          title={t.mixed ? "Group 1" : undefined}
          group={pr}
          db={p.db}
          air={p.air}
          countHelp="Number of identical passive radiators. More PRs means more cone area: less excursion each."
          massHelp="Mass glued onto each PR cone (grams, per passive radiator). More mass tunes the box lower."
          noParams={!t.mixed}
          paramsFooter={t.mixed ? submit : undefined}
          finder={<PrFinder compact ctx={p.finder} design={pr} vb_l={p.vb_l} fb={t.fb} linked={p.linked} db={p.db} onUse={(patch, summary, physical) => p.onFound(patch, summary, physical)} />}
          afterMass={t.mixed ? undefined : <VentPosition d={pr} what="PRs" backDepth_cm={p.backDepth_cm} ctx={p.portCtx} onChange={set} moveNotice={false} />}
          onPick={(id) =>
            loadPrChoice(id).then(
              ({ name, params, displacement_l, cutout_mm }) => {
                editPr({ prName: name, prId: id, params });
                p.onPrPhysical({ displacement_l, cutout_mm });
              },
              () => notify("Couldn't load that passive radiator."),
            )
          }
          onChange={editPr}
        />
        {!t.mixed && <PrModifiedNote group={pr} onReset={(patch) => edit(patch)} />}
        {pr.extra.map((g, i) => (
          <PrGroupFields
            key={i}
            title={`Group ${i + 2}`}
            group={g}
            air={p.air}
            db={p.db}
            onChange={(patch) => setGroup(i, patch)}
            onRemove={() => edit({ extra: pr.extra.filter((_, k) => k !== i) })}
          />
        ))}
        {!t.mixed && <PrParams params={pr.params} air={p.air} footer={submit} onChange={(patch) => edit({ params: { ...pr.params, ...patch } })} />}
        {t.mixed && <p className="hint">Each group gets its own excursion curve and Xmax line. Fb ≈ is all the groups together.</p>}
        <VentMoveNotice d={pr} what="PRs" ctx={p.portCtx} onChange={set} />
        <Button variant="secondary" icon="plus" className="bx-add-pr" title="Put a second kind of passive radiator in the same box (or the same PR with a different added mass)" onClick={addGroup}>
          Add a different PR
        </Button>
      </Section>
    </>
  );
}

/** Database PRs by id, fetched once (null: couldn't be loaded). */
const databasePrs = new Map<string, Promise<DatabasePr | null>>();

/** The database PR a group was loaded from, once fetched. */
function useDatabasePr(id: string | undefined): DatabasePr | null {
  const [got, setGot] = useState<{ id: string; rec: DatabasePr | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let p = databasePrs.get(id);
    if (!p) {
      p = loadPrChoice(id).then(
        (x) => ({ name: x.name, params: x.params }),
        () => null,
      );
      databasePrs.set(id, p);
    }
    let live = true;
    void p.then((rec) => live && setGot({ id, rec }));
    return () => {
      live = false;
    };
  }, [id]);
  return got && got.id === id ? got.rec : null;
}

/** "Changed from the database: Vas." with a Reset, for a PR group whose parameters were changed by hand. */
function PrModifiedNote(props: { group: Pick<PrGroupState, "prName" | "prId" | "params">; onReset: (patch: Pick<PrGroupState, "prName" | "params">) => void }) {
  const rec = useDatabasePr(props.group.prId);
  const changed = prModification(props.group, rec);
  if (!rec || !changed || changed.length === 0) return null;
  return (
    <ModifiedLine
      text={changedText(changed)}
      help="This passive radiator came from the database and some of its parameters were changed here. Reset puts the database's values back; the number of PRs and the added mass stay as they are."
      resetLabel="Reset the passive radiator to the database's values"
      onReset={() => props.onReset({ prName: rec.name, params: { ...rec.params } })}
    />
  );
}

/** "EX10-PR" from "Example Audio EX10-PR": the PR's model, for a section's summary. */
const prShort = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? words.slice(-1)[0]! : name || "PR";
};

/**
 * One group of identical passive radiators: its picker (the chosen PR on the button), how many
 * and the mass on each, and its datasheet parameters behind a row. A titled group (mixed PRs)
 * sits in a bordered block with a remove button.
 */
function PrGroupFields(props: {
  title?: string;
  group: PrGroupState;
  db: DbIndex | null;
  countHelp?: string;
  massHelp?: string;
  onPick?: (id: string) => void;
  onChange: (patch: Partial<PrGroupState>) => void;
  onRemove?: () => void;
  /** Leave the parameters out (the PR box shows group 1's after its tuning rows). */
  noParams?: boolean;
  /** The ✦ Find button, beside the picker. */
  finder?: ReactNode;
  /** At the end of the open PR parameters (Submit to database…). */
  paramsFooter?: ReactNode;
  /** Rows after Added mass (the box's Position, one group only). */
  afterMass?: ReactNode;
  air: Air;
}) {
  const g = props.group;
  const notify = useNotify();
  const body = (
    <>
      <div className="bx-picker">
        <PassiveRadiatorBrowser
          rows={props.db?.passiveRadiators}
          drivers={props.db?.drivers}
          current={g.prName}
          onPick={(id) => {
            track("pr_set", { source: "database", count: g.count });
            return (
              props.onPick ??
              ((id: string) =>
                loadPrChoice(id).then(
                  ({ name, params }) => props.onChange({ prName: name, prId: id, params }),
                  () => notify("Couldn't load that passive radiator."),
                ))
            )(id);
          }}
        />
        {props.finder}
      </div>
      <div className="ui-field" data-help={props.countHelp ?? "Number of identical passive radiators in this group."} data-help-title="PRs">
        <span className="ui-field-label">PRs</span>
        <Stepper label="Passive radiators" value={g.count} min={1} max={16} onChange={(count) => props.onChange({ count })} />
      </div>
      <Num help={props.massHelp ?? "Mass glued onto each PR cone in this group (grams). More mass tunes lower."} label="Added mass" unit="g" value={g.addedMass_g} min={0} onChange={(v) => props.onChange({ addedMass_g: v })} />
      {props.afterMass}
      {!props.noParams && <PrModifiedNote group={g} onReset={props.onChange} />}
      {!props.noParams && <PrParams params={g.params} air={props.air} footer={props.paramsFooter} onChange={(patch) => props.onChange({ params: { ...g.params, ...patch } })} />}
    </>
  );
  if (!props.title) return body;
  return (
    <div className="bx-group">
      <div className="bx-group-head">
        <span>{props.title}</span>
        {props.onRemove && <Button variant="ghost" icon="trash" label={`Remove ${props.title}`} onClick={props.onRemove} />}
      </div>
      {body}
    </div>
  );
}

/** A PR's datasheet parameters behind one row that shows them while closed. */
function PrParams(props: { params: PrDesign["params"]; air: Air; footer?: ReactNode; onChange: (patch: Partial<PrDesign["params"]>) => void }) {
  const q = props.params;
  const f = prFreeAirFs(q, props.air);
  const fp = Number.isFinite(f) && f > 0 ? f : null;
  return (
    <Disclosure
      title="PR parameters"
      value={`${fp ? `Fp ${fp.toFixed(1)} Hz · ` : ""}Mmp ${short(q.mms_g)} g · Sdp ${short(q.sd_cm2)} cm² · ${q.xmech ? "Xmech" : "Xmax"} ${short(q.xmax_mm)} mm`}
    >
      <PrParamFields params={q} onChange={props.onChange} />
      {fp !== null && <p className="hint">Fp {fp.toFixed(1)} Hz: the PR's free-air resonance, from Mmp, Vap and Sdp. Check it against the datasheet's Fs.</p>}
      {props.footer}
    </Disclosure>
  );
}

/**
 * A bandpass chamber that opens through passive radiators: one or more groups,
 * the chamber's tuning, and a helper that sets group 1's added mass.
 */
function ChamberPrs(props: {
  groups: PrGroupState[];
  vb_l: number;
  air: Air;
  db: DbIndex | null;
  onChange: (groups: PrGroupState[]) => void;
}) {
  const gs = props.groups;
  const engine = gs.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));
  const mixed = gs.length > 1;
  const fb = mixed ? prGroupsFb(props.vb_l, engine, props.air) : prFb(props.vb_l, gs[0]!.params, gs[0]!.count, gs[0]!.addedMass_g, props.air);
  const [massGroupRaw, setMassGroup] = useState(0);
  const massGroup = Math.min(massGroupRaw, gs.length - 1);
  const { fmt } = useUnits();
  const [kept, setKept] = useState<KeptNote | null>(null);
  /** A group edit: a new PR model or count re-sets the added mass (on the Add mass to group) to keep the tuning. */
  const setGroup = (i: number, patch: Partial<PrGroupState>) => {
    const r = keepChamberPrsOnEdit(gs, gs.map((g, k) => (k === i ? { ...g, ...patch } : g)), props.vb_l, props.air, massGroup);
    props.onChange(r.groups);
    setKept({ text: (shown) => keptText(r.kept, (x) => fmt(x, "len"), shown), applied: { groups: r.groups } });
  };
  const note = settleNote(kept, { groups: gs }, fb);
  if (note !== kept) setKept(note);
  /** A typed tuning: the chosen group's added mass set for it, or why it can't be. */
  const setFb = (x: number): FbMiss | null => {
    const r = tuneChamberPrs(gs, props.vb_l, x, props.air, massGroup);
    if ("groups" in r) {
      props.onChange(r.groups);
      return null;
    }
    return prMissText(x, r.miss, fb, mixed ? massGroup : null);
  };
  return (
    <>
      {gs.map((g, i) => (
        <PrGroupFields
          key={i}
          title={mixed ? `Group ${i + 1}` : undefined}
          group={g}
          air={props.air}
          db={props.db}
          onChange={(patch) => setGroup(i, patch)}
          onRemove={mixed ? () => props.onChange(gs.filter((_, k) => k !== i)) : undefined}
        />
      ))}
      <FbField
        label={mixed ? "Fb ≈" : "Fb"}
        fb={fb}
        boxType="bandpass"
        help={mixed ? `${FB_HELP_PR} Approximate tuning of all this chamber's PRs together; the charts show the real behaviour.` : FB_HELP_PR}
        onSet={setFb}
      />
      {mixed && <MassGroupSelect count={gs.length} value={massGroup} onChange={setMassGroup} />}
      {keptNoteText(note, { groups: gs }, fb) && <p className="hint">{keptNoteText(note, { groups: gs }, fb)}</p>}
      <Button variant="secondary" icon="plus" className="bx-add-pr" onClick={() => props.onChange([...gs, { ...gs[gs.length - 1]!, count: 1, params: { ...gs[gs.length - 1]!.params } }])}>
        Add a different PR
      </Button>
    </>
  );
}

function PrParamFields(props: { params: PrDesign["params"]; onChange: (patch: Partial<PrDesign["params"]>) => void }) {
  const { params, onChange } = props;
  return (
    <>
      <Num help="Moving mass of the passive radiator, without added mass. Most datasheets call it Mms; Small's papers and BassBox call it Mmp." label="Mmp" unit="g" value={params.mms_g} onChange={(v) => onChange({ mms_g: v })} />
      <Num help="Compliance of the PR's suspension, as an equivalent air volume (Vas on most datasheets). Bigger means a softer suspension." label="Vap" unit="L" value={params.vas_l} onChange={(v) => onChange({ vas_l: v })} />
      <Num help="Mechanical Q of the PR: its own losses (Qms on most datasheets). Higher means a sharper resonance." label="Qmp" value={params.qms} onChange={(v) => onChange({ qms: v })} />
      <Num help="Effective cone area of the passive radiator (Sd on most datasheets). Changing it keeps Vap, so the PR's suspension, and Fp, change with it (as in WinISD)." label="Sdp" unit="cm²" value={params.sd_cm2} onChange={(v) => onChange({ sd_cm2: v })} />
      <Num
        help={
          params.xmech
            ? "The maker's mechanical limit (Xmech): where the PR bottoms out. They publish no linear Xmax, so its suspension stiffens somewhat before this."
            : "One-way linear excursion of the passive radiator."
        }
        label={params.xmech ? "Xmech" : "Xmax"}
        unit="mm"
        value={params.xmax_mm}
        onChange={(v) => onChange({ xmax_mm: v })}
      />
    </>
  );
}

/** One bandpass chamber's port: its rows, the chamber's tuning and a "set length" helper. */
function PortEditor(props: {
  port: PortFields;
  /** Volume of the chamber the port tunes. */
  vb_l: number;
  air: Air;
  ec: number;
  onChange: (p: PortFields) => void;
  /** The port's notes (PortChecks): one stack below Fb (#1345 item 50). */
  checks?: ReactNode;
  sizeMark?: ReactNode;
}) {
  const v = props.port;
  const set = (patch: Partial<PortFields>) => props.onChange({ ...v, ...patch });
  const fb = ventedFb(props.vb_l, portOf(v), v.count, props.ec, props.air);
  const { fmt } = useUnits();
  const [kept, setKept] = useState<KeptNote | null>(null);
  const sizeHold = useState(() => burstHold())[0];
  /** A port edit: a new size, flare or count re-cuts the length to keep this chamber's tuning. */
  const editPort = (patch: Partial<PortFields>) => {
    const r = keepPortOnEdit(v, patch, props.vb_l, props.ec, props.air, sizeHold.take(fb, v.length_cm));
    if (!r.kept) sizeHold.clear();
    set(r.patch);
    setKept({ text: (shown) => keptText(r.kept, (x) => fmt(x, "len"), shown), applied: r.patch });
  };
  const note = settleNote(kept, v, fb);
  if (note !== kept) setKept(note);
  /** A typed tuning: the port length cut for it, or why it can't be. */
  const setFb = (x: number): FbMiss | null => {
    const r = tunePort(v, props.vb_l, x, props.ec, props.air);
    if ("patch" in r) {
      set(r.patch);
      return null;
    }
    return portMissText(v, x, r.miss, fb, fmt);
  };
  return (
    <>
      <PortRows port={v} what="chamber's port" shapeHelp="Round tube, or a slot (rectangular, often along a wall)." onChange={editPort} sizeMark={props.sizeMark} tuning={{ vb_l: props.vb_l, ec: props.ec, air: props.air }} />
      <FbField fb={fb} boxType="bandpass" help={`${FB_HELP_PORT} This chamber's tuning.`} onSet={setFb} />
      {keptNoteText(note, v, fb) && <p className="hint">{keptNoteText(note, v, fb)}</p>}
      {props.checks}
    </>
  );
}

const BP_ORDERS: MenuOption<BandpassOrder>[] = [
  { value: "4", label: "4th order", description: "A closed rear chamber, the front open to the outside" },
  { value: "6p", label: "6th parallel", description: "Both chambers open to the outside" },
  { value: "6s", label: "6th series", description: "The rear chamber opens into the front, which opens to the outside" },
];

const OPENINGS: MenuOption<ChamberOpening>[] = [
  { value: "port", label: "Port" },
  { value: "pr", label: "Passive radiators", short: "PRs" },
];

/**
 * Box losses for a bandpass: the shared values from Settings, or each chamber's own.
 * Qp only shows for a chamber that opens through a port.
 */
function BandpassLossesEditor(p: {
  losses: BandpassLosses | null;
  shared: ChamberLosses;
  frontPort: boolean;
  /** null: closed rear chamber (4th order). */
  rearPort: boolean | null;
  onChange: (l: BandpassLosses | null) => void;
}) {
  const l = p.losses;
  const chamber = (which: "front" | "rear", label: string, port: boolean) => {
    const c = l![which];
    const setC = (patch: Partial<ChamberLosses>) => p.onChange({ ...l!, [which]: { ...c, ...patch } });
    return (
      <>
        <Num label={`${label} Ql`} value={c.ql} none={NO_LOSS} onChange={(ql) => setC({ ql })} title="Leakage: lower means a leakier chamber (clear it for none)" />
        <Num label={`${label} Qa`} value={c.qa} none={NO_LOSS} onChange={(qa) => setC({ qa })} title="Absorption: lower means more stuffing (clear it for none)" />
        {port && <Num label={`${label} Qp`} value={c.qp} none={NO_LOSS} onChange={(qp) => setC({ qp })} title="Port friction: lower means a lossier port (clear it for none)" />}
      </>
    );
  };
  return (
    <>
      <div className="fields">
        <Choose<"shared" | "own"> help="Use the box losses from Settings for both chambers, or set leakage, absorption and port loss per chamber (like WinISD)."
          helpOptions={false}
          label="Losses"
          value={l ? "own" : "shared"}
          options={[
            { value: "shared", label: "Same as Settings", short: "Settings", description: `The box losses from Settings for both chambers: Ql ${qText(p.shared.ql)}, Qa ${qText(p.shared.qa)}, Qp ${qText(p.shared.qp)}` },
            { value: "own", label: "Per chamber", short: "Chambers", description: "Leakage, absorption and port loss per chamber (like WinISD)" },
          ]}
          onChange={(v) => p.onChange(v === "own" ? bandpassLossesFrom(p.shared) : null)}
        />
      </div>
      {l && (
        <>
          <div className="fields">
            {chamber("front", "Front", p.frontPort)}
            {chamber("rear", "Rear", p.rearPort === true)}
            <Num
              label="Baffle Q"
              value={l.qicl}
              none={NO_LOSS}
              onChange={(qicl) => p.onChange({ ...l, qicl })}
              title="Leakage between the chambers, around the driver and through the baffle (WinISD's Qiclfr)"
            />
          </div>
          <p className="hint">
            Q values at each chamber's tuning: lower means more loss. Stuffing one chamber lowers its Qa; a leaky rear
            chamber lowers its Ql. Baffle Q is the leak between the chambers, around the driver and through the baffle (WinISD's default 100). VituixCAD has no leak between the chambers: clear it to compare.
          </p>
        </>
      )}
    </>
  );
}

function BandpassBody(p: CommonProps<BandpassDesign> & { portCtx: PortContext; db: DbIndex | null; losses: ChamberLosses; onSize?: () => void }) {
  const b = p.design;
  const { fmt } = useUnits();
  // "Port air too fast" (Checks): its marker before the size of the chamber port that is over (#1345 item 36).
  const portIssue = useBoxIssueId()("port", b.id);
  const portInChecks = useHasIssue(portIssue);
  const over = (vp: number | null | undefined) => portInChecks && vp != null && vp > (p.portCtx.portLimit ?? PORT_LIMIT);
  // What the last chamber-volume edit did to that chamber's port or PRs. View state only.
  const [kept, setKept] = useState<{ side: "front" | "rear"; note: KeptNote } | null>(null);
  const holds = useState(() => ({ front: burstHold(), rear: burstHold() }))[0];
  const change = (patch: Partial<BandpassDesign>) => {
    setKept(null);
    p.onChange({ ...b, ...patch });
    return patch;
  };
  const set = (patch: Partial<BandpassDesign>) => {
    holds.front.clear();
    holds.rear.clear();
    change(patch);
  };
  /** A chamber's tuning in `vb_l` litres, as its Fb field reads. */
  const fbIn = (opening: ChamberOpening, port: PortFields, prs: PrGroupState[], vb_l: number) => {
    if (opening === "port") return ventedFb(vb_l, portOf(port), port.count, p.ec, p.air);
    const g0 = prs[0];
    if (!g0) return 0;
    const engine = prs.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));
    return prs.length > 1 ? prGroupsFb(vb_l, engine, p.air) : prFb(vb_l, g0.params, g0.count, g0.addedMass_g, p.air);
  };
  /** A chamber's new volume keeps its tuning: its port re-cut, or its first PR group's mass re-set. */
  const keepChamber = (side: "front" | "rear", opening: ChamberOpening, port: PortFields, prs: PrGroupState[], from: number, to: number) => {
    const fbNow = fbIn(opening, port, prs, from);
    if (opening === "port") return keepPortFb(port, from, to, p.ec, p.air, holds[side].take(fbNow, port.length_cm));
    const g0 = prs[0];
    return g0 ? (keepChamberPrsFb(prs, from, to, p.air, holds[side].take(fbNow, g0.addedMass_g)) as KeptTuning<unknown> | null) : null;
  };
  /** The line for a volume edit that gives the box `applied`: it names the tuning that chamber then has. */
  const noteKept = (side: "front" | "rear", r: KeptTuning<unknown> | null, applied: Partial<BandpassDesign>) =>
    setKept({ side, note: { text: (shown) => keptText(r, (x) => fmt(x, "len"), shown).replace(/^(?=.)/, side === "front" ? "Front chamber: " : "Rear chamber: "), applied } });
  const keptFb = kept?.side === "front" ? fbIn(b.frontOpening, b.front, b.frontPrs, b.frontVb_l) : fbIn(b.rearOpening, b.rear, b.rearPrs, p.vb_l);
  const note = kept && settleNote(kept.note, b, keptFb);
  if (kept && note && note !== kept.note) setKept({ ...kept, note });
  const onFrontVb = (frontVb_l: number) => {
    const r = keepChamber("front", b.frontOpening, b.front, b.frontPrs, b.frontVb_l, frontVb_l);
    const applied = change({ frontVb_l, ...(r?.kept ? (b.frontOpening === "port" ? { front: { ...b.front, ...(r.patch as Partial<PortFields>) } } : { frontPrs: (r.patch as { groups: PrGroupState[] }).groups }) : {}) });
    noteKept("front", r, applied);
  };
  const onRearVb = (vb_l: number) => {
    if (b.order === "4") return set({ vb_l });
    const r = keepChamber("rear", b.rearOpening, b.rear, b.rearPrs, p.vb_l, vb_l * actingOf(p));
    const applied = change({ vb_l, ...(r?.kept ? (b.rearOpening === "port" ? { rear: { ...b.rear, ...(r.patch as Partial<PortFields>) } } : { rearPrs: (r.patch as { groups: PrGroupState[] }).groups }) : {}) });
    noteKept("rear", r, applied);
  };
  const rearOpen = b.order !== "4";
  const into = b.order === "6s" ? "into the front chamber" : "to the outside";
  const opening = (o: ChamberOpening, port: PortFields, prs: PrGroupState[]) =>
    o === "port" ? `Port · ${portText(port, fmt)}` : `${prs.reduce((n, g) => n + g.count, 0)} PR${prs.length > 1 || prs[0]!.count > 1 ? "s" : ""} · ${prShort(prs[0]!.prName)}`;
  const typeHelp =
    "4th order: a closed rear chamber, the front open to the outside. 6th parallel: both chambers open to the outside. 6th series: the rear chamber opens into the front, which opens to the outside. " +
    `The driver sits in the wall between the chambers. All the sound comes out of the ${rearOpen && b.order === "6p" ? "two chambers' openings" : "front chamber's opening"}, so expect a band-limited response.`;
  return (
    <>
      <div className="bx-body">
        <Choose help={typeHelp} helpOptions={false} label="Type" value={b.order} options={BP_ORDERS} onChange={(order) => set({ order })} />
        <Num help="Air volume of the front chamber (the one the cone fires into). A new volume keeps the chamber's tuning: its port is re-cut (or its PRs' mass re-set)." label="Front Vb" q="vol" value={b.frontVb_l} onChange={onFrontVb} />
        <VbField label="Rear Vb" vb_l={p.built_l} value={b.vb_l} linked={p.linked} onChange={onRearVb} />
        {keptNoteText(note, b, keptFb) && <p className="hint">{keptNoteText(note, b, keptFb)}</p>}
        {p.onSize && (
          <div className="bx-actions">
            <Button
              variant="ghost"
              onClick={p.onSize}
              disabled={p.linked}
              title={
                p.linked
                  ? "The volume calculator sets the rear chamber: unlink it to size both chambers."
                  : "Both chambers, their ports and tunings for the lowest flat band (up to at least 80 Hz) in the same total volume. Undo takes it back."
              }
            >
              <Sparkle />
              Size this bandpass
            </Button>
          </div>
        )}
      </div>
      <Section icon="port" title="Front chamber" value={opening(b.frontOpening, b.front, b.frontPrs)}>
        <Choose help="How this chamber opens to the outside: through a port, or through passive radiators." helpOptions={false} label="Opening" value={b.frontOpening} options={OPENINGS} onChange={(frontOpening) => set({ frontOpening })} />
        {b.frontOpening === "port" ? (
          <>
            <PortEditor
              port={b.front}
              vb_l={b.frontVb_l}
              air={p.air}
              ec={p.ec}
              onChange={(front) => set({ front })}
              sizeMark={over(p.portCtx.portVelocity) ? <IssueMark id={portIssue} /> : undefined}
              checks={<PortChecks v={b.front} vb_l={b.frontVb_l} air={p.air} ec={p.ec} portIssue={portIssue} ctx={{ portVelocity: p.portCtx.portVelocity, internalMax_cm: null, portLimit: p.portCtx.portLimit, portVelocityAt: p.portCtx.portVelocityAt }} />}
            />
          </>
        ) : (
          <ChamberPrs
            groups={b.frontPrs}
            vb_l={b.frontVb_l}
            air={p.air}
            db={p.db}
            onChange={(frontPrs) => set({ frontPrs })}
          />
        )}
      </Section>
      {rearOpen && (
        <Section icon="port" title="Rear chamber" value={opening(b.rearOpening, b.rear, b.rearPrs)}>
          <Choose help={`How this chamber opens ${into}: through a port, or through passive radiators.`} helpOptions={false} label="Opening" value={b.rearOpening} options={OPENINGS} onChange={(rearOpening) => set({ rearOpening })} />
          {b.order === "6p" && (
            <Num
              label="Apart"
              q="len"
              value={b.ventDistance_cm ?? 0}
              min={0}
              help={`How far this chamber's opening is from the front chamber's (0 = side by side). ${PATH_HELP}`}
              onChange={(x) => set({ ventDistance_cm: x > 0 ? x : undefined })}
            />
          )}
          {b.rearOpening === "port" ? (
            <>
              <PortEditor
                port={b.rear}
                vb_l={p.vb_l}
                air={p.air}
                ec={p.ec}
                onChange={(rear) => set({ rear })}
                sizeMark={over(p.portCtx.rearPortVelocity) ? <IssueMark id={portIssue} /> : undefined}
                checks={<PortChecks v={b.rear} vb_l={p.vb_l} air={p.air} ec={p.ec} portIssue={portIssue} ctx={{ portVelocity: p.portCtx.rearPortVelocity, internalMax_cm: p.portCtx.internalMax_cm, boxMode_hz: p.portCtx.boxMode_hz, portLimit: p.portCtx.portLimit }} />}
              />
            </>
          ) : (
            <ChamberPrs
              groups={b.rearPrs}
              vb_l={p.vb_l}
              air={p.air}
              db={p.db}
              onChange={(rearPrs) => set({ rearPrs })}
            />
          )}
        </Section>
      )}
      <Section icon="sliders" title="Box losses" value={b.losses ? "Per chamber" : "As in Settings"}>
        <BandpassLossesEditor
          losses={b.losses}
          shared={p.losses}
          frontPort={b.frontOpening === "port"}
          rearPort={rearOpen ? b.rearOpening === "port" : null}
          onChange={(losses) => set({ losses })}
        />
      </Section>
    </>
  );
}

/** A box's stuffing, in a few words for its section: "None", "Lined walls", "Fibre 8 g/L". */
const stuffingText = (st: Stuffing | undefined) =>
  !st || st.mode === "none"
    ? "None"
    : st.mode === "lined"
      ? "Lined walls"
      : st.mode === "fill"
        ? `Fibre ${short(st.gL)} g/L`
        : `${st.gain_pct >= 0 ? "+" : ""}${short(st.gain_pct)} % · Qa ${short(st.qa)}`;

export function DesignCard(props: {
  /** In a multi-way speaker: the box this way puts in the speaker (shown on the card's header). */
  speaker?: { inSpeaker: boolean; onUse: () => void };
  design: DesignState;
  color: string;
  /** The volume it acts as (with stuffing) and the net volume as built. */
  vb_l: number;
  built_l: number;
  linked: boolean;
  canDelete: boolean;
  db: DbIndex | null;
  air: Air;
  /** Port end correction in use (System → Settings → Ports). */
  ec: number;
  align: AlignmentDriver | null;
  drivers: number;
  portCtx: PortContext;
  /** Ported boxes: a port that fits when a preset's box is too small for the current one. */
  pickPort?: PortPicker;
  /** Box losses from Settings (a bandpass can override them per chamber). */
  losses: ChamberLosses;
  /** Open the volume calculator for this design (linking it). */
  onDimensions: () => void;
  /** For the passive radiator finder. */
  finder: FinderContext;
  /** A finder result applied to a PR design (an undoable step). */
  onFound: (d: DesignState, patch: Partial<PrDesign>, summary: string, physical?: PrPhysical) => void;
  /** Stop taking the volume from the calculator (keeping the current volume). */
  onUnlink: () => void;
  onChange: (d: DesignState) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onPrPhysical: (x: PrPhysical) => void;
  /** Fitting stuffing to a measured impedance sweep (sealed, ported and PR designs). */
  fit?: StuffingFitContext;
  /** Transmission lines: simulated tuning. */
  lineFb?: number | null;
  /** Open baffles: add the Dipole EQ for this design. */
  onDipoleEq?: () => void;
  /** Bandpass: re-size for the driver within its present volume. */
  onSizeBandpass?: () => void;
  /** Transmission lines: replace the driver with one read from a Hornresp record. */
  onImportDriver?: (x: ImportedDriver) => void;
  /** Transmission lines: all the drivers' displacement (L) and the wall thickness (mm). */
  driverDisp_l?: number;
  driverCutout_mm?: number;
  wall_mm?: number;
  /** The volume calculator's outside depth when it's linked to this design (box or wedge), for a port on the back. */
  backDepth_cm?: number | null;
  /** A design's response for the Preset picker's curves. */
  preview?: (d: DesignState) => PresetPreview | null;
  /** Folded to its header and a one-line summary (phones and desktop alike). */
  folded?: boolean;
  onFold?: (folded: boolean) => void;
  glance?: DesignGlance;
}) {
  const d = props.design;
  // What the box acts as over what is built: stuffing, or Qa's volume gain.
  const fill = props.built_l > 0 ? props.vb_l / props.built_l : stuffFactor(d);
  const common = {
    color: props.color,
    vb_l: props.vb_l,
    built_l: props.built_l,
    fill,
    linked: props.linked,
    air: props.air,
    ec: props.ec,
    align: props.align,
    drivers: props.drivers,
    backDepth_cm: props.backDepth_cm ?? null,
    preview: props.preview,
    glance: props.glance,
  };
  return (
    <DesignShell
      design={d}
      color={props.color}
      canDelete={props.canDelete}
      folded={props.folded ?? false}
      onFold={props.onFold ?? (() => undefined)}
      glance={props.glance}
      linked={props.linked}
      onChange={(patch) => props.onChange({ ...d, ...patch } as DesignState)}
      onDuplicate={props.onDuplicate}
      onDelete={props.onDelete}
      onDimensions={d.kind !== "line" && d.kind !== "ib" && d.kind !== "ob" ? props.onDimensions : undefined}
      onUnlink={props.onUnlink}
      speaker={props.speaker}
    >
      <>
        {d.kind === "sealed" && <SealedBody {...common} design={d} onChange={props.onChange} />}
        {d.kind === "ib" && <IbBody {...common} design={d} onChange={props.onChange} />}
        {d.kind === "ob" && <ObBody {...common} design={d} onChange={props.onChange} sd_cm2={props.finder.driver?.sd_cm2} onDipoleEq={props.onDipoleEq} />}
        {d.kind === "vented" && <VentedBody {...common} design={d} onChange={props.onChange} portCtx={props.portCtx} pickPort={props.pickPort} />}
        {d.kind === "bandpass" && (
          <BandpassBody {...common} design={d} onChange={props.onChange} portCtx={props.portCtx} db={props.db} losses={props.losses} onSize={props.onSizeBandpass} />
        )}
        {d.kind === "line" && (
          <LineBody
            design={d}
            onChange={props.onChange}
            driver={props.finder.driver}
            sim={props.finder.sim}
            align={props.align}
            drivers={props.drivers}
            fb={props.lineFb ?? null}
            exitVelocity={props.portCtx.portVelocity}
            portLimit={props.portCtx.portLimit ?? PORT_LIMIT}
            rms={props.portCtx.rms ?? false}
            compression={props.portCtx.portCompression ?? null}
            driverDisp_l={props.driverDisp_l ?? 0}
            driverCutout_mm={props.driverCutout_mm ?? 0}
            wall_mm={props.wall_mm ?? 18}
            onImportDriver={props.onImportDriver}
          />
        )}
        {d.kind === "pr" && (
          <PrBody
            {...common}
            portCtx={props.portCtx}
            design={d}
            onChange={props.onChange}
            db={props.db}
            onPrPhysical={props.onPrPhysical}
            finder={{ ...props.finder, losses: { ql: d.ql ?? props.finder.losses.ql, qa: stuffingEffect(d.stuffing, "pr").qa ?? props.finder.losses.qa } }}
            onFound={(patch, summary, physical) =>
              // The finder and tuning work with the volume the box acts as: build the stuffed volume.
              props.onFound(d, patch.vb_l !== undefined ? { ...patch, vb_l: toBuilt(patch.vb_l, fill) } : patch, summary, physical)
            }
          />
        )}
        {stuffable(d.kind) && (
          <Section icon="stuffing" title="Stuffing" value={stuffingText(d.stuffing)}>
            <StuffingFields design={d as DesignState & { kind: StuffableKind }} built_l={props.built_l} air={props.air} ec={props.ec} fit={props.fit} onChange={props.onChange} />
          </Section>
        )}
        {stuffable(d.kind) && <LeakageSection design={d} settingsQl={props.losses.ql} onChange={props.onChange} />}
      </>
    </DesignShell>
  );
}

/**
 * Sealed, ported and PR boxes: the leak (Ql) from Settings, or this box's own, so a tight box
 * and a leaky one can be compared side by side.
 */
function LeakageSection(props: { design: DesignState; settingsQl: number; onChange: (d: DesignState) => void }) {
  const d = props.design;
  const own = d.ql !== undefined;
  const set = (ql: number | undefined) => {
    const next = { ...d, ql } as DesignState;
    if (ql === undefined) delete next.ql;
    props.onChange(next);
  };
  return (
    <Section icon="sliders" title="Leakage" value={own ? `Ql ${qText(d.ql!)}` : `Ql ${qText(props.settingsQl)} · as in Settings`}>
      <RadioCards<"shared" | "own">
        legend="Leak Ql"
        hideLegend
        value={own ? "own" : "shared"}
        options={[
          { value: "shared", title: "Same as Settings", description: `Ql ${qText(props.settingsQl)} from Settings, shared by every box` },
          { value: "own", title: "This box", description: "Its own Ql, for this box only" },
        ]}
        onChange={(v) => set(v === "own" ? props.settingsQl : undefined)}
      >
        {own && (
          <Num
            label="This box's Ql"
            help="This box's leakage loss as a Q at the tuning frequency: lower means a leakier box. Clear it for no leak."
            value={d.ql!}
            min={1}
            none={NO_LOSS}
            onChange={(ql) => set(ql)}
          />
        )}
      </RadioCards>
      <p
        className="hint"
        data-help-title="Leakage"
        data-help="Air escaping other than through the port: gaps in joints and gaskets, terminal cups, a vented pole piece, a porous dust cap. Measured boxes come out between about Ql 5 (leaky) and 20 (glued and gasketed); 7 is the classic value. Settings' default is 10, as WinISD's. Hornresp's ordinary boxes have no leakage: None matches it. The guide “Box losses” has more."
      >
        Typical 7 (default 10, as WinISD) · lower = leakier
      </p>
    </Section>
  );
}

/** Each box type's icon (the + Box menu draws it in the colour the new box gets). */
const KIND_ICON: Record<DesignKind, IconName> = { sealed: "box", vented: "port", pr: "radiator", bandpass: "box", line: "line", ib: "baffle", ob: "dipole" };

const ADD_KINDS: { kind: DesignKind; what: string }[] = [
  { kind: "sealed", what: "Simplest: tight bass with a gentle roll-off" },
  { kind: "vented", what: "Deeper bass from a port, tuned to a frequency" },
  { kind: "pr", what: "Like ported, with passive radiators instead of a port: no chuffing" },
  { kind: "bandpass", what: "Driver between two chambers: loud over a narrow band" },
  { kind: "line", what: "A folded line or horn behind the driver" },
  { kind: "ib", what: "In a wall, floor or ceiling, its back to an attic, garage or the next room" },
  { kind: "ob", what: "A free-standing board or frame, the driver's back open to the room (dipole)" },
];

/**
 * One "+ Add a box" button: a menu of the box types, each with the colour its new box will get.
 * Choosing one adds it (the caller scrolls to it) and closes the menu.
 */
export function AddBoxMenu(props: { designs: DesignState[]; max: number; onAdd: (k: DesignKind) => void }) {
  const full = props.designs.length >= props.max;
  // The colour the next box of each kind gets (the same rule as the charts: the kind's next shade).
  const nextColor = (k: DesignKind) => {
    const shades = KIND_COLORS[k];
    return shades[props.designs.filter((d) => d.kind === k).length % shades.length]!;
  };
  return (
    <Menu
      className="bx-add"
      label="Box"
      ariaLabel="Add a box"
      listLabel="Box type"
      icon="plus"
      caret={false}
      disabled={full}
      title={full ? `Up to ${props.max} designs: delete one to add another` : "Add a box"}
      // The side panel is a scroll box that would clip the list: pinned to the window under the button (from 768 px), as wide as its items.
      pinned="content"
      items={ADD_KINDS.map(({ kind, what }) => ({
        label: KIND_LABEL[kind],
        title: what,
        icon: (
          <span className="bx-add-icon" style={{ "--bx-color": nextColor(kind) } as CSSProperties}>
            <Icon name={KIND_ICON[kind]} />
          </span>
        ),
        onSelect: () => props.onAdd(kind),
      }))}
    />
  );
}
