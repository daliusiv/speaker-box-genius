import {
  allWays,
  canonical,
  ROLE_NAME,
  setRole,
  sourceLabel,
  sourceShort,
  speakerDesign,
  WAY_ROLES,
  wayName,
  type WayRole,
} from "./speaker.ts";
import type { AppState, DesignState } from "./state.ts";
import { builtVbOf, shownVbOf } from "./sim.ts";
import { roundVb_l } from "./presets.ts";
import { FieldButton, FieldRow, MenuSelect } from "./ui/index.ts";

const round1 = (v: number) => Math.round(v * 10) / 10;

function boxLine(view: AppState, d: DesignState | null): string {
  if (!d || d.kind === "ib") return "None: the driver's own back";
  // As built: the cabinet's net volume when Build sizes this box; a line's less its drivers.
  const vb = "vb_l" in d && d.kind !== "ob" ? ` ${roundVb_l(shownVbOf(view, d))} L` : "";
  const fb =
    "targetFb" in d && typeof d.targetFb === "number" && d.targetFb > 0
      ? ` · ${round1(d.targetFb)} Hz`
      : "";
  return `${d.name}${vb}${fb}`;
}

/** The box a way puts in the speaker, as text: "Ported 60 L · 30 Hz", a chamber or a shared box. */
export function boxInSpeakerText(project: AppState, way: number): string {
  const s = canonical(project);
  const x = s.speaker.ways[way]!;
  const host = (id: string) => wayName(s, Math.max(0, s.speaker.ways.findIndex((o) => o.id === id))).toLowerCase();
  if (x.sharesBoxWith) return `Shares the ${host(x.sharesBoxWith)}'s box`;
  const view = allWays(s)[way]!;
  return boxLine(view, speakerDesign(view, x.inSpeaker));
}

/**
 * Which of a way's boxes it puts in the speaker, as a field: a menu of the boxes on the charts (ticked:
 * the one in use), or a plain readout when there's one box, or when the way shares another's box or
 * is a chamber in it. Used on System's way cards (the box is also picked on the way's Boxes tab).
 */
/** The share row's value in the Box picker (no design has that id). */
const SHARED = "__shared__";

export function BoxInSpeakerField(props: {
  project: AppState;
  way: number;
  label: string;
  help?: string;
  onPick: (designId: string) => void;
  /** A 2.5-way's second woofer: it may use the first woofer's box instead of its own (the last item). */
  share?: { host: string; onShare: () => void };
}) {
  const s = canonical(props.project);
  const k = props.way;
  const x = s.speaker.ways[k]!;
  const view = allWays(s)[k]!;
  const d = speakerDesign(view, x.inSpeaker);
  const on = view.designs.filter((o) => o.on);
  const hostName = (id: string) =>
    wayName(
      s,
      Math.max(
        0,
        s.speaker.ways.findIndex((o) => o.id === id),
      ),
    ).toLowerCase();
  // Nothing to pick: the way has no box of its own (it shares one), or only one box is on. A
  // chamber with two or more boxes on is picked like any other (#913): the chamber takes its
  // size from that box.
  const chamber = x.chamberIn
    ? `A chamber in the ${hostName(x.chamberIn)}'s box`
    : null;
  const shared = !!x.sharesBoxWith;
  const fixed = props.share
    ? null
    : shared
      ? `Shares the ${hostName(x.sharesBoxWith!)}'s box`
      : on.length < 2
        ? (chamber ?? boxLine(view, d))
        : null;
  const help =
    chamber && fixed === null
      ? `${chamber}: the box picked here sets the chamber's size. ${props.help ?? ""}`.trim()
      : props.help;
  return (
    <FieldRow label={props.label} help={help}>
      {() =>
        fixed !== null ? (
          <span className={chamber || shared ? "box-in-speaker" : "box-in-speaker ui-calculated"}>{fixed}</span>
        ) : (
          <MenuSelect
            label={props.label}
            pinned
            align="end"
            helpOptions={false}
            repick
            value={shared && props.share ? SHARED : (d?.id ?? "")}
            display={shared && props.share ? `${props.share.host}'s box` : (d?.name ?? on[0]?.name ?? "None")}
            options={[
              ...on.map((o) => ({
                value: o.id,
                label: o.name,
                detail: "vb_l" in o && o.kind !== "ob" ? `${roundVb_l((chamber ? builtVbOf : shownVbOf)(view, o))} L` : undefined,
                // A chamber is a sealed space: another kind can be picked (its volume sizes the chamber), and says so.
                ...(chamber && o.kind !== "sealed" ? { description: "Built as a sealed chamber of this volume" } : {}),
              })),
              ...(props.share ? [{ value: SHARED, label: `${props.share.host}'s box`, divider: true }] : []),
            ]}
            onChange={(v) => (v === SHARED ? props.share!.onShare() : props.onPick(v))}
          />
        )
      }
    </FieldRow>
  );
}

/**
 * The way's place in the speaker, as rows in the Driver card: what it does (Used as), and for a way
 * with no box, a way to add one (Boxes comes back). The box it puts in the speaker is picked on its
 * Boxes tab and on System's way card; Build shows it.
 */
export function InSpeakerRows(props: {
  project: AppState;
  way: number;
  onAddBox?: () => void;
  /** Change what this way does (its name); one the low-to-high order forbids says why instead. */
  onRole: (role: WayRole) => void;
  /** A role this way can't take, and why. */
  onRoleRefused: (why: string) => void;
  /** Open the way's response-data sheet (the one System's way card opens); shown with two or more ways (#1126). */
  onResponse?: () => void;
}) {
  const s = canonical(props.project);
  const k = props.way;
  const x = s.speaker.ways[k]!;
  // What it does: every role, the ones the order forbids (a tweeter under the woofer…) saying why.
  const why = new Map<WayRole, string>();
  const roles = WAY_ROLES.map((r) => {
    const r2 = setRole(s, k, r);
    const refused =
      typeof r2 === "string"
        ? `${ROLE_NAME[r]}: ${s.speaker.ways.length > 1 ? "ways go from the lowest to the highest" : "not possible"}`
        : null;
    if (refused) why.set(r, refused);
    return { value: r, label: ROLE_NAME[r], ...(refused ? { description: "Not in this order", refused: true } : {}) };
  });
  return (
    <>
      <FieldRow label="Used as">
        {() => (
          <MenuSelect
            label="Used as"
            pinned
            align="end"
            helpOptions={false}
            repick
            value={x.role}
            display={ROLE_NAME[x.role]}
            options={roles}
            onChange={props.onRole}
            onRefused={(r) => props.onRoleRefused(why.get(r)!)}
          />
        )}
      </FieldRow>
      {props.onAddBox && (
        <FieldRow label="Box">
          {(id) => (
            <MenuSelect
              label="Box"
              id={id}
              align="end"
              helpOptions={false}
              repick
              value="none"
              display="None"
              options={[{ value: "none", label: "None" }]}
              onChange={() => {}}
              actions={[{ label: "Add a box…", onSelect: props.onAddBox! }]}
            />
          )}
        </FieldRow>
      )}
      {props.onResponse && s.speaker.ways.length > 1 && (
        <FieldRow label="Response">
          {(id) => <FieldButton select id={id} value={sourceShort(x.source)} title={sourceLabel(x.source)} aria-label={`Response: ${sourceShort(x.source)}`} onClick={props.onResponse} />}
        </FieldRow>
      )}
    </>
  );
}
