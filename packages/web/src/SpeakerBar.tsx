import { type ReactNode, useId, useRef, type KeyboardEvent } from "react";
import { WayBadge } from "./AddWaySheet.tsx";
import { Button, Hint, Menu, type MenuItem } from "./ui/index.ts";
import { Icon } from "./Icon.tsx";
import { allWays, MAX_WAYS, wayCountLabel, wayName, type WayXo } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { boxSummary } from "./wayStyle.ts";

const driverOf = (w: AppState) => w.driverName.trim() || "Unnamed driver";

/** The box a way puts in the speaker, short: "Ported 60 L", "chamber 5.4 L", "woofer 1's box", "no box". A line's volume is less its drivers, as on its card and in the Boxes table. */
export function wayBoxText(project: AppState, i: number): string {
  const roles = project.speaker.ways ?? [];
  const x = roles[i]!;
  const host = roles.find((o) => o.id === x.sharesBoxWith);
  return boxSummary(allWays(project)[i]!, x.inSpeaker, host ? wayName(project, roles.indexOf(host)).toLowerCase() : undefined, !!x.chamberIn, project.settings.units);
}

/** A way that plays its own files (not its box): which kind of data it plays. */
const sourceOf = (s: AppState, x: WayXo) =>
  x.source.kind !== "sim" && x.source.frd && s.speaker.files?.[x.source.frd] ? (x.source.kind === "measured" ? "Measured data" : "Datasheet data") : null;

/**
 * The ways of a multi-way speaker, lowest first, above the panel tabs. Picking one shows its
 * driver, boxes and charts (everything below is that way's). Arrow keys move between ways.
 */
/** The Speaker bar's System tab, as a selection. */
export const SYSTEM = -1;
/** The Speaker bar's Build (the whole speaker's cabinet), as a selection. */
export const BUILD = -2;

export function SpeakerBar(props: {
  project: AppState;
  sel: number;
  onSelect: (i: number) => void;
  onAdd: () => void;
  canAdd: boolean;
  system?: boolean;
  /** At the bar's end (desktop): the Checks badge. */
  extra?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  const ways = allWays(props.project);
  const roles = props.project.speaker.ways ?? [];
  const onKey = (e: KeyboardEvent) => {
    // Only on a tab: Add and the Checks badge in the same bar keep their own keys.
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || (e.target as HTMLElement).getAttribute("role") !== "tab") return;
    // The ways, then System and Build (when there are) as the last tabs.
    const tabs = [...ways.map((_, i) => i), ...(props.system ? [SYSTEM, BUILD] : [])];
    const n = tabs.length;
    const at = Math.max(0, tabs.indexOf(props.sel));
    e.preventDefault();
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    props.onSelect(tabs[j]!);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[j]?.focus();
  };
  return (
    <nav className="speaker-bar" aria-label="Speaker" data-top-bar ref={ref} onKeyDown={onKey}>
      {/* One tab list: the ways, then (after Add) System and Build, which it owns across the Add button. */}
      <div className="ways" role="tablist" aria-label="Ways" aria-owns={props.system ? `${id}-system ${id}-build` : undefined} data-many={ways.length > 2 || undefined}>
        {ways.map((w, i) => {
          const role = roles[i]!.role;
          return (
            <Button key={roles[i]!.id} variant="ghost" role="tab" aria-label={wayName(props.project, i)} title={`${wayName(props.project, i)}: ${driverOf(w)}`} aria-selected={props.sel === i} tabIndex={props.sel === i ? 0 : -1} className={`way-tab${props.sel === i ? " on" : ""}`} onClick={() => props.onSelect(i)}>
              <WayBadge role={role} />
              <span className="way-text">
                <b>{wayName(props.project, i)}</b>
                {/* The box in the speaker (or the data it plays); the driver is on the way's Driver tab and in the tooltip. */}
                <small>{sourceOf(props.project, roles[i]!) ?? wayBoxText(props.project, i)}</small>
              </span>
            </Button>
          );
        })}
      </div>
      {props.canAdd && (
        <Button icon="plus" className="add" aria-label="Add a way…" title="Add a way…" onClick={props.onAdd}>
          <span className="add-text">Add</span>
        </Button>
      )}
      {/* At the limit + Add goes: say so where it was (#1253 item 7). */}
      {!props.canAdd && ways.length >= MAX_WAYS && <Hint>{MAX_WAYS} ways is the most</Hint>}
      {props.system && (
        <div className="ways-end">
          <Button id={`${id}-system`} variant="ghost" role="tab" icon="passive" aria-label="System" title={ways.length > 1 ? "System: input, crossover and listening for all ways together" : "System: input, crossover parts and listening"} aria-selected={props.sel === SYSTEM} tabIndex={props.sel === SYSTEM ? 0 : -1} className={`way-tab system-tab${props.sel === SYSTEM ? " on" : ""}`} onClick={() => props.onSelect(SYSTEM)}>
            <span className="way-text">
              <b>System</b>
              <small>{ways.length > 1 ? `${wayCountLabel(props.project)}-way crossover` : "Crossover, listening"}</small>
            </span>
          </Button>
          <Button id={`${id}-build`} variant="ghost" role="tab" icon="wrench" aria-label="Build" title="Build: the whole speaker's cabinet" aria-selected={props.sel === BUILD} tabIndex={props.sel === BUILD ? 0 : -1} className={`way-tab system-tab build-tab${props.sel === BUILD ? " on" : ""}`} onClick={() => props.onSelect(BUILD)}>
            <span className="way-text">
              <b>Build</b>
              <small>Cut list, 3D</small>
            </span>
          </Button>
        </div>
      )}
      {props.extra && <span className="speaker-bar-end">{props.extra}</span>}
    </nav>
  );
}

/**
 * The Speaker bar under 768 px: the bottom bar's first slot, showing the open way (or System /
 * Build / Settings); its menu lists the ways, Add a way…, System, Build and Settings.
 */
export function WaySwitcher(props: {
  project: AppState;
  sel: number;
  onSelect: (i: number) => void;
  onAdd: () => void;
  canAdd: boolean;
  settings: { open: boolean; onSelect: () => void };
}) {
  const ways = allWays(props.project);
  const roles = props.project.speaker.ways ?? [];
  const open = props.sel >= 0 ? Math.min(props.sel, ways.length - 1) : props.sel;
  const label = props.settings.open ? "Settings" : open === SYSTEM ? "System" : open === BUILD ? "Build" : wayName(props.project, open);
  const lead = props.settings.open ? <Icon name="gear" /> : open === SYSTEM ? <Icon name="passive" /> : open === BUILD ? <Icon name="wrench" /> : <WayBadge role={roles[open]!.role} />;
  const items: MenuItem[] = [
    { kind: "heading", label: "Ways" },
    ...ways.map(
      (_, i): MenuItem => ({
        label: wayName(props.project, i),
        icon: <WayBadge role={roles[i]!.role} />,
        detail: sourceOf(props.project, roles[i]!) ?? wayBoxText(props.project, i),
        checked: open === i,
        onSelect: () => props.onSelect(i),
      }),
    ),
    ...(props.canAdd ? [{ label: "Add a way…", icon: <Icon name="plus" />, onSelect: props.onAdd }] : ways.length >= MAX_WAYS ? [{ kind: "heading" as const, label: `${MAX_WAYS} ways is the most` }] : []),
    { kind: "separator" },
    { label: "System", icon: <Icon name="passive" />, detail: ways.length > 1 ? `${wayCountLabel(props.project)}-way crossover` : "Crossover, listening", checked: open === SYSTEM && !props.settings.open, onSelect: () => props.onSelect(SYSTEM) },
    { label: "Build", icon: <Icon name="wrench" />, detail: "Cut list, 3D", checked: open === BUILD, onSelect: () => props.onSelect(BUILD) },
    { label: "Settings", icon: <Icon name="gear" />, checked: props.settings.open, onSelect: props.settings.onSelect },
  ];
  return <Menu label={label} ariaLabel={`View: ${label}`} bar className="way-switch" lead={lead} items={items} />;
}
