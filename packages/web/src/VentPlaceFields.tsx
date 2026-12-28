/**
 * A port row's or PR group's place in Build's Ways row (#1065): its wall, its centre on that wall
 * (worked out by Build until typed), and how much farther than the cone that puts it. The box's
 * own setting (`vent` on the design or its PR group), so the drawings, the cut list and the charts
 * all follow it.
 */
import { IssueLine } from "./Checks.tsx";
import { track } from "./telemetry.ts";
import { Button, FieldRow, Hint, MenuSelect, NumberField, ValueRow } from "./ui/index.ts";
import { useUnits } from "./units.ts";
import { routeOf, shownPlaceOf, ventDistancesOf, ventPlaceOf, wallChoicesOf, wallFieldNames, WALL_NAME } from "./ventPlace.ts";
import type { AppState, DesignState, VentPlace } from "./state.ts";

/** What the fields write: group g's place, or (group 0) the typed distance cleared. */
export type VentPatch = { g: number; vent?: VentPlace | undefined; clearTyped?: true };

export function VentPlaceFields(props: { project: AppState; d: DesignState; g: number; wayId: string; onVent: (patch: VentPatch) => void }) {
  const { project: s, d, g } = props;
  const { fmt, box } = useUnits();
  const asked = ventPlaceOf(d, g);
  const shown = shownPlaceOf(s, d, g);
  // Build moved it (it doesn't fit where asked): the fields show where it is (U2), the Checks line says why.
  const moved = !!shown && shown.wall !== asked.wall;
  const wall = moved ? shown!.wall : asked.wall;
  const [nx, ny] = wallFieldNames(wall);
  const typedX = moved ? undefined : asked.x_cm;
  const typedY = moved ? undefined : asked.y_cm;
  const typed = (d.kind === "vented" || d.kind === "pr") && d.ventAt === "custom";
  const power = s.settings.lineSpl === "power";
  const dist = ventDistancesOf(s, d)?.[g] ?? 0;
  const route = typed ? "" : routeOf(s, d, g);
  const set = (vent: VentPlace | undefined, what: "vent_wall" | "vent_xy") => {
    track("build_option", { option: what });
    props.onVent({ g, vent });
  };
  const place = (x: number | undefined, y: number | undefined): VentPlace => ({ wall, ...(x !== undefined ? { x_cm: x } : {}), ...(y !== undefined ? { y_cm: y } : {}) });
  const len = (cm: number) => fmt(cm, "len", 1);
  return (
    <>
      <FieldRow label="Wall" help="The wall the holes are cut in. Build places them on it until you type or drag a position; a new wall starts placed by Build again. Walls that can't be picked say why.">
        {() => (
          <MenuSelect
            label="Wall"
            align="end"
            helpOptions={false}
            repick
            value={wall}
            display={WALL_NAME[wall]}
            options={wallChoicesOf(s, d, g).map((c) => ({ value: c.wall, label: WALL_NAME[c.wall], disabled: !!c.off, ...(c.off || c.note ? { description: c.off ?? c.note } : {}) }))}
            onChange={(w) => set(w === "front" ? undefined : { wall: w }, "vent_wall")}
          />
        )}
      </FieldRow>
      <IssueLine id={`vent_moved:${props.wayId}:${g}`}>
        {moved && (
          <Button variant="ghost" size="sm" onClick={() => set({ wall: shown!.wall }, "vent_wall")}>
            Keep them there
          </Button>
        )}
      </IssueLine>
      <IssueLine id={`vent_tube:${props.wayId}:${g}`} />
      <FieldRow label={nx} help={`The centre of the ${d.kind === "pr" ? "passive radiators" : "port row"}, ${nx.toLowerCase()} edge of the wall as you look at it${wall === "back" ? " (the back from behind, as you mark it)" : ""}. Empty: placed by Build. Clear it to go back.`}>
        {(id) => <NumberField id={id} value={typedX === undefined ? undefined : box.of(typedX)} placeholder={shown ? String(box.of(shown.x_cm)) : "–"} unit={box.unit} min={0} onChange={(x) => set(place(x === undefined ? undefined : box.cm(x), typedY), "vent_xy")} />}
      </FieldRow>
      <FieldRow label={ny} help={`The centre, ${ny.toLowerCase()} edge of the wall as you look at it. Empty: placed by Build.`}>
        {(id) => <NumberField id={id} value={typedY === undefined ? undefined : box.of(typedY)} placeholder={shown ? String(box.of(shown.y_cm)) : "–"} unit={box.unit} min={0} onChange={(y) => set(place(typedX, y === undefined ? undefined : box.cm(y)), "vent_xy")} />}
      </FieldRow>
      <IssueLine id={`vent_overlap:${props.wayId}:${g}`} />
      <IssueLine id={`vent_off_wall:${props.wayId}:${g}`} />
      {(dist > 0 || typed) && (
        <ValueRow label={power && !typed ? "Apart from the cone" : "Farther than the cone"}>
          {len(dist)}
        </ValueRow>
      )}
      {typed ? (
        <>
          <Hint>Typed on the Boxes tab (Further away by…), so the charts use it. The holes are still cut here.</Hint>
          <Button variant="secondary" size="sm" onClick={() => props.onVent({ g, clearTyped: true })}>
            Use the placement
          </Button>
        </>
      ) : (
        <>
          {route && <Hint>{`${route} It changes the response above about ${Math.round(34300 / (4 * Math.max(dist, 1)) / 10) * 10} Hz.`}</Hint>}
          {wall === "bottom" && <Hint>{`Needs feet or a plinth: leave at least ${len(holeRoomOf(d))} under the box.`}</Hint>}
        </>
      )}
    </>
  );
}

/** The room a hole on the bottom needs under the box: about one port's (or PR's cone's) diameter. */
function holeRoomOf(d: DesignState): number {
  if (d.kind === "vented") return d.shape === "slot" ? d.slotHeight_cm : d.diameter_cm;
  if (d.kind === "pr") return Math.round(2 * Math.sqrt(d.params.sd_cm2 / Math.PI) * 10) / 10;
  return 0;
}
