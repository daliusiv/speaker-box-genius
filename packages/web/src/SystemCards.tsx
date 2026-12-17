import type { ReactNode } from "react";
import type { SpeakerBlock } from "./speaker.ts";
import type { SpeakerResult } from "./speakerSim.ts";
import type { AppState } from "./state.ts";
import { isBsc } from "./crossoverPreset.ts";
import { unitOf } from "./units.ts";
import { Choose } from "./components.tsx";
import { ActionRow, Button, Card, FieldRow, FileButton, Hint, MenuSelect, NumberField, Section, Switch, HelpText } from "./ui/index.ts";

export type SystemTab = "ways" | "parts" | "settings";
/** System's tabs: the ways (input → crossover → ways → listening), the parts list, the speaker's settings. */
export const SYSTEM_TABS: { id: SystemTab; label: string }[] = [
  { id: "ways", label: "Ways" },
  { id: "parts", label: "Parts" },
  { id: "settings", label: "Settings" },
];

const half = (v: number) => Math.round(v * 2) / 2;

/**
 * System › Ways, first card: what's in front of the crossover (high-pass and EQ), for every way.
 * The sections come from System (passed in, so this file doesn't pull in the chart code).
 */
export function InputCard(props: { children: ReactNode }) {
  return (
    <Card title="Input" flush about="Before the crossover: every way gets these.">
      {props.children}
    </Card>
  );
}

/**
 * System › Ways, last card: how the speaker meets the room and the listener. Mounting (the
 * baffle step on or off), room gain (passed in), the listening point and the reverse-null check.
 */
export function ListeningCard(props: {
  project: AppState;
  result: SpeakerResult;
  onBaffle: (patch: Partial<AppState["baffle"]>) => void;
  onListening: (patch: Partial<SpeakerBlock["listening"]>) => void;
  angles: boolean;
  onAngles: (on: boolean) => void;
  /** Reverse-null check: the way flipped in the sums only, and the measured system file shown over them. */
  nullWay: string | null;
  onNullWay: (id: string | null) => void;
  overlayName: string | null;
  onOverlay: (f: File | null) => void;
  roomGain: ReactNode;
  /** Baffle step → Compensate: the one low shelf it owns in Input → EQ (null: none). */
  shelf?: { freq: number; gain_db: number; on: boolean } | null;
  /** Set that shelf at the step (gain null: remove it). */
  onShelf?: (freq: number, gain_db: number | null) => void;
}) {
  const { project, result } = props;
  const xo = project.speaker.ways;
  const top = xo[xo.length - 1]!;
  const topName = result.ways[xo.length - 1]?.name.toLowerCase() ?? "tweeter";
  const ly = result.listening.y_cm ?? 0;
  const free = project.baffle.on;
  // Settings › Units (#1050): System's lengths follow them as the way tabs do.
  const sys = project.settings.units;
  const uDist = unitOf(sys, "dist");
  const uLen = unitOf(sys, "len");
  const q = (v: number, u: { k: number; digits: number }) => Number((v * u.k).toFixed(u.digits));
  const pointValue = `${q(result.listening.distance_m, uDist)} ${uDist.unit} · ${project.speaker.listening.y_cm === null ? `on the ${topName}` : `${q(half(ly), uLen)} ${uLen.unit} down`}`;
  // The baffle step of the lowest way on the speaker's front (where it matters).
  const fStep = free ? result.stepHz : null;
  return (
    <Card title="Listening" flush about="After the drivers: how the speaker meets the room and you.">
      <Section icon="baffle" title="Mounting" value={free ? "Free-standing" : "In a wall"}>
        <Choose<"free" | "wall">
          label="Mounting"
          value={free ? "free" : "wall"}
          options={[
            { value: "free", label: "Free-standing", short: "Standing", description: "Out in the room, on a stand or the floor: the cabinet's edges and the full baffle step. Speakers with a crossover start here.", tag: "Real speakers" },
            { value: "wall", label: "In a wall", description: "Flush in a wall or a soffit (half space): no baffle step. WinISD and Hornresp simulate this, so new single-driver projects start here.", tag: "As WinISD" },
          ]}
          onChange={(m) => props.onBaffle({ on: m === "free" })}
        />
      </Section>
      {fStep && (
        <Section icon="baffle" title="Baffle step" value={`Step at ${Math.round(fStep)} Hz`}>
          <Hint>
            Free-standing on the {q(result.baffle.width_cm, { k: uLen.k, digits: sys === "imperial" ? 1 : 0 })} × {q(result.baffle.height_cm, { k: uLen.k, digits: sys === "imperial" ? 1 : 0 })} {uLen.unit} front: the bass falls from about {Math.round(fStep * 2)} Hz, −3 dB at {Math.round(fStep)} Hz, nearly −6 dB by {Math.round(fStep / 3)} Hz. A wall or the floor behind gives some back, so most designs make up 3–4 dB.
          </Hint>
          {props.onShelf && props.shelf?.on && props.project.speaker.ways.some((w) => w.network.some((p) => !p.off && isBsc(p))) && (
            <Hint>A way already has a baffle step coil (System › Ways): use the coil or this shelf, not both.</Hint>
          )}
          {props.onShelf && (
            <FieldRow label="Compensate">
              {() => {
                const f = Math.round(fStep!);
                const sh = props.shelf ?? null;
                const preset = (db: number) => !!sh && sh.on && sh.gain_db === db && sh.freq === f;
                const value = !sh ? "Off" : `${sh.gain_db > 0 ? "+" : ""}${sh.gain_db} dB${sh.freq === f ? "" : ` at ${sh.freq} Hz`}${sh.on ? "" : " (off in EQ)"}`;
                return (
                  <MenuSelect
                    label="Compensate"
                    align="end"
                    helpOptions={false}
                    repick
                    value={!sh ? "off" : preset(3) ? "3" : preset(6) ? "6" : ""}
                    display={value}
                    options={[
                      { value: "off", label: "Off" },
                      { value: "3", label: "+3 dB (near a wall)" },
                      { value: "6", label: "+6 dB (free-standing)" },
                    ]}
                    onChange={(v) => props.onShelf!(f, v === "off" ? null : Number(v))}
                  />
                );
              }}
            </FieldRow>
          )}
        </Section>
      )}
      {props.roomGain}
      <Section icon="target" title="Listening point" value={pointValue}>
        <FieldRow label="Distance">{(id) => <NumberField id={id} value={q(result.listening.distance_m, uDist)} unit={uDist.unit} positive onChange={(v) => v && props.onListening({ distance_m: Math.max(0.1, Math.min(20, v / uDist.k)) })} />}</FieldRow>
        <FieldRow label="Height on the baffle" help="Where the listening axis meets the baffle, from its top (0) to its bottom edge. Default: on the highest way (the tweeter), as most speakers are measured.">
          {(id) => (
            // On the baffle: from its top edge (0) to its bottom edge.
            <NumberField id={id} value={project.speaker.listening.y_cm === null ? undefined : q(project.speaker.listening.y_cm, uLen)} placeholder={String(q(half(ly), uLen))} unit={uLen.unit} min={0} max={q(result.baffle.height_cm, uLen)} onChange={(v) => props.onListening({ y_cm: v === undefined ? null : v / uLen.k })} />
          )}
        </FieldRow>
        <FieldRow label="Vertical angles" help="Faint sums at ±15° and ±30° above and below the axis, from the drivers' positions and offsets. Geometry only: the drivers' own off-axis response isn't included.">
          {(id) => <Switch id={id} checked={props.angles} onChange={props.onAngles} />}
        </FieldRow>
      </Section>
      <Section icon="wave" title="Check with a reverse null" value={props.nullWay ? "On" : props.overlayName ? "Measurement loaded" : "Off"}>
        <HelpText text="The acoustic offsets near a crossover are estimates. Measure the speaker with one way's polarity reversed, load that measurement here, flip the same way below, then move its acoustic offset until the simulated null lands where the measured one is." />
        <FieldRow label={`Flip the ${topName}`} help="In the System charts only, while you check: nothing is saved.">
          {(id) => <Switch id={id} checked={props.nullWay === top.id} onChange={(on) => props.onNullWay(on ? top.id : null)} />}
        </FieldRow>
        <ActionRow>
          <FileButton accept=".frd,.txt,.csv" onFile={(f) => props.onOverlay(f)}>
            {props.overlayName ? "Replace measurement…" : "Load measured system…"}
          </FileButton>
          {props.overlayName && (
            <Button variant="ghost" icon="trash" onClick={() => props.onOverlay(null)}>
              {props.overlayName}
            </Button>
          )}
        </ActionRow>
      </Section>
    </Card>
  );
}
