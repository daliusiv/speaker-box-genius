/**
 * Build › Ways (#1052): one row per way, in the order the drivers sit on the front (top first),
 * one open at a time. A row holds everything about its way: where its driver sits and how it's
 * mounted, its passive radiators, and its box in the cabinet (Vb, Built as, port, inside).
 */
import { ventWallName } from "./ventPlace.ts";
import { VentPlaceFields } from "./VentPlaceFields.tsx";
import { WayBadge } from "./AddWaySheet.tsx";
import { useContext } from "react";
import { ChecksContext, IssueMark } from "./Checks.tsx";
import type { BuiltAs } from "./cabinet.ts";
import { frontOf, PrMountFields, WayMountFields, type MountApi } from "./SpeakerBuild.tsx";
import { cabinetPlan, mainSpaceOff, spaceOfWay, type CabinetPlan, type Space } from "./sections.ts";
import { canonical, speakerDesign, viewOf, wayName, type WayXo } from "./speaker.ts";
import type { AppState, DesignState } from "./state.ts";
import { prGroupsOf } from "./prMounting.ts";
import { shownVbOf } from "./sim.ts";
import { track } from "./telemetry.ts";
import { Button, Card, FieldRow, MenuSelect, NumberField, Section, Subheading, ValueRow } from "./ui/index.ts";
import { useUnits } from "./units.ts";

type XoPatch = Partial<Omit<WayXo, "id" | "role">>;
const half = (v: number) => Math.round(v * 2) / 2;

export interface WaysApi {
  /** Way i's place on the front (From left, From top, Spacing). */
  onWay: (i: number, patch: XoPatch) => void;
  /** Way i's box in the speaker: its Vb. */
  onVb: (i: number, vb_l: number) => void;
  onBuiltAs: (i: number, as: BuiltAs) => void;
  /** Open way i's box on its Boxes tab. */
  onOpenBox: (i: number) => void;
  mount: MountApi;
}

/** What a way gets in the cabinet, as the row's value. */
export function spaceText(project: AppState, plan: CabinetPlan | null, i: number, vol: (l: number) => string): string {
  const s = canonical(project);
  const x = s.speaker.ways[i]!;
  if (plan?.left.includes(i)) return "Not in the cabinet";
  if (x.sharesBoxWith) {
    const h = s.speaker.ways.findIndex((w) => w.id === x.sharesBoxWith);
    return h >= 0 ? `In the ${wayName(s, h).toLowerCase()}'s box` : "Shares a box";
  }
  const sp = plan?.spaces.find((p) => p.way === i);
  if (!sp) {
    const view = viewOf(s, i);
    const d = speakerDesign(view, x.inSpeaker);
    if (!d || d.kind === "ib") return "No box";
    // One way (or a cabinet the solver doesn't size): the volume it's built at.
    return "vb_l" in d ? vol(shownVbOf(view, d)) : "";
  }
  if (sp.least_l !== null) return `${sp.shape === "section" ? "Section" : "Least"} ${vol(sp.least_l)} of ${vol(sp.vb_l)}`;
  return `${SHAPE_NAME[sp.shape]} · ${vol(sp.vb_l)}`;
}

const SHAPE_NAME: Record<Space["shape"], string> = { main: "Main space", box: "Box inside", section: "Section" };

/** The Built as menu: a short value, and each item's full name and what it does. */
const BUILT_AS: { as: BuiltAs; label: string; short: string; description: (auto: string) => string }[] = [
  { as: "auto", label: "Worked out", short: "", description: (auto) => `The app picks what gives this box its volume: now ${auto.toLowerCase()}.` },
  { as: "main", label: "The cabinet's main space", short: "Main space", description: () => "What the other boxes leave: it runs behind and beside them. One way only." },
  { as: "box", label: "A box inside", short: "Box inside", description: () => "Its own walls round the driver, as deep as its volume needs." },
  { as: "section", label: "A section across the cabinet", short: "Section", description: () => "Wall to wall and front to back, closed by dividers: can come out bigger than its volume." },
];

const builtAsOf = (x: WayXo): BuiltAs => (x.chamberShape === "main" ? "main" : x.chamberShape === "shelf" ? "section" : x.chamberShape === "box" ? "box" : "auto");

/** The ways in the order their drivers sit on the front, top first. */
export function waysTopDown(project: AppState): number[] {
  const { ways } = frontOf(project);
  return ways.map((w, i) => ({ i, y: w.placement.y_cm })).sort((a, b) => a.y - b.y || b.i - a.i).map((x) => x.i);
}

export function WaysCard(props: { project: AppState; open: number | null; onOpen: (i: number | null) => void; api: WaysApi; places?: boolean }) {
  const s = canonical(props.project);
  const plan = cabinetPlan(s);
  const { fmtVb } = useUnits();
  const vol = (l: number) => fmtVb(l, 1);
  const order = waysTopDown(s);
  const boxes = plan ? plan.spaces.length : 0;
  const off = plan ? plan.spaces.filter((sp) => sp.least_l !== null).length + (plan.spaces[0] && mainSpaceOff(plan.spaces[0]) ? 1 : 0) : 0;
  return (
    <Card title="Ways" flush>
      {plan && (
        <div className="bd-body">
          <ValueRow label="In the cabinet" help="Every way with a box gets a space of its own in the one cabinet, sized for its box's Vb; the worked-out side (Box › Outside size) closes it. A way with no box (a dome tweeter) opens into the space behind it.">
            {`${boxes} ${boxes === 1 ? "box" : "boxes"} · ${off ? `${off} to check` : "at volume"}`}
          </ValueRow>
        </div>
      )}
      {order.map((i) => (
        <WayRow key={s.speaker.ways[i]!.id} project={s} plan={plan} i={i} open={props.open === i} onToggle={(o) => props.onOpen(o ? i : props.open === i ? null : props.open)} api={props.api} vol={vol} places={props.places !== false} />
      ))}
    </Card>
  );
}

function WayRow(props: { project: AppState; plan: CabinetPlan | null; i: number; open: boolean; onToggle: (o: boolean) => void; api: WaysApi; vol: (l: number) => string; places: boolean }) {
  const { project: s, plan, i, api, vol } = props;
  const x = s.speaker.ways[i]!;
  const view = viewOf(s, i);
  const d = speakerDesign(view, x.inSpeaker);
  const name = wayName(s, i);
  const { W, H, ways } = frontOf(s);
  const { box } = useUnits();
  const w = ways[i]!;
  const sp = plan?.spaces.find((p) => p.way === i) ?? null;
  const boxed = !!d && d.kind !== "ib" && !x.sharesBoxWith;
  const prs = d?.kind === "pr" && prGroupsOf(d).some((g) => g.count > 0);
  // The row's Checks marker, only when it has an issue (the value moves over for it).
  const checks = useContext(ChecksContext);
  const markId = [`section_small:${x.id}`, `cabinet_short:${x.id}`, `cabinet_spare:${x.id}`, `cabinet_passage:${x.id}`, `box_overlap:${x.id}`, `way_shares_air:${x.id}`, `way_left_out:${x.id}`].find((id) => checks?.issues.some((k) => k.id === id));
  const mark = markId ? <IssueMark id={markId} /> : undefined;
  return (
    <Section lead={<WayBadge role={x.role} />} title={name} value={spaceText(s, plan, i, vol)} mark={mark} open={props.open} onToggle={props.onToggle}>
      <Subheading level={4}>Driver</Subheading>
      {props.places && (
        <>
          <FieldRow label="From left" help="The driver's centre, from the cabinet's outside left edge.">
            {(id) => <NumberField id={id} value={x.x_cm == null ? undefined : box.of(x.x_cm)} placeholder={String(box.of(half(w.placement.x_cm)))} unit={box.unit} min={0} max={box.of(W)} onChange={(v) => api.onWay(i, { x_cm: v === undefined ? null : box.cm(v) })} />}
          </FieldRow>
          <FieldRow label="From top" help="The driver's centre, from the cabinet's outside top edge.">
            {(id) => <NumberField id={id} value={x.y_cm == null ? undefined : box.of(x.y_cm)} placeholder={String(box.of(half(w.placement.y_cm)))} unit={box.unit} min={0} max={box.of(H)} onChange={(v) => api.onWay(i, { y_cm: v === undefined ? null : box.cm(v) })} />}
          </FieldRow>
          {view.drivers > 1 && (
            <FieldRow label="Spacing" help="Two drivers (MTM): centre to centre, one either side of the way's position.">
              {(id) => <NumberField id={id} value={x.spacing_cm == null ? undefined : box.of(x.spacing_cm)} placeholder={String(box.of(half(w.placement.spacing_cm)))} unit={box.unit} positive onChange={(v) => api.onWay(i, { spacing_cm: v === undefined ? null : box.cm(v) })} />}
            </FieldRow>
          )}
        </>
      )}
      <WayMountFields project={s} way={i} mount={api.mount} />
      {d?.kind === "vented" && boxed && s.volume.shape === "box" && (
        <>
          <Subheading level={4} divider>
            {d.count > 1 ? `Ports × ${d.count}` : d.shape === "slot" ? "Port (slot)" : "Port"}
          </Subheading>
          <VentPlaceFields project={view} d={d} g={0} wayId={x.id} onVent={(p) => api.mount.onVent(p, i)} />
        </>
      )}
      {prs && (
        <>
          <Subheading level={4} divider>
            Passive radiators
          </Subheading>
          <PrMountFields project={s} mount={api.mount} way={i} />
        </>
      )}
      {x.sharesBoxWith ? (
        <SharesBox project={s} i={i} api={api} />
      ) : boxed && d ? (
        <BoxGroup project={s} plan={plan} sp={sp} i={i} d={d} api={api} vol={vol} />
      ) : null}
    </Section>
  );
}

function SharesBox(props: { project: AppState; i: number; api: WaysApi }) {
  const s = props.project;
  const h = s.speaker.ways.findIndex((w) => w.id === s.speaker.ways[props.i]!.sharesBoxWith);
  const host = h >= 0 ? wayName(s, h) : "another way";
  return (
    <Subheading level={4} divider action={h >= 0 ? <Button variant="ghost" size="sm" icon="external" label={`Open the ${host.toLowerCase()}'s box`} onClick={() => props.api.onOpenBox(h)} /> : undefined}>
      {`Shares ${host}'s box`}
    </Subheading>
  );
}

function BoxGroup(props: { project: AppState; plan: CabinetPlan | null; sp: Space | null; i: number; d: DesignState; api: WaysApi; vol: (l: number) => string }) {
  const { project: s, plan, sp, i, d, api, vol } = props;
  const { fmt } = useUnits();
  const x = s.speaker.ways[i]!;
  const name = wayName(s, i).toLowerCase();
  const as = builtAsOf(x);
  const auto = sp ? SHAPE_NAME[sp.shape] : "";
  const cur = BUILT_AS.find((b) => b.as === as)!;
  const kind = d.kind === "vented" ? "Ported" : d.kind === "pr" ? "Passive radiators" : d.kind === "sealed" ? "Sealed" : d.name;
  const vb = "vb_l" in d ? (s.speaker.ways.length < 2 ? shownVbOf(viewOf(s, i), d) : d.vb_l) : 0;
  // One way: the box volume follows the cabinet (decision 28 Nov), so Vb is read-only here.
  const one = s.speaker.ways.length < 2;
  const len = (cm: number) => fmt(cm, "len", 1);
  const port =
    d.kind === "vented"
      ? `${d.count > 1 ? `${d.count} × ` : ""}${d.shape === "slot" ? `${len(d.slotWidth_cm)} × ${len(d.slotHeight_cm)}` : `⌀ ${len(d.diameter_cm)}`}, ${len(d.length_cm)} long`
      : d.kind === "pr"
        ? prGroupsOf(d)
            .filter((g) => g.count > 0)
            .map((g) => `${g.name || "PR"} × ${g.count}`)
            .join(", ") + (d.addedMass_g ? ` · +${Math.round(d.addedMass_g)} g` : "")
        : null;
  return (
    <>
      <Subheading level={4} divider action={<Button variant="ghost" size="sm" icon="external" label={`Open the ${name}'s box: ${kind} ${vol(vb)}`} onClick={() => api.onOpenBox(i)} />}>
        Box
      </Subheading>
      <FieldRow
        label="Vb"
        help={`The ${name}'s box volume: what it's simulated in, and what its space in the cabinet is sized for. It's the box's own setting (its Boxes tab): changing it here or there is the same. Made up of: the space's inside, less the driver, the port or passive radiators, bracing and anything else inside.`}
      >
        {(id) => (one ? <span className="ui-value-row-value">{vol(vb)}</span> : <NumberField id={id} value={vb} unit="L" positive onChange={(v) => v !== undefined && api.onVb(i, v)} />)}
      </FieldRow>
      {plan && sp && (
        <FieldRow label="Built as" mark={sp.noBox && <IssueMark id={`section_small:${x.id}`} />} help="How the cabinet gives this box its volume. Worked out: the app picks; the others are kept as you set them.">
          {() => (
            <MenuSelect
              label="Built as"
              align="end"
              helpOptions={false}
              repick
              value={as}
              display={as === "auto" ? auto : cur.short}
              options={BUILT_AS.map((b) => ({ value: b.as, label: b.label, description: b.description(auto) }))}
              onChange={(v) => {
                if (v !== "auto") track("build_option", { option: `built_as_${v}` });
                api.onBuiltAs(i, v);
              }}
            />
          )}
        </FieldRow>
      )}
      {port && <ValueRow label={d.kind === "pr" ? "PRs" : "Port"}>{port}</ValueRow>}
      {sp && <ValueRow label="Inside">{`${len(sp.inside.w / 10)} × ${len(sp.inside.h / 10)} × ${len(sp.inside.d / 10)} · ${vol((sp.inside.w * sp.inside.h * sp.inside.d) / 1e6)}`}</ValueRow>}
    </>
  );
}

/** The way whose row a pick on the front opens. */
export { spaceOfWay };
