import { useEffect, useState, type ReactNode } from "react";
import { Sparkle } from "./Logo.tsx";
import { Choose, Num } from "./components.tsx";
import { IssueLine } from "./Checks.tsx";
import { Button, Card, Chip, FieldRow, Notice, RadioCards, Section, Segmented, HelpText, type MenuOption } from "./ui/index.ts";
import type { WedgeDim } from "./WedgeDiagram.tsx";
import { useUnits } from "./units.ts";
import { actingFactor, dimensionsFor, linkVolume, linkedDesign, solveWedgeFor, volumeFor, wedgeToVolume } from "./sim.ts";
import { stuffFactor } from "./stuffing.ts";
import type { AppState, ShapeKind } from "./state.ts";
import { ChamberRows, ChamberSection, type ChamberView } from "./ChamberUI.tsx";
import type { ChamberShape } from "./speaker.ts";
import { WedgeFit, WedgeSize } from "./WedgeFields.tsx";
import { MAX_SIZE_CM, maxWall_mm, reshape } from "./cabinetLimits.ts";
import type { ExtraSpace } from "./cabinet.ts";
import type { CabinetPlan, Solve } from "./sections.ts";
import { Hint, Switch } from "./ui/index.ts";

const SHAPES: MenuOption<ShapeKind>[] = [
  { value: "box", label: "Box", description: "Six flat panels", tag: "Default" },
  { value: "wedge", label: "Car wedge", description: "One sloped panel, optional upright lip, for a car boot or behind a seat" },
  { value: "cylinder", label: "Cylinder", description: "A tube with two end caps, like a Sonotube" },
  { value: "sphere", label: "Sphere", description: "A ball: no parallel walls" },
  // Was "Truncated pyramid": the id stays "frustum" so older links still open.
  { value: "frustum", label: "Tapered", description: "Sloped on all four sides, like a pyramid" },
];

/** Build › Box › Speakers (#1127): one, or a pair. */
const SPEAKER_COUNTS = [
  { value: "1", label: "1" },
  { value: "2", label: "2" },
] as const;

/** Build › Box › Speakers (#1127): the box card's row, and the line / open-baffle / infinite-baffle builds' Box card (#1151). */
export function SpeakersRow(props: { speakers: { value: 1 | 2; onChange: (n: 1 | 2) => void } }) {
  return (
    <FieldRow label="Speakers" help="How many to build: the cut list, sheet layout and parts lists count for all of them.">
      {(id) => <Segmented id={id} label="Speakers" value={String(props.speakers.value) as "1" | "2"} options={SPEAKER_COUNTS} onChange={(x) => props.speakers.onChange(x === "2" ? 2 : 1)} />}
    </FieldRow>
  );
}

export function VolumePanel(props: {
  state: AppState;
  onChange: (v: AppState["volume"]) => void;
  /** One cabinet: the chambers built in this box, and what they can change. */
  chambers?: ChamberView[];
  onChamberShape?: (way: number, shape: ChamberShape) => void;
  onChamberVb?: (way: number, vb_l: number) => void;
  onOpenWay?: (way: number) => void;
  onOpenLayout?: () => void;
  /**
   * A multi-way speaker's cabinet: the box it's built for (the woofer's box in the speaker) instead
   * of Used by; outside-size changes go to `onSize` with the extra-space choice; the sealed space below.
   */
  speaker?: {
    /** Built for: which of the lowest way's boxes the cabinet is built for (BoxInSpeakerField). */
    boxField: ReactNode;
    /** The lowest way's name, lower case ("woofer", "subwoofer", "driver"…). */
    way: string;
    /** One way: the box follows the cabinet size (D9), so no extra-space choice or space below. */
    one: boolean;
    onSize: (patch: Partial<Pick<AppState["volume"], "width_cm" | "height_cm" | "depth_cm" | "wall_mm">>) => void;
    mode: ExtraSpace;
    onMode: (m: ExtraSpace) => void;
    note: string | null;
    below_cm: number;
    onBelow: (cm: number) => void;
    /** One cabinet for every way (sections.ts): the worked-out side, and the plan it comes from. */
    plan?: CabinetPlan | null;
    onSolve?: (solve: Solve) => void;
  };
  /** Edge diffraction (the baffle's edges on every way's response): first in the card (D10). */
  edge?: { on: boolean; onChange: (on: boolean) => void };
  /** How many speakers are built (#1127): the last row above Shape. */
  speakers?: { value: 1 | 2; onChange: (n: 1 | 2) => void };
}) {
  const s = props.state;
  const v = s.volume;
  const plan = props.speaker?.plan ?? null;
  const set = <K extends keyof AppState["volume"]>(k: K, val: AppState["volume"][K]) => {
    // A speaker's cabinet: its size goes through the extra-space choice (the woofer's box kept as chosen).
    if (props.speaker && v.shape === "box" && (k === "width_cm" || k === "height_cm" || k === "depth_cm" || k === "wall_mm")) props.speaker.onSize({ [k]: val });
    else props.onChange({ ...v, [k]: val });
  };
  // A multi-way cabinet's size is sent once typed (Enter or leaving the box), not per keystroke:
  // "70" typed over "54" went through 7 cm first, the woofer's box shrank to nothing, and that
  // nothing was then the volume kept at 70 cm.
  const sizeCommit = props.speaker && !props.speaker.one ? ("done" as const) : undefined;
  const { fmt, system, unit } = useUnits();
  const target = linkedDesign(s);
  const r = volumeFor(s, target);
  const fill = target ? actingFactor(s, target) : 1;
  // Fields for parts the linked design doesn't have are hidden (unlinked: all shown).
  const rearOf = (d: typeof target) => (d?.kind === "bandpass" && d.order !== "4" ? d.rearOpening : null);
  const hasPr = !target || target.kind === "pr" || rearOf(target) === "pr";
  const hasPort = !target || target.kind === "vented" || rearOf(target) === "port";
  const linkOptions: MenuOption<string>[] = [
    { value: "none", label: "No design", description: "This box is sized on its own" },
    ...s.designs.filter((d) => d.kind !== "line" && d.kind !== "ib" && d.kind !== "ob").map((d) => ({ value: d.id, label: d.name || d.id })),
  ];

  // Find dimensions for a target volume (what the box volume will be in the simulation).
  const netNow = Math.max(0.1, Math.round(r.net_l * 10) / 10);
  const [aim, setAim] = useState(netNow);
  // The target follows the box as it changes elsewhere (it was left at an old value).
  useEffect(() => setAim(netNow), [netNow]);
  // null = the shape's default (the first option below).
  const [proportions, setProportions] = useState<Sizing | null>(null);
  const ratioOptions: MenuOption<Sizing>[] =
    v.shape === "box"
      ? [
          { value: "keep", label: "Keep shape", description: "The box's current proportions" },
          { value: "golden", label: "Golden ratio", short: "Golden", description: "Spreads its internal standing waves" },
        ]
      : v.shape === "cylinder"
        ? [
            { value: "length", label: "Keep diameter", short: "Keep ⌀", description: "Finds the tube's length (tubes come in set sizes)" },
            { value: "keep", label: "Keep shape" },
          ]
        : v.shape === "wedge"
          ? [
              { value: "keep", label: "Scale all", description: "The whole wedge, the slope stays" },
              { value: "width", label: "Width" },
              { value: "height", label: "Height" },
              { value: "topDepth", label: "Top depth" },
              { value: "bottomDepth", label: "Bottom depth", short: "Bottom" },
              { value: "lip", label: "Lip height" },
            ]
          : [{ value: "keep", label: "Keep shape" }];
  // The choice in force for this shape (a tube defaults to keeping its diameter: tubes come in set sizes).
  const ratio = proportions && ratioOptions.some((o) => o.value === proportions) ? proportions : ratioOptions[0]!.value;
  const [found, setFound] = useState("");
  // `design`: whose deductions count (the linked one, or the design a one-tap size is for).
  const find = (aimAt = aim, design = target) => {
    if (v.shape === "wedge" && ratio !== "keep" && ratio !== "golden" && ratio !== "length") {
      const r = solveWedgeFor(s, design, ratio, aimAt);
      if (!r) {
        setFound(`No size reaches ${fmt(aimAt, "vol", 1)}: the deductions alone are larger. Lower them or aim higher.`);
        return;
      }
      const next = wedgeToVolume(v, r.ok ? r.dims : r.nearest);
      const got = volumeFor({ ...s, volume: next }, design).net_l;
      if (r.ok) {
        props.onChange(next);
        setFound(`Done: ${describe(next, fmt)} gives ${fmt(got, "vol", 2)}.`);
      } else {
        setFound(`Target not reachable with these locks. Nearest: ${describe(next, fmt)}, ${fmt(got, "vol", 2)}. Solve for another dimension, or keep the proportions.`);
      }
      return;
    }
    // The proportions as asked: an explicit size, not grown to fit the drivers (Checks says when they don't).
    const dims = dimensionsFor(s, design, aimAt, ratio === "golden" || ratio === "length" ? ratio : "keep", false);
    if (!dims) {
      setFound(`No size reaches ${fmt(aimAt, "vol", 1)}: the deductions alone are larger. Lower them or aim higher.`);
      return;
    }
    props.onChange(dims);
    const got = volumeFor({ ...s, volume: dims }, design).net_l;
    setFound(`Done: ${describe(dims, fmt)} gives ${fmt(got, "vol", 2)}.`);
  };

  // Not linked: the calculator sizes a box of its own. Offer the first box design's volume as the
  // target in one tap, without linking (linking would set that design's volume from this box).
  const offer = target ? undefined : s.designs.find((d) => d.on && (d.kind === "sealed" || d.kind === "vented" || d.kind === "pr"));
  const imperial = system === "imperial";
  const lenText = (cm: number) => (cm * unit("len").k).toFixed(imperial ? 1 : 0);
  const lenUnit = unit("len").unit;
  const outsideText =
    v.shape === "box"
      ? `${lenText(v.width_cm)} × ${lenText(v.height_cm)} × ${lenText(v.depth_cm)} ${lenUnit}`
      : v.shape === "wedge"
        ? `${lenText(v.width_cm)} × ${lenText(v.height_cm)} × ${lenText(v.topDepth_cm)}/${lenText(v.depth_cm)} ${lenUnit}${v.lip_cm > 0 ? ` · lip ${lenText(v.lip_cm)}` : ""}`
        : v.shape === "cylinder"
          ? `⌀ ${lenText(v.diameter_cm)} × ${lenText(v.height_cm)} ${lenUnit}`
          : v.shape === "sphere"
            ? `⌀ ${lenText(v.diameter_cm)} ${lenUnit}`
            : `${lenText(v.width_cm)} × ${lenText(v.depth_cm)} → ${lenText(v.topWidth_cm)} × ${lenText(v.topDepth_cm)}, ${lenText(v.height_cm)} ${lenUnit}`;
  const deducted = r.deductions.reduce((a, d) => a + d.litres, 0);
  const whyText = !plan ? "" : plan.floor ? `Held at ${fmt(plan.floor.mm / 10, "len", 1)} by ${plan.floor.why}.` : "Worked out: every way's box gets its Vb.";
  const [focus, setFocus] = useState<WedgeDim | null>(null);
  return (
    <Card title="Box" flush>
      <div className="bd-body">
        {props.edge && (
          <FieldRow label="Edge diffraction" help="The baffle's edges and the baffle step on every way's response (files measured on this speaker already have them).">
            {(id) => <Switch id={id} checked={props.edge!.on} onChange={props.edge!.onChange} />}
          </FieldRow>
        )}
        {plan ? null : props.speaker ? (
          props.speaker.boxField
        ) : (
          <Choose help="Which designs take their box volume from this calculator (their volume field then follows it)." helpOptions={false} label="Used by" value={target ? v.link : "none"} options={linkOptions} onChange={(x) => {
              const next = linkVolume(s, x);
              props.onChange(next);
              const d = s.designs.find((o) => o.id === x);
              setFound(d && next.link === x && s.volume.link !== x ? `Sized for “${d.name || d.id}”: ${describe(next, fmt)}, ${fmt(volumeFor({ ...s, volume: next }, d).net_l, "vol", 1)}.` : "");
            }} />
        )}
        {offer && !props.speaker && (
          <div className="bd-actions bd-start">
            <Button
              variant="ghost"
              title="Not linked to a design: this box is sized on its own. Size it to this design's volume (without linking)."
              onClick={() => {
                const l = Math.round(offer.vb_l * 10) / 10;
                setAim(l);
                // With that design's own port/PR deducted, so linking it later keeps its volume.
                find(l, offer);
              }}
            >
              <Sparkle />
              Size for {offer.name || "the first design"} ({fmt(offer.vb_l, "vol", 1)})
            </Button>
          </div>
        )}
        {props.speakers && <SpeakersRow speakers={props.speakers} />}
      </div>

      <Section icon="box" title="Shape" value={SHAPES.find((x) => x.value === v.shape)?.label}>
        <Choose<ShapeKind> label="Shape" value={v.shape} options={props.speaker && !props.speaker.one ? SHAPES.filter((x) => x.value === "box") : SHAPES} onChange={(x) => props.onChange(reshape(s, x))} />
      </Section>

      <Section icon="ruler" title="Outside size" value={`${outsideText} · ${fmt(v.wall_mm, "mm", imperial ? 2 : 0)}`}>
        {v.shape === "wedge" ? (
          <WedgeSize state={s} onChange={props.onChange} focus={focus} onFocus={setFocus} />
        ) : (
          <>
            {v.shape === "box" && (
              <>
                <Num help="Outside width of the box." label="Width" q="len" max={MAX_SIZE_CM} value={v.width_cm} commit={sizeCommit} onChange={(x) => set("width_cm", x)} />
                {plan?.solved === "height" ? <WorkedOut label="Height" value={fmt(v.height_cm, "len", 1)} why={whyText} /> : <Num help="Outside height of the box." label="Height" q="len" max={MAX_SIZE_CM} value={v.height_cm} commit={sizeCommit} onChange={(x) => set("height_cm", x)} />}
                {plan?.solved === "depth" ? <WorkedOut label="Depth" value={fmt(v.depth_cm, "len", 1)} why={whyText} /> : <Num help="Outside depth of the box (front to back)." label="Depth" q="len" max={MAX_SIZE_CM} value={v.depth_cm} commit={sizeCommit} onChange={(x) => set("depth_cm", x)} />}
              </>
            )}
            {v.shape === "cylinder" && (
              <>
                <Num help="Outside diameter of the tube. Concrete-form tubes (Sonotube) are sold by their inside diameter: add twice the wall." label="Diameter" q="len" max={MAX_SIZE_CM} value={v.diameter_cm} onChange={(x) => set("diameter_cm", x)} />
                <Num help="Outside length, end cap to end cap." label="Length" q="len" max={MAX_SIZE_CM} value={v.height_cm} onChange={(x) => set("height_cm", x)} />
              </>
            )}
            {v.shape === "sphere" && <Num help="Outside diameter of the sphere." label="Diameter" q="len" max={MAX_SIZE_CM} value={v.diameter_cm} onChange={(x) => set("diameter_cm", x)} />}
            {v.shape === "frustum" && (
              <>
                <Num help="Outside width at the bottom of the tapered box." label="Bottom W" q="len" max={MAX_SIZE_CM} value={v.width_cm} onChange={(x) => set("width_cm", x)} />
                <Num help="Outside depth at the bottom of the tapered box." label="Bottom D" q="len" max={MAX_SIZE_CM} value={v.depth_cm} onChange={(x) => set("depth_cm", x)} />
                <Num help="Outside width at the top (0 = a point, like a pyramid)." label="Top W" q="len" max={MAX_SIZE_CM} value={v.topWidth_cm} min={0} onChange={(x) => set("topWidth_cm", x)} />
                <Num help="Outside depth at the top. For a wedge sloped on one face only (a car wedge), use the Car wedge shape: it is exact." label="Top D" q="len" max={MAX_SIZE_CM} value={v.topDepth_cm} min={0} onChange={(x) => set("topDepth_cm", x)} />
                <Num help="Outside height of the tapered box." label="Height" q="len" max={MAX_SIZE_CM} value={v.height_cm} onChange={(x) => set("height_cm", x)} />
              </>
            )}
            <Num help={v.shape === "cylinder" ? "Thickness of the tube's wall. Taken off all round to get the inside volume." : "Wall thickness (e.g. 18 mm MDF). Taken off every side to get the inside volume."} label="Walls" q="mm" value={v.wall_mm} min={0} max={maxWall_mm(v)} commit={v.shape === "box" ? sizeCommit : undefined} onChange={(x) => set("wall_mm", x)} />
            {v.shape === "cylinder" && (
              <Num help="Thickness of each end cap (often thicker than the tube, e.g. two layers of 18 mm MDF). Taken off both ends. Follows the wall until you change it." label="End caps" q="mm" value={v.capWall_mm ?? v.wall_mm} min={0} max={Math.max(0, (v.height_cm * 10) / 2 - 5)} onChange={(x) => set("capWall_mm", x)} />
            )}
            {plan && props.speaker?.onSolve && (
              <Choose<Solve>
                label="Worked out"
                help="Which side of the cabinet the app works out so every way's box gets its Vb: the depth (usual), the height (when the depth is fixed by a shelf or a wall), or nothing (all three typed: room left over is closed off, too little is a Checks row)."
                value={plan.solved}
                options={[
                  { value: "depth", label: "Depth", description: "Width and height as typed", tag: "Default" },
                  { value: "height", label: "Height", description: "Width and depth as typed" },
                  { value: "none", label: "Nothing", description: "All three as typed" },
                ]}
                onChange={props.speaker.onSolve}
              />
            )}
            {!plan && props.speaker && !props.speaker.one && v.shape === "box" && (
              <div data-help="When the cabinet changes size, what the woofer's box does: keep its volume with a sealed space below (or a shallower cabinet), or grow with the cabinet, its port re-cut to keep the tuning." data-help-title="Extra space">
                {props.speaker.note && <Notice>{props.speaker.note}</Notice>}
                <RadioCards<ExtraSpace>
                  legend="When the size changes"
                  value={props.speaker.mode}
                  options={[
                    { value: "below", title: "Sealed space below", description: "A divider closes the woofer's box; the space under it stays sealed and empty", aside: <Chip>Default</Chip> },
                    { value: "thin", title: "Thinner cabinet", description: "The depth changes so the woofer's box keeps its volume" },
                    { value: "bigger", title: "Bigger woofer box", description: "The woofer's box grows with the cabinet; its port is re-cut to keep the tuning" },
                  ]}
                  onChange={props.speaker.onMode}
                />
              </div>
            )}
          </>
        )}
      </Section>

      {v.shape === "wedge" && <WedgeFit state={s} onChange={props.onChange} onFocus={setFocus} />}

      {plan && props.speaker && (
        <Section icon="chamber" title="Sealed space below" value={props.speaker.below_cm > 0 || plan.spare_cm > 0 ? `${fmt(props.speaker.below_cm + plan.spare_cm, "len", 1)}` : "None"}>
          <Num help="The inside height of a sealed space at the bottom of the cabinet, closed off by a divider: not part of any way's box. 0: none." label="Space below" q="len" value={props.speaker.below_cm} min={0} max={Math.max(0, v.height_cm - (4 * v.wall_mm) / 10 - 1)} onChange={props.speaker.onBelow} />
          {plan.spare_cm > 0 && (
            <FieldRow label="Spare room" help="Height no box needs (the worked-out side is held up, or all sides are typed): closed off below the lowest space, with the space you set.">
              {() => <span className="ui-value-row-value">{fmt(plan.spare_cm, "len", 1)}</span>}
            </FieldRow>
          )}
          <IssueLine id={`cabinet_spare:${s.speaker?.ways?.[0]?.id ?? 0}`} />
          <HelpText text="Not part of any box: leave it empty, fill it with sand for weight, or put the crossover there." />
        </Section>
      )}
      {!plan && props.speaker && !props.speaker.one && v.shape === "box" && (
        <Section icon="chamber" title="Below the woofer box" value={props.speaker.below_cm > 0 ? `Sealed · ${fmt(props.speaker.below_cm, "len", 1)}` : "None"}>
          <Num help="The inside height of the sealed space under the woofer's box, closed off by a divider. 0: the woofer's box fills the cabinet." label="Space below" q="len" value={props.speaker.below_cm} min={0} max={Math.max(0, v.height_cm - (4 * v.wall_mm) / 10 - 1)} onChange={props.speaker.onBelow} />
          <IssueLine id={`driver_below_divider:${s.speaker?.ways?.[0]?.id ?? 0}`} />
          <HelpText text="Not part of any box: leave it empty, fill it with sand for weight, or put the crossover there." />
        </Section>
      )}

      <Section icon="inside" title="Inside parts" value={`−${fmt(deducted, "vol", imperial ? 2 : 1)}`}>
        <Num help="Air each driver takes up inside the box (its displacement, from the datasheet). Filled in from the database when known (an estimate from cutout and depth otherwise)." label="Each driver" q="vol" value={v.driverDisp_l} min={0} onChange={(x) => set("driverDisp_l", x)} />
        {hasPr && <Num help="Air each passive radiator takes up inside the box." label="Each PR" q="vol" value={v.prDisp_l} min={0} onChange={(x) => set("prDisp_l", x)} />}
        {hasPort && <Num help="Wall thickness of the port tube: the tube's own volume is taken off too." label="Port wall" q="mm" value={v.portWall_mm} min={0} onChange={(x) => set("portWall_mm", x)} />}
        <Num help="Bracing, as a share of the inside volume (5% is typical for a well-braced box)." label="Bracing" unit="%" value={v.bracing_pct} min={0} onChange={(x) => set("bracing_pct", x)} />
        <Num help="Anything else inside (crossover, amplifier plate, handles), in litres. Stuffing is set on each design, not here: the fibre itself takes up only about 1% of the box." label="Other" q="vol" value={v.other_l} min={0} onChange={(x) => set("other_l", x)} />
        {props.chambers && props.chambers.length > 0 && <ChamberRows chambers={props.chambers} onOpen={(w) => props.onOpenWay?.(w)} />}
      </Section>

      {props.chambers?.map((ch) => (
        <ChamberSection key={ch.c.way} v={ch} onShape={(x) => props.onChamberShape?.(ch.c.way, x)} onVb={(l) => props.onChamberVb?.(ch.c.way, l)} onOpenLayout={props.onOpenLayout} />
      ))}

      {!plan && (<>
      <Section icon="net" title="Net volume" value={fill !== 1 ? `${fmt(r.net_l, "vol", 1)} · acts ${fmt(r.net_l * fill, "vol", 1)}` : fmt(r.net_l, "vol", 1)}>
        <IssueLine id={`box_no_room:${s.speaker?.ways?.[0]?.id ?? 0}`} />
        <table className="breakdown">
          <tbody>
            <tr>
              <th>Gross internal</th>
              <td>{fmt(r.gross_l, "vol", 2)}</td>
            </tr>
            {r.deductions.map((d) => (
              <tr key={d.label}>
                <th>− {d.label}</th>
                <td>{fmt(d.litres, "vol", 2)}</td>
              </tr>
            ))}
            <tr className="total">
              <th>Net</th>
              <td>{fmt(r.net_l, "vol", 2)}</td>
            </tr>
            {fill !== 1 && (
              <tr className="total">
                <th>Acts as ({target && stuffFactor(target) !== 1 ? "stuffing" : "Qa"})</th>
                <td>{fmt(r.net_l * fill, "vol", 2)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="hint">
          {!target
            ? "Choose a design under Used by (or use Size from dimensions… on a design) to use this volume live in the simulation."
            : `“${target.name}” uses this volume, with its own ports or passive radiators taken off.`}
        </p>
      </Section>

      <Section icon="target" title="Size for a volume" value={`Target ${fmt(aim, "vol", 1)}`}>
        <Num help="The net volume you want: Size box sets the outside dimensions for it, with the walls and everything inside taken off." label="Target" q="vol" value={aim} onChange={setAim} />
        <Choose<Sizing>
          helpOptions={false}
          help={v.shape === "cylinder" ? "Keep the tube's diameter and find its length (tubes come in set sizes), or scale the whole tube." : v.shape === "wedge" ? "Scale the whole wedge (the slope stays), or lock the other dimensions and solve for one." : "Keep the box's current proportions, or use the golden ratio (spreads its internal standing waves)."}
          label={v.shape === "wedge" ? "Solve for" : "Ratio"}
          value={ratio}
          options={ratioOptions}
          onChange={setProportions}
        />
        <div className="bd-actions bd-size">
          <Button onClick={() => find()}>
            <Sparkle />
            Size box
          </Button>
        </div>
        {found && <p className="hint">{found}</p>}
      </Section>
      </>)}
    </Card>
  );
}

/** How Size the box changes the shape: scale it (or, for a box, to the golden ratio; a tube's length only), or solve one wedge dimension. */
type Sizing = "keep" | "golden" | "length" | "width" | "height" | "topDepth" | "bottomDepth" | "lip";

/** "40 × 50 × 45 cm box" style summary of the outside size. */
function describe(v: AppState["volume"], fmt: (x: number, q: "len", digits?: number) => string): string {
  switch (v.shape) {
    case "box":
      return `a ${fmt(v.width_cm, "len", 1)} × ${fmt(v.height_cm, "len", 1)} × ${fmt(v.depth_cm, "len", 1)} box (W × H × D)`;
    case "cylinder":
      return `a cylinder ${fmt(v.diameter_cm, "len", 1)} across and ${fmt(v.height_cm, "len", 1)} long`;
    case "sphere":
      return `a sphere ${fmt(v.diameter_cm, "len", 1)} across`;
    case "wedge":
      return `a wedge ${fmt(v.width_cm, "len", 1)} wide, ${fmt(v.height_cm, "len", 1)} tall, ${fmt(v.topDepth_cm, "len", 1)} deep at the top and ${fmt(v.depth_cm, "len", 1)} at the bottom${v.lip_cm > 0 ? `, with a ${fmt(v.lip_cm, "len", 1)} lip` : ""}`;
    case "frustum":
      return `a tapered box ${fmt(v.width_cm, "len", 1)} × ${fmt(v.depth_cm, "len", 1)} at the base, ${fmt(v.topWidth_cm, "len", 1)} × ${fmt(v.topDepth_cm, "len", 1)} at the top, ${fmt(v.height_cm, "len", 1)} tall`;
  }
}

/** The cabinet's worked-out side: read-only, with a line saying why. */
function WorkedOut(props: { label: string; value: string; why: string }) {
  return (
    <FieldRow label={props.label} hint={props.why} help="Worked out so every way's box gets its Vb (Worked out, below, picks which side).">
      {() => <span className="ui-value-row-value">{props.value}</span>}
    </FieldRow>
  );
}
